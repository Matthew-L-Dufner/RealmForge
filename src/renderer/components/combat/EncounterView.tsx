import { Award, ChevronLeft, ChevronRight, Dices, Flag, Gavel, Hourglass, Play, RotateCcw, Square, UserPlus, Users } from 'lucide-react'
import { useEffect, useMemo, useState } from 'react'
import type { Combatant, CombatCondition, EncounterPatch, EncounterRecord } from '@shared/domain'
import {
  actNow,
  blankCombatant,
  delayTurn,
  combatDifficulty,
  copyNames,
  encounterEnemies,
  encounterXp,
  newId,
  nextTurn,
  previousTurn,
  rerollNewRound,
  rollInitiatives,
  sortByInitiative,
  startCombat
} from '../../lib/encounter'
import { formatEl } from '../../lib/rules35'
import { applyHpChange, resolveHpChange } from '../../lib/dnd'
import { addBleed, critHealText, critHealThreshold, hpRuleOptions, rollCritHeal, turnReminders, turnStartDamage } from '../../lib/houseRules'
import { xpModeFor } from '../../lib/variantRules'
import { applyPcHp } from '../../stores/houseRuleActions'
import { expireSuppressions, gainResource, overflowResult, turnStartEffects } from '../../lib/speciesOverlays'
import { combatantOverlay, currentOverlayView } from '../../stores/overlayStore'
import { useActiveRules } from '../../stores/houseRulesStore'
import { combatantVitals } from './CombatantRow'
import type { AttackTargetOption } from './AttackRoller'
import { cn } from '../../lib/utils'
import { useCreatures, useEncounters, useParty } from '../../stores/codexStores'
import { concentrationCheck } from '../../stores/compendiumActions'
import { logToLiveSession } from '../../stores/sessionLogStore'
import { useUi } from '../../stores/uiStore'
import { useActiveCampaign } from '../../stores/worldStore'
import { Backlinks } from '../codex/Backlinks'
import { DeleteButton, TitleInput } from '../codex/common'
import { RichEditor } from '../editor/RichEditor'
import { Button } from '../ui/button'
import { NativeSelect } from '../ui/input'
import { AddCreatures } from './AddCreatures'
import { BattleMapButtons } from './BattleMapButtons'
import { setOutTokens } from '../../stores/battleActions'
import { AwardXpDialog } from './AwardXpDialog'
import { CombatantRow } from './CombatantRow'
import { DifficultyMeter } from './DifficultyMeter'

const STATUS_LABEL = { planned: 'Planned', running: 'In progress', finished: 'Finished' } as const

function isTypingTarget(el: EventTarget | null): boolean {
  if (!(el instanceof HTMLElement)) return false
  return el.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(el.tagName)
}

