import { create } from 'zustand'
import { parseCompendiumId, type SrdSpell } from '@shared/compendium'
import { homebrewSpellAsSrd, parseHomebrewSpellRef } from '@shared/homebrew'
import { docToPlainText } from '@shared/richtext'
import type { LoreAlertRecord, LoreContext, LoreReactionRecord } from '@shared/domain'
import type { CharacterSpell } from '@shared/spellcasting'
import {
  castMatches,
  CONTEXT_LABELS,
  dedupeScope,
  describeReaction,
  freshMatches,
  meetMatches,
  seenFromAlerts,
  uniqueSources,
  type LoreMatch,
  type LoreSourceRef
} from '../lib/lore'
import { errorMessage } from '../lib/utils'
import { useCompendium } from './compendiumStore'
import { useCreatures, useLoot, useParty, useQuests, useReactions, useWiki } from './codexStores'
import { usePastLock } from './pastLock'
import { currentGameTime, liveSessionId, logToLiveSession } from './sessionLogStore'
import { useUi } from './uiStore'

/** Where the party is right now, per context: casting a spell alerts the sources present. */
type Presence = Partial<Record<LoreContext, LoreSourceRef[]>>

interface LoreState {
  /** The Lore inbox, newest first. */
  alerts: LoreAlertRecord[]
  /** The newest alerts shown in the pop-up card until dismissed or replaced. */
  recent: string[]
  presence: Presence
  /** The campaign (reactions, party, sessions and alert history) has loaded: alerts can be raised. */
  ready: boolean
  load(): Promise<void>
  reset(): void
  dismiss(ids: string[] | null): Promise<void>
  closeRecent(): void
  /** Sets who is present in a context (empty = left); returns the sources that just arrived. */
  setPresence(context: LoreContext, sources: LoreSourceRef[]): LoreSourceRef[]
}

const toastError = (err: unknown) => useUi.getState().toast(errorMessage(err), 'error')

/** Keys already alerted in the current scope (see `seenKeys`). */
let seen: { scope: string; keys: Set<string> } | null = null

export const useLore = create<LoreState>((set, get) => ({
  alerts: [],
  recent: [],
  presence: {},
  ready: false,
  load: async () => {
    try {
      set({ alerts: await window.api.lore.alerts() })
    } catch (err) {
      toastError(err)
    }
  },
  reset: () => {
    seen = null
    set({ alerts: [], recent: [], presence: {}, ready: false })
  },
  dismiss: async (ids) => {
    try {
      await window.api.lore.dismiss(ids)
      const drop = ids ? new Set(ids) : null
      set({
        alerts: get().alerts.map((a) => (!drop || drop.has(a.id) ? { ...a, dismissed: true } : a)),
        recent: drop ? get().recent.filter((id) => !drop.has(id)) : []
      })
    } catch (err) {
      toastError(err)
    }
  },
  closeRecent: () => set({ recent: [] }),
  setPresence: (context, sources) => {
    const before = new Set((get().presence[context] ?? []).map((s) => `${s.kind}:${s.id}`))
    const next = uniqueSources(sources)
    set({ presence: { ...get().presence, [context]: next } })
    return next.filter((s) => !before.has(`${s.kind}:${s.id}`))
  }
}))

/* ---------------------------------- dedupe --------------------------------- */

/** Keys already alerted in the current scope (the live session, or the in-game day). */
function seenKeys(reactions: LoreReactionRecord[]): Set<string> {
  const live = liveSessionId()
  const scope = dedupeScope(live, currentGameTime())
  if (seen?.scope !== scope) seen = { scope, keys: seenFromAlerts(useLore.getState().alerts, reactions, scope, live) }
  return seen.keys
}

/* --------------------------------- raising --------------------------------- */

const activeReactions = () => useReactions.getState().items.filter((r) => !r.muted)

