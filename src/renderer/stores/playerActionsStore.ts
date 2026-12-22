import { create } from 'zustand'
import type { CharacterRecord, LogKind } from '@shared/domain'
import { formatCp } from '@shared/economy'
import type { HostActionRequest, PlayerAction } from '@shared/gameProtocol'
import type { PlayerRoll } from '@shared/playerView'
import { runningEncounter } from '../lib/battleMap'
import { formatRoll, roll } from '../lib/diceEngine'
import { resolveHpChange, type HpChange } from '../lib/dnd'
import { hpRuleOptions } from '../lib/houseRules'
import { changedFields, checkCast, checkMove, conditionsAfter, describeAction, playerCombatant, requestLine, slotsAfter, undoFieldsOf } from '../lib/playerActions'
import { sharedShopItems } from '../lib/sharedViews'
import { counterRows } from '../lib/shopCounter'
import { errorMessage } from '../lib/utils'
import { moveToken, patchToken } from './battleActions'
import { useEncounters, useParty, useWiki } from './codexStores'
import { castCharacterSpell, endConcentration, setSpellcasting } from './compendiumActions'
import { useDice } from './diceStore'
import { useHosting } from './gameStore'
import { applyPcHp, rollPcDeathSave } from './houseRuleActions'
import { currentRules } from './houseRulesStore'
import { usePastLock } from './pastLock'
import { logToLiveSession } from './sessionLogStore'
import { applyTradeResult, flushPurses, useShopCounter } from './shopStore'
import { refreshSharedShops, useSharing } from './sharingStore'
import { useUi } from './uiStore'
import { useWorld } from './worldStore'

/**
 * Players acting on their own character (Phase 22b), in the DM's window: Main has checked the
 * message, the DM's settings and take-over; this checks it against the character and applies it
 * through the DM's own functions, keeps an activity list with undo, the "ask me first" cards and
 * players' rolls for the table.
 */
export type ActivityStatus = 'waiting' | 'done' | 'refused' | 'undone' | 'gone'

export interface ActivityEntry {
  /** The host's request id. */
  id: string
  at: number
  characterId: string
  /** "Pip (Kit) takes 7 damage". */
  text: string
  /** The result or the reason it was refused. */
  result: string
  status: ActivityStatus
  undoable: boolean
}

interface Applied {
  status: 'done' | 'refused'
  text: string
  undo?: () => void | Promise<void>
  log?: LogKind | null
}

const MAX_ACTIVITY = 100
const MAX_ROLLS = 8
const undos = new Map<string, () => void | Promise<void>>()

interface PlayerActionsState {
  /** "Ask me first" requests waiting for the DM. */
  asks: HostActionRequest[]
  activity: ActivityEntry[]
  /** Players' rolls shown on the table, newest first. */
  rolls: PlayerRoll[]
  receive(req: HostActionRequest): void
  allow(id: string): Promise<void>
  refuse(id: string): Promise<void>
  /** The player left or nobody answered in time. */
  gone(id: string): void
  undo(id: string): Promise<void>
  hideRoll(id: string): void
  reset(): void
}

const refused = (text: string): Applied => ({ status: 'refused', text })
const latest = (id: string) => useParty.getState().items.find((p) => p.id === id)

/** Words for a buy (the item and the shop), from the DM's own data. */
function buyWords(req: HostActionRequest): { item?: string; shop?: string } {
  if (req.action.kind !== 'buy') return {}
  const page = useWiki.getState().items.find((p) => p.id === req.shopId)
  const item = page?.data.inventory?.find((i) => i.id === (req.action as { itemId: string }).itemId)
  const extra = useSharing.getState().shopStates[req.shopId ?? '']?.extra.find((i) => i.id === (req.action as { itemId: string }).itemId)
  return { item: (item ?? extra)?.name, shop: page?.title }
}

function hpText(before: CharacterRecord, after: CharacterRecord | undefined): string {
  if (!after) return ''
  const t = (c: CharacterRecord) => `${c.hpCurrent}${c.hpTemp > 0 ? ` (+${c.hpTemp} temp)` : ''}`
  return `HP ${t(before)} → ${t(after)}`
}