/** Encounter builder + initiative tracker. */
export function EncounterView({ encounter: e, compact = false }: { encounter: EncounterRecord; compact?: boolean }) {
  const update = useEncounters((s) => s.update)
  const remove = useEncounters((s) => s.remove)
  const party = useParty((s) => s.items)
  const creatures = useCreatures((s) => s.items)
  const campaign = useActiveCampaign()
  const [awardOpen, setAwardOpen] = useState(false)
  const set = (patch: EncounterPatch, immediate = false) => update(e.id, patch, immediate)
  const running = e.status === 'running'
  const houseRules = useActiveRules()
  const edition = e.rules === '3.5e' ? '3.5e' : (campaign?.rules ?? '5.5e')
  const reminders = running ? turnReminders(houseRules, e.combatants) : []

  const order = useMemo(() => (running ? sortByInitiative(e.combatants) : e.combatants), [e.combatants, running])
  const pcsHere = e.combatants.filter((c) => c.kind === 'pc')
  const levelOf = (id: string | null) => party.find((p) => p.id === id)?.level
  const levels = pcsHere.length ? pcsHere.map((c) => levelOf(c.refId)).filter((l): l is number => !!l) : party.map((p) => p.level)
  const enemies = encounterEnemies(e.combatants)
  const difficulty = combatDifficulty(e.rules, levels, enemies)
  const is35 = e.rules === '3.5e'
  const defeated = encounterEnemies(e.combatants, true)
  /** 3.5e awards depend on each character's level: the dialog works them out from these CRs. */
  const awardCrs = is35 ? (defeated.length ? defeated : enemies).map((c) => c.cr) : undefined
  const partyNote = pcsHere.length ? `${levels.length} PC${levels.length === 1 ? '' : 's'} in this fight` : party.length ? `whole party (${party.length})` : undefined
  const totalXp = encounterXp(e.combatants)
  const defeatedXp = encounterXp(e.combatants, true)
  const milestone = xpModeFor(campaign?.xpMode ?? 'xp', houseRules) === 'milestone'
  const hasXp = is35 ? difficulty.baseXp > 0 : totalXp > 0

  const setCombatants = (combatants: Combatant[], extra: EncounterPatch = {}) => set({ combatants, ...extra })
  const patchCombatant = (id: string, patch: Partial<Combatant>) => setCombatants(e.combatants.map((c) => (c.id === id ? { ...c, ...patch } : c)))

  const addParty = () => {
    const have = new Set(pcsHere.map((c) => c.refId))
    const added = party
      .filter((p) => !have.has(p.id))
      .map((p) => blankCombatant({ name: p.name, kind: 'pc', refId: p.id, initiativeBonus: p.initiativeBonus, ac: p.ac, hpMax: p.hpMax, hpCurrent: p.hpCurrent }))
    if (added.length === 0) {
      useUi.getState().toast(party.length ? 'The whole party is already here' : 'Add characters on the Party page first', 'info')
      return
    }
    setCombatants([...e.combatants, ...added])
  }

  const addCustom = () => {
    const [name] = copyNames('Combatant', 1, e.combatants.map((c) => c.name))
    setCombatants([...e.combatants, blankCombatant({ name: name!, kind: 'custom' })])
  }

  /**
   * Rolls initiative for creatures (PCs enter what their players rolled), by the initiative
   * rule: one roll per creature type or per side. `all` rerolls everyone.
   */
  const rollMissing = (all = false) => {
    const { combatants, rolled: n } = rollInitiatives(e.combatants, houseRules.initiative, { all })
    setCombatants(combatants)
    const who = houseRules.initiative?.grouping === 'side' ? 'combatant' : 'creature'
    useUi.getState().toast(n ? `Rolled initiative for ${n} ${who}${n === 1 ? '' : 's'}` : `Every ${who} already has initiative`, 'info')
  }

  const start = () => {
    // Creatures without initiative roll automatically; PCs keep theirs (enter what the players rolled).
    const withInit = rollInitiatives(e.combatants, houseRules.initiative).combatants
    const s = startCombat(withInit)
    logToLiveSession('combat', `Combat started: ${e.name}`)
    // The first turn starts with the fight: its start-of-turn effects (bleeding, regeneration, pools) run too.
    set({ ...s, combatants: startOfTurn(s.turnId, s.combatants), status: 'running' }, true)
  }

  /** Toasts ended conditions and mirrors them onto PCs' party cards. */
  const reportExpired = (expired: { combatant: string; condition: string }[]) => {
    for (const x of expired) useUi.getState().toast(`${x.combatant}: ${x.condition} ended`, 'info')
    for (const x of expired) {
      const c = e.combatants.find((cc) => cc.name === x.combatant && cc.kind === 'pc')
      const pc = c && party.find((p) => p.id === c.refId)
      if (pc) useParty.getState().update(pc.id, { conditions: pc.conditions.filter((n) => n !== x.condition) })
    }
  }

  /** Damage to one combatant: PCs through their character (death saves), others on the row. */
  const damageCombatants = (combatants: Combatant[], id: string, amount: number, extra: CombatCondition[] = [], crit = false): Combatant[] => {
    const c = combatants.find((x) => x.id === id)
    if (!c) return combatants
    // The latest character: start-of-turn effects can change the same PC's HP one after another.
    const pc = c.kind === 'pc' ? useParty.getState().items.find((p) => p.id === c.refId) : undefined
    const conditions = extra.reduce((list, cond) => addBleed(list, cond), c.conditions)
    // Critical shatter (house rule): a critical hit's damage drains temp HP, then the rest is lost.
    const hit = (vit: { hpCurrent: number; hpMax: number; hpTemp: number }) => {
      const r = resolveHpChange(vit, { kind: 'damage', amount, crit }, hpRuleOptions(houseRules))
      if (r.shatter) {
        const text = `Critical shatter: ${c.name}’s temp HP absorbed ${r.absorbed}${r.shattered ? ` and the other ${r.shattered} shattered` : ''}`
        useUi.getState().toast(text, 'error')
        logToLiveSession('combat', text)
      }
      return r.next
    }
    if (pc) {
      if (amount > 0) applyPcHp(pc, hit(pc), crit, amount)
      if (conditions === c.conditions) return combatants
      const names = new Set([...pc.conditions, ...conditions.map((x) => x.name)])
      if (names.size !== pc.conditions.length) useParty.getState().update(pc.id, { conditions: [...names] })
      return combatants.map((x) => (x.id === id ? { ...x, conditions } : x))
    }
    if (amount > 0 && c.concentration !== null) concentrationCheck(c.name, c.concentration, amount)
    const vit = combatantVitals(c, undefined)
    const next = amount > 0 ? hit(vit) : vit
    return combatants.map((x) => (x.id === id ? { ...x, ...next, conditions, defeated: next.hpCurrent <= 0 ? true : x.defeated } : x))
  }

  /**
   * Species adjustments at the start of a turn: suppressions that last until this combatant's
   * turn end (for every bearer), then its fast healing / regeneration and weakness damage.
   */
  const overlayTurnStart = (turnId: string, combatants: Combatant[]): Combatant[] => {
    let out = combatants
    const latestPc = (c: Combatant) => (c.kind === 'pc' ? useParty.getState().items.find((p) => p.id === c.refId) : undefined)
    for (const c of combatants) {
      const pc = latestPc(c)
      const { state } = combatantOverlay(c, pc, creatures.find((x) => x.id === c.refId && c.kind === 'creature'), null)
      if (!state) continue
      const next = expireSuppressions(state, turnId)
      if (next === state) continue
      if (pc) useParty.getState().update(pc.id, { overlay: next })
      else out = out.map((x) => (x.id === c.id ? { ...x, overlay: next } : x))
    }
    const who = out.find((c) => c.id === turnId)
    if (!who || who.defeated) return out
    const pc = latestPc(who)
    const creature = who.kind === 'creature' ? creatures.find((x) => x.id === who.refId) : undefined
    const ov = combatantOverlay(who, pc, creature, creature?.stats ?? who.stats)
    const view = currentOverlayView(ov.state, ov.bearer)
    if (!view) return out
    const vit = combatantVitals(who, pc)
    const fx = turnStartEffects(view, { current: vit.hpCurrent, max: vit.hpMax })
    if (fx.heal) {
      // Critical healing (house rule): regeneration gets the bearer's own check unless the rule leaves it out.
      const check = houseRules.critHealing?.regeneration && vit.hpCurrent < vit.hpMax ? rollCritHeal({ base: fx.heal.amount, rule: houseRules.critHealing, threshold: critHealThreshold(pc, houseRules) }) : null
      const amount = check ? check.total : fx.heal.amount
      const healed = applyHpChange(vit, { kind: 'heal', amount })
      if (pc) applyPcHp(pc, healed)
      else out = out.map((x) => (x.id === who.id ? { ...x, ...healed } : x))
      const text = `${check?.crit ? 'Critical heal! ' : ''}${who.name} regains ${amount} HP (${fx.heal.tag === 'regeneration' ? 'regeneration' : 'fast healing'}${check ? `; ${critHealText(check)}` : ''})`
      useUi.getState().toast(text, 'success')
      logToLiveSession('combat', text)
    }
    if (fx.healBlocked) useUi.getState().toast(`${who.name}: ${fx.healBlocked}`, 'info')
    for (const d of fx.damage) {
      if (d.amount <= 0) continue
      out = damageCombatants(out, who.id, d.amount)
      const text = `${who.name} takes ${d.amount} ${d.damageType} damage (${d.weakness})`
      useUi.getState().toast(text, 'error')
      logToLiveSession('combat', text)
    }
    for (const m of fx.manual) useUi.getState().toast(`${who.name}, start of turn: ${m}`, 'info')
    if (fx.gain > 0 && ov.state) {
      // The pool fills at the start of the bearer's turn; points past the top are released.
      const g = gainResource(view, ov.state, fx.gain)
      if (pc) useParty.getState().update(pc.id, { overlay: g.state })
      else out = out.map((x) => (x.id === who.id ? { ...x, overlay: g.state } : x))
      for (const points of g.overflows) {
        const o = overflowResult(view, who.name, points)
        if (!o) continue
        if (o.self > 0) out = damageCombatants(out, who.id, o.self)
        useUi.getState().toast(o.text, 'error')
        logToLiveSession('combat', o.text)
      }
    }
    return out
  }

  /** Bleeding (and other damage over time) at the start of the new turn, then species adjustments. */
  const startOfTurn = (turnId: string | null, combatants: Combatant[]): Combatant[] => {
    const who = combatants.find((c) => c.id === turnId)
    if (!who || !turnId) return combatants
    let out = combatants
    for (const d of turnStartDamage(who.conditions)) {
      if (d.amount <= 0) continue
      out = damageCombatants(out, who.id, d.amount)
      const text = `${who.name} takes ${d.amount} damage from ${d.condition}`
      useUi.getState().toast(text, 'error')
      logToLiveSession('combat', text)
    }
    return overlayTurnStart(turnId, out)
  }

  const advance = () => {
    const turned = nextTurn(e)
    const s = { ...rerollNewRound(e, turned, houseRules.initiative), expired: turned.expired }
    if (s.round > e.round && houseRules.initiative?.reroll) logToLiveSession('combat', `Round ${s.round}: initiative rolled again`)
    reportExpired(s.expired)
    set({ round: s.round, turnId: s.turnId, combatants: startOfTurn(s.turnId, s.combatants) }, true)
  }

  const delay = () => {
    const who = e.combatants.find((c) => c.id === e.turnId)
    const s = delayTurn(e)
    set({ round: s.round, turnId: s.turnId, combatants: startOfTurn(s.turnId, s.combatants) }, true)
    if (who) logToLiveSession('combat', `${who.name} delays`)
  }

  const actNowFor = (id: string) => {
    const s = actNow(e, id)
    reportExpired(s.expired)
    set({ round: s.round, turnId: s.turnId, combatants: s.combatants }, true)
  }

  const hit = (targetId: string, damage: number, conditions: CombatCondition[], crit: boolean) => setCombatants(damageCombatants(e.combatants, targetId, damage, conditions, crit))

  const targets: AttackTargetOption[] = order
    .filter((c) => !c.defeated)
    .map((c) => {
      const pc = c.kind === 'pc' ? party.find((p) => p.id === c.refId) : undefined
      const stats = (c.kind === 'creature' ? creatures.find((x) => x.id === c.refId)?.stats : null) ?? c.stats
      return { id: c.id, name: c.name, ac: combatantVitals(c, pc).ac, type: stats?.type ?? '' }
    })

  const back = () => {
    const s = previousTurn(e)
    set({ round: s.round, turnId: s.turnId, combatants: s.combatants }, true)
  }

  const end = () => {
    set({ status: 'finished', turnId: null }, true)
    const fallen = e.combatants.filter((c) => c.defeated && c.kind !== 'pc').map((c) => c.name)
    logToLiveSession(
      'combat',
      `Combat ended: ${e.name} after ${e.round} round${e.round === 1 ? '' : 's'}${fallen.length ? ` · defeated ${fallen.join(', ')}` : ''}`
    )
    if (!milestone && !e.xpAwarded && hasXp && party.length > 0) setAwardOpen(true)
  }

  const reset = () =>
    set(
      {
        status: 'planned',
        round: 0,
        turnId: null,
        combatants: e.combatants.map((c) => ({ ...c, initiative: c.kind === 'pc' ? null : c.initiative, defeated: false, legendaryUsed: 0, conditions: [], concentration: null, hpCurrent: c.hpMax, hpTemp: 0 }))
      },
      true
    )

  // N = next turn, B = back a turn while the tracker is on screen.
  useEffect(() => {
    if (!running || compact) return
    const onKey = (ev: KeyboardEvent) => {
      if (isTypingTarget(ev.target) || ev.ctrlKey || ev.metaKey || ev.altKey || document.querySelector('[role="dialog"]')) return
      if (useUi.getState().page !== 'combat') return
      const k = ev.key.toLowerCase()
      if (k === 'n') {
        ev.preventDefault()
        advance()
      } else if (k === 'b') {
        ev.preventDefault()
        back()
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  })

  const current = e.combatants.find((c) => c.id === e.turnId)

  return (
    <div className={cn('mx-auto flex w-full flex-col gap-4', compact ? '' : 'max-w-5xl p-6')}>
      <div className="flex flex-wrap items-center gap-3">
        <div className="min-w-0 flex-1">
          <TitleInput value={e.name} onChange={(name) => set({ name })} placeholder="Encounter name" ariaLabel="Encounter name" />
        </div>
        <span
          className={cn(
            'rounded-full px-2.5 py-0.5 text-xs',
            running ? 'bg-destructive/20 text-destructive' : e.status === 'finished' ? 'bg-success/15 text-success' : 'bg-secondary text-muted-foreground'
          )}
        >
          {STATUS_LABEL[e.status]}
        </span>
        <NativeSelect value={e.rules} onChange={(ev) => set({ rules: ev.target.value as EncounterRecord['rules'] })} aria-label="Difficulty rules" className="h-8 w-auto text-xs">
          <option value="2024">2024 rules</option>
          <option value="2014">2014 rules</option>
          <option value="3.5e">3.5e rules</option>
        </NativeSelect>
      </div>

      <div className="rounded-xl border border-border bg-card/60 p-4">
        <DifficultyMeter difficulty={difficulty} partyNote={partyNote} />
      </div>

      <div className="sticky top-0 z-10 -mx-1 flex flex-wrap items-center gap-2 rounded-lg bg-background/90 px-1 py-1 backdrop-blur">
        {running ? (
          <>
            <div className="mr-2 flex items-baseline gap-2">
              <span className="font-display text-lg font-semibold">Round {e.round}</span>
              {current && <span className="text-sm text-muted-foreground">· {current.name}’s turn</span>}
            </div>
            <Button size="sm" variant="outline" onClick={back} title="Previous turn (B)">
              <ChevronLeft /> Back
            </Button>
            <Button size="sm" onClick={advance} title="Next turn (N)">
              Next turn <ChevronRight />
            </Button>
            {houseRules.delay && (
              <Button size="sm" variant="outline" onClick={delay} disabled={!current} title="Delay this turn: act later in the round (house rule)">
                <Hourglass /> Delay
              </Button>
            )}
            <Button size="sm" variant="outline" onClick={() => rollMissing()} title="Roll for creatures without initiative">
              <Dices /> Roll missing
            </Button>
            <BattleMapButtons encounter={e} />
            <span className="flex-1" />
            <Button size="sm" variant="destructive" onClick={end}>
              <Square /> End combat
            </Button>
          </>
        ) : (
          <>
            <Button size="sm" variant="outline" onClick={addParty}>
              <Users /> Add party
            </Button>
            <AddCreatures existingNames={e.combatants.map((c) => c.name)} onAdd={(list) => setCombatants([...e.combatants, ...list])} />
            <Button size="sm" variant="ghost" onClick={addCustom}>
              <UserPlus /> Custom
            </Button>
            <Button size="sm" variant="ghost" onClick={() => rollMissing(true)} disabled={!e.combatants.some((c) => c.kind !== 'pc')}>
              <Dices /> Roll initiative
            </Button>
            {e.status === 'planned' && <BattleMapButtons encounter={e} />}
            <span className="flex-1" />
            {e.status === 'finished' && (
              <>
                {!milestone && (
                  <Button size="sm" variant="outline" onClick={() => setAwardOpen(true)} disabled={party.length === 0}>
                    <Award /> {e.xpAwarded ? 'Award more XP' : 'Award XP'}
                  </Button>
                )}
                <Button size="sm" variant="ghost" onClick={reset} title="Reset HP, conditions and initiative to run it again">
                  <RotateCcw /> Reset
                </Button>
              </>
            )}
            <Button size="sm" onClick={start} disabled={e.combatants.length === 0}>
              <Play /> {e.status === 'finished' ? 'Restart combat' : 'Start combat'}
            </Button>
          </>
        )}
      </div>

      {reminders.length > 0 && (
        <div className="flex flex-col gap-0.5 rounded-lg border border-border bg-card/60 px-3 py-2 text-xs text-muted-foreground" aria-label="House rule reminders" data-testid="turn-reminders">
          {reminders.map((r) => (
            <p key={r} className="flex items-start gap-1.5">
              <Gavel className="mt-0.5 size-3 shrink-0 text-primary" /> {r}
            </p>
          ))}
        </div>
      )}

      {e.combatants.length === 0 ? (
        <div className="rounded-xl border border-dashed border-border p-8 text-center text-sm text-muted-foreground">
          Add the party and some creatures to see how tough the fight is, then start combat to run initiative.
        </div>
      ) : (
        <div className="flex flex-col gap-2" aria-label="Initiative order">
          {order.map((c) => (
            <CombatantRow
              key={c.id}
              combatant={c}
              isTurn={running && c.id === e.turnId}
              running={running}
              edition={edition}
              rules={houseRules}
              targets={targets.filter((t) => t.id !== c.id)}
              onHit={hit}
              onActNow={houseRules.delay ? () => actNowFor(c.id) : undefined}
              onChange={(patch) => patchCombatant(c.id, patch)}
              onRemove={() => setCombatants(e.combatants.filter((x) => x.id !== c.id), e.turnId === c.id ? { turnId: null } : {})}
              onDuplicate={() => {
                const [name] = copyNames(c.name.replace(/ \d+$/, ''), 1, e.combatants.map((x) => x.name))
                setCombatants([
                  ...e.combatants,
                  { ...structuredClone(c), id: newId(), name: name!, initiative: null, hpCurrent: c.hpMax, hpTemp: 0, conditions: [], defeated: false, token: null, playerLabel: '' }
                ])
              }}
              onPlace={() => void setOutTokens(e.id, [c.id])}
            />
          ))}
        </div>
      )}

      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-muted-foreground">
        <span>
          <Flag className="mr-1 inline size-3.5" />
          {enemies.length} enem{enemies.length === 1 ? 'y' : 'ies'}
          {is35
            ? ` · EL ${formatEl(difficulty.d35?.el ?? null)} · ${difficulty.baseXp.toLocaleString()} XP for the party`
            : ` · ${totalXp.toLocaleString()} XP total`}
          {(running || e.status === 'finished') && (is35 ? ` · ${defeated.length} defeated` : ` · ${defeatedXp.toLocaleString()} XP defeated`)}
        </span>
        {milestone && <span>Milestone campaign: no XP is awarded</span>}
        {e.xpAwarded && <span className="text-success">XP awarded</span>}
        {running && <span className="ml-auto">N next turn · B back</span>}
      </div>

      <section className="flex flex-col gap-2">
        <h3 className="text-xs font-medium uppercase tracking-wide text-muted-foreground">Notes</h3>
        <RichEditor key={e.id} value={e.notes} onChange={(notes) => set({ notes })} minHeight={compact ? 100 : 140} placeholder="Terrain, tactics, treasure… type [[ to link" />
      </section>

      <Backlinks entity={{ kind: 'encounter', id: e.id }} />

      <div className="flex items-center gap-2 border-t border-border pt-3">
        <span className="flex-1 text-[11px] text-muted-foreground">Only in this campaign · saves automatically</span>
        <DeleteButton onConfirm={() => void remove(e.id)} confirmLabel="Delete encounter" />
      </div>

      <AwardXpDialog
        open={awardOpen}
        onOpenChange={setAwardOpen}
        amount={defeatedXp || totalXp}
        crs={awardCrs}
        reason={e.name}
        recipientIds={pcsHere.map((c) => c.refId!).filter(Boolean)}
        encounterId={e.id}
      />
    </div>
  )
}