function sourceName(r: LoreReactionRecord): string {
  if (r.sourceKind === 'wiki') return useWiki.getState().items.find((p) => p.id === r.sourceId)?.title ?? 'A place'
  if (r.sourceKind === 'creature') return useCreatures.getState().items.find((c) => c.id === r.sourceId)?.name ?? 'Someone'
  return useQuests.getState().items.find((q) => q.id === r.sourceId)?.title ?? 'A quest'
}

/** One line for the toast and the session log: "Sister Garaele — Hostile to Warlocks: Bran is a Warlock". */
export function alertLine(r: LoreReactionRecord, detail: string): string {
  const pc = r.trigger === 'character' ? useParty.getState().items.find((c) => c.id === r.targetRef)?.name : undefined
  return `${sourceName(r)} — ${describeReaction(r, pc)}: ${detail}`
}

async function raise(context: LoreContext, matches: LoreMatch[]): Promise<void> {
  // The past is read-only; Main refuses alerts there too.
  if (usePastLock.getState().view || !useLore.getState().ready || !matches.length) return
  const fresh = freshMatches(matches, context, seenKeys(activeReactions()))
  if (!fresh.length) return
  try {
    const added = await window.api.lore.raise(fresh.map((m) => ({ reactionId: m.reaction.id, characterId: m.characterId, context, detail: m.detail })))
    if (!added.length) return
    const state = useLore.getState()
    useLore.setState({ alerts: [...[...added].reverse(), ...state.alerts], recent: [...added.map((a) => a.id), ...state.recent].slice(0, 5) })
    for (const m of fresh) logToLiveSession('lore', `${alertLine(m.reaction, m.detail)} (${CONTEXT_LABELS[context].toLowerCase()})`)
  } catch (err) {
    toastError(err)
  }
}

/** The PCs present (all of them unless given) and the party's items. */
function partyFor(characterIds?: string[]) {
  const all = useParty.getState().items
  return { characters: characterIds ? all.filter((c) => characterIds.includes(c.id)) : all, loot: useLoot.getState().items }
}

/**
 * The party meets these sources (a combat starts, the party token comes near a pin or token, a
 * shop counter opens, the DM opens an entry during a live session, a quest moves on).
 */
export function loreMeet(context: LoreContext, sources: LoreSourceRef[], characterIds?: string[]): void {
  if (!sources.length) return
  const reactions = activeReactions()
  if (!reactions.length) return
  void raise(context, meetMatches(reactions, uniqueSources(sources), partyFor(characterIds)))
}

/** Updates who is present in a context and alerts for those who just arrived. */
export function lorePresence(context: Exclude<LoreContext, 'cast' | 'quest'>, sources: LoreSourceRef[], characterIds?: string[]): void {
  if (usePastLock.getState().view) return
  const arrived = useLore.getState().setPresence(context, sources)
  if (arrived.length) loreMeet(context, arrived, characterIds)
}

/** A character (or someone, with null) casts a spell: magic reactions of the sources present. */
export function loreCast(caster: { id: string; name: string } | null, spell: Pick<CharacterSpell, 'name' | 'ref'>): void {
  const reactions = activeReactions().filter((r) => r.trigger === 'spell' || r.trigger === 'school' || r.trigger === 'damage')
  if (!reactions.length) return
  const sources = uniqueSources(Object.values(useLore.getState().presence).flat())
  if (!sources.length) return
  void (async () => {
    const key = spell.ref ? parseCompendiumId(spell.ref) : null
    let srd: SrdSpell | null = null
    const pageId = parseHomebrewSpellRef(spell.ref)
    if (key?.type === 'spell') {
      try {
        srd = (await useCompendium.getState().load(key.edition)).spells.find((s) => s.slug === key.slug) ?? null
      } catch {
        srd = null
      }
    } else if (pageId) {
      // A homebrew spell: its school and damage types come from its page.
      const page = useWiki.getState().items.find((p) => p.id === pageId)
      srd = page ? homebrewSpellAsSrd(page, docToPlainText(page.content)) : null
    }
    await raise('cast', castMatches(reactions, sources, caster, { name: spell.name, ref: spell.ref, srd }))
  })()
}