/** Applies one action to the character through the DM's own tools. */
async function apply(req: HostActionRequest): Promise<Applied> {
  if (usePastLock.getState().view) return refused('The DM is looking back at an earlier time. Try again in a moment.')
  const pc = latest(req.characterId)
  if (!pc) return refused('Your character isn’t in this campaign any more.')
  const a: PlayerAction = req.action
  const before = undoFieldsOf(pc)
  // Undo puts back only what this action changed; anything changed since stays.
  const keepUndo = (): (() => void) => {
    const after = latest(pc.id)
    const changed = after ? changedFields(before, undoFieldsOf(after)) : {}
    return () => {
      if (Object.keys(changed).length > 0) useParty.getState().update(pc.id, changed, true)
    }
  }
  switch (a.kind) {
    case 'move': {
      const encounters = useEncounters.getState()
      const enc = runningEncounter(encounters.items, encounters.selectedId)
      const check = checkMove(enc, pc.id, useHosting.getState().status?.controls.moveOnTurn ?? false)
      if (!check.ok) return refused(check.reason)
      const c = playerCombatant(enc, pc.id)!
      const from = { x: c.token.x, y: c.token.y }
      moveToken(enc!.id, c.id, a.x, a.y)
      return { status: 'done', text: 'Moved.', undo: () => patchToken(enc!.id, c.id, from), log: null }
    }
    case 'hp': {
      const change: HpChange = a.change === 'damage' ? { kind: 'damage', amount: a.amount, crit: a.crit } : a.change === 'heal' ? { kind: 'heal', amount: a.amount } : { kind: 'temp', amount: a.amount }
      const res = resolveHpChange({ hpCurrent: pc.hpCurrent, hpMax: pc.hpMax, hpTemp: pc.hpTemp, tempLock: pc.sheet.tempHpLock }, change, hpRuleOptions(currentRules()))
      applyPcHp(pc, res.next, a.change === 'damage' && a.crit, a.change === 'damage' && res.shattered > 0 ? a.amount : undefined)
      return { status: 'done', text: hpText(pc, latest(pc.id)), undo: keepUndo(), log: 'combat' }
    }
    case 'condition': {
      const next = conditionsAfter(pc.conditions, a.name, a.on)
      if (typeof next === 'string') return refused(next)
      useParty.getState().update(pc.id, { conditions: next }, true)
      return { status: 'done', text: next.length ? `Conditions: ${next.join(', ')}` : 'No conditions.', undo: keepUndo(), log: 'combat' }
    }
    case 'slot': {
      const next = slotsAfter(pc.spellcasting, a.level, a.pact, a.spend)
      if (typeof next === 'string') return refused(next)
      setSpellcasting(pc, next)
      return { status: 'done', text: a.spend ? 'Slot spent.' : 'Slot back.', undo: keepUndo(), log: null }
    }
    case 'cast': {
      const check = checkCast(pc.spellcasting, a.spell, a.slot)
      if (!check.ok) return refused(check.reason)
      const slot = a.slot ? (a.slot.pact ? { level: pc.spellcasting.pact?.level ?? a.slot.level, pact: true } : a.slot) : null
      castCharacterSpell(pc, check.spell, slot)
      const after = latest(pc.id)
      if (after && JSON.stringify(after.spellcasting) === JSON.stringify(pc.spellcasting) && slot) return refused('The spell couldn’t be cast.')
      return { status: 'done', text: `Cast ${check.spell.name}.`, undo: keepUndo(), log: 'combat' }
    }
    case 'endConcentration': {
      if (!pc.spellcasting.concentration) return refused('You aren’t concentrating on anything.')
      endConcentration(pc)
      return { status: 'done', text: 'Concentration ended.', undo: keepUndo(), log: 'combat' }
    }
    case 'deathSave': {
      if (useWorld.getState().session?.campaigns.find((c) => c.id === useWorld.getState().session?.activeCampaignId)?.rules === '3.5e') return refused('3.5e has no death saves: ask the DM.')
      const ds = pc.sheet.deathSaves
      if (pc.hpMax <= 0 || pc.hpCurrent > 0) return refused('You only roll death saves at 0 hit points.')
      if (ds.stable) return refused('You are stable.')
      if (ds.fail >= 3) return refused('Your character has died.')
      const text = rollPcDeathSave(pc)
      return { status: 'done', text, undo: keepUndo(), log: null }
    }
    case 'inspiration': {
      if (pc.inspiration === a.on) return { status: 'done', text: a.on ? 'You already have Heroic Inspiration.' : 'You have no Heroic Inspiration.' }
      useParty.getState().update(pc.id, { inspiration: a.on }, true)
      return { status: 'done', text: a.on ? 'Heroic Inspiration taken.' : 'Heroic Inspiration used.', undo: keepUndo(), log: 'note' }
    }
    case 'roll': {
      let result
      try {
        result = roll(a.expr, { mode: a.mode })
      } catch (err) {
        return refused(`That isn’t a dice roll: ${errorMessage(err)}`)
      }
      const label = a.label || a.expr
      useDice.getState().record(result, `${pc.name}: ${label}`)
      const r: PlayerRoll = { id: req.id, who: pc.name, label, detail: formatRoll(result).replace(/ = -?\d+$/, ''), total: result.total, critical: result.critical }
      usePlayerActions.setState((s) => ({ rolls: [r, ...s.rolls].slice(0, MAX_ROLLS) }))
      const crit = result.critical === 'success' ? ' Natural 20!' : result.critical === 'failure' ? ' Natural 1.' : ''
      return { status: 'done', text: `${label}: ${formatRoll(result)}.${crit}`, undo: () => usePlayerActions.getState().hideRoll(req.id), log: 'roll' }
    }
    case 'buy': {
      const shopId = req.shopId
      const page = useWiki.getState().items.find((p) => p.id === shopId && p.type === 'shop')
      if (!shopId || !page) return refused('That vendor isn’t here any more.')
      try {
        await flushPurses()
        const state = await window.api.shops.state(shopId)
        useSharing.getState().setShopState(state)
        const row = counterRows(page, state).find((r) => r.item.id === a.itemId)
        const item = row ? sharedShopItems(page, state).find((i) => i.id === row.item.id) : undefined
        if (!row || !item) return refused('That item isn’t for sale any more.')
        if (row.askCp === null) return refused(`Ask the DM what ${row.item.name} costs.`)
        if (row.left !== null && row.left < a.qty) return refused(row.left === 0 ? `${row.item.name} is sold out.` : `Only ${row.left} left.`)
        const res = await window.api.shops.buy({ shopId, itemId: row.item.id, qty: a.qty, unitCp: row.askCp, characterId: pc.id })
        applyTradeResult(res)
        useShopCounter.getState().noteTrade(res)
        useSharing.getState().setShopState(res.state)
        const t = res.transaction
        const text = `Bought ${t.qty > 1 ? `${t.qty} × ` : ''}${t.itemName} at ${page.title} for ${formatCp(t.totalCp)}.`
        return {
          status: 'done',
          text,
          log: 'loot',
          undo: async () => {
            await flushPurses()
            const back = await window.api.shops.undo(t.id)
            applyTradeResult(back)
            useShopCounter.getState().noteTrade(back)
            useSharing.getState().setShopState(back.state)
          }
        }
      } catch (err) {
        void refreshSharedShops()
        return refused(errorMessage(err))
      }
    }
  }
}

let queue: Promise<void> = Promise.resolve()

/** Runs one request (one at a time, so purchases and HP changes never interleave) and answers the player. */
function run(req: HostActionRequest): Promise<void> {
  const job = queue.then(async () => {
    let out: Applied
    try {
      out = await apply(req)
    } catch (err) {
      out = refused(errorMessage(err))
    }
    const line = requestLine(req, buyWords(req))
    if (out.undo) undos.set(req.id, out.undo)
    usePlayerActions.setState((s) => ({
      activity: upsert(s.activity, { id: req.id, at: req.at, characterId: req.characterId, text: line, result: out.text, status: out.status, undoable: !!out.undo })
    }))
    if (out.status === 'done' && out.log !== null) logToLiveSession(out.log ?? 'note', `${req.characterName} (${req.player}): ${out.text}`)
    await window.api.host.answer(req.id, out.status, out.text).catch(() => undefined)
  })
  queue = job.catch(() => undefined)
  return job
}

function upsert(list: ActivityEntry[], e: ActivityEntry): ActivityEntry[] {
  const rest = list.filter((x) => x.id !== e.id)
  const next = [e, ...rest].slice(0, MAX_ACTIVITY)
  for (const old of rest.slice(MAX_ACTIVITY - 1)) undos.delete(old.id)
  return next
}

export const usePlayerActions = create<PlayerActionsState>((set, get) => ({
  asks: [],
  activity: [],
  rolls: [],
  receive: (req) => {
    if (!req.ask) {
      void run(req)
      return
    }
    set((s) => ({
      asks: [...s.asks.filter((r) => r.id !== req.id), req],
      activity: upsert(s.activity, { id: req.id, at: req.at, characterId: req.characterId, text: requestLine(req, buyWords(req)), result: 'Waiting for you', status: 'waiting', undoable: false })
    }))
  },
  allow: async (id) => {
    const req = get().asks.find((r) => r.id === id)
    if (!req) return
    set((s) => ({ asks: s.asks.filter((r) => r.id !== id) }))
    await run(req)
  },
  refuse: async (id) => {
    const req = get().asks.find((r) => r.id === id)
    if (!req) return
    set((s) => ({
      asks: s.asks.filter((r) => r.id !== id),
      activity: s.activity.map((e) => (e.id === id ? { ...e, status: 'refused', result: 'You said no.' } : e))
    }))
    await window.api.host.answer(id, 'refused', 'The DM said no.').catch(() => undefined)
  },
  gone: (id) =>
    set((s) => ({
      asks: s.asks.filter((r) => r.id !== id),
      activity: s.activity.map((e) => (e.id === id && e.status === 'waiting' ? { ...e, status: 'gone', result: 'No longer waiting (the player left or it timed out).' } : e))
    })),
  undo: async (id) => {
    const fn = undos.get(id)
    const entry = get().activity.find((e) => e.id === id)
    if (!fn || !entry || entry.status !== 'done') return
    if (usePastLock.getState().view) {
      useUi.getState().toast('Return to the present to undo player actions.', 'info')
      return
    }
    try {
      await fn()
      undos.delete(id)
      set((s) => ({ activity: s.activity.map((e) => (e.id === id ? { ...e, status: 'undone', undoable: false } : e)) }))
      logToLiveSession('note', `Undone: ${entry.text}`)
    } catch (err) {
      useUi.getState().toast(errorMessage(err), 'error')
    }
  },
  hideRoll: (id) => set((s) => ({ rolls: s.rolls.filter((r) => r.id !== id) })),
  reset: () => {
    undos.clear()
    set({ asks: [], activity: [], rolls: [] })
  }
}))

/** "Pip takes 7 damage" for an ask card. */
export function askText(req: HostActionRequest): string {
  return `${req.characterName} ${describeAction(req.action, buyWords(req))}`
}
