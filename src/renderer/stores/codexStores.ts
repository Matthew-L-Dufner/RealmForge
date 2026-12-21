import { create } from 'zustand'
import { useCrafting } from './craftingStore'
import { useFinds } from './findsStore'
import { useOverlays } from './overlayStore'
import type {
  OperationCreate,
  OperationPatch,
  OperationRecord,
  TrackerCreate,
  TrackerPatch,
  TrackerRecord,
  CalendarEventCreate,
  CalendarEventPatch,
  CalendarEventRecord,
  HandoutCreate,
  HandoutPatch,
  HandoutRecord,
  KnowledgeCreate,
  KnowledgePatch,
  KnowledgeRecord,
  LoreReactionCreate,
  LoreReactionPatch,
  LoreReactionRecord,
  SessionCreate,
  SessionPatch,
  SessionRecord,
  EncounterCreate,
  EncounterPatch,
  EncounterRecord,
  LootItemCreate,
  LootItemPatch,
  LootItemRecord,
  RandomTableCreate,
  RandomTablePatch,
  RandomTableRecord,
  XpAwardCreate,
  XpAwardRecord,
  CharacterCreate,
  CharacterPatch,
  CharacterRecord,
  CreatureCreate,
  CreaturePatch,
  CreatureRecord,
  QuestCreate,
  QuestPatch,
  QuestRecord,
  WikiPageCreate,
  WikiPagePatch,
  WikiPageRecord
} from '@shared/domain'
import type { HouseRuleCreate, HouseRulePatch, HouseRuleRecord } from '@shared/houseRules'
import type { HistoryEventCreate, HistoryEventPatch, HistoryEventRecord } from '@shared/history'
import { errorMessage } from '../lib/utils'
import { createCollectionStore } from './collection'
import { useMaps } from './mapStore'
import { blockedInPast } from './pastLock'
import { useUi } from './uiStore'

const byTitle = (a: { title: string }, b: { title: string }) => a.title.localeCompare(b.title)
const byName = (a: { name: string }, b: { name: string }) => a.name.localeCompare(b.name)
const bySortOrder = (a: { sortOrder: number; createdAt: number }, b: { sortOrder: number; createdAt: number }) =>
  a.sortOrder - b.sortOrder || a.createdAt - b.createdAt

/** Pins linked to a deleted entity lose the link in Main; mirror that for the open map. */
const unlinkPins = (id: string) =>
  useMaps.setState((s) => ({
    pins: s.pins.map((p) => (p.entityId === id ? { ...p, entityKind: null, entityId: null } : p))
  }))

/** World Wiki pages (world content). */
export const useWiki = createCollectionStore<WikiPageRecord, WikiPageCreate, WikiPagePatch>({
  api: () => window.api.wiki,
  sort: byTitle,
  onRemoved: (id) => {
    unlinkPins(id)
    // Child pages were moved up a level by Main; reload to pick that up.
    void useWiki.getState().load()
    void useReactions.getState().load()
  }
})

/** NPCs & monsters (world content). */
export const useCreatures = createCollectionStore<CreatureRecord, CreatureCreate, CreaturePatch>({
  api: () => window.api.creatures,
  sort: byName,
  onRemoved: (id) => {
    unlinkPins(id)
    useQuests.setState((s) => ({ items: s.items.map((q) => (q.giverId === id ? { ...q, giverId: null } : q)) }))
    void useReactions.getState().load()
  }
})

/** Quests of the active campaign. */
export const useQuests = createCollectionStore<QuestRecord, QuestCreate, QuestPatch>({
  campaignScoped: true,
  api: () => window.api.quests,
  sort: bySortOrder,
  onRemoved: (id) => {
    unlinkPins(id)
    void useReactions.getState().load()
  }
})

/** Player characters of the active campaign. */
export const useParty = createCollectionStore<CharacterRecord, CharacterCreate, CharacterPatch>({
  campaignScoped: true,
  api: () => window.api.characters,
  sort: bySortOrder,
  onRemoved: (id) => {
    unlinkPins(id)
    // Main returns a deleted character's items to the party stash.
    useLoot.setState((s) => ({ items: s.items.map((i) => (i.ownerId === id ? { ...i, ownerId: null, attuned: false } : i)) }))
    void useReactions.getState().load()
  }
})

/** Encounters of the active campaign (builder + initiative tracker). */
export const useEncounters = createCollectionStore<EncounterRecord, EncounterCreate, EncounterPatch>({
  campaignScoped: true,
  api: () => window.api.encounters,
  sort: bySortOrder,
  onRemoved: unlinkPins
})

/** Random tables (world content). */
export const useTables = createCollectionStore<RandomTableRecord, RandomTableCreate, RandomTablePatch>({
  api: () => window.api.tables,
  sort: (a, b) => a.folder.localeCompare(b.folder) || a.name.localeCompare(b.name),
  onRemoved: (id) => {
    unlinkPins(id)
    useMaps.setState((s) => ({ zones: s.zones.map((z) => (z.randomTableId === id ? { ...z, randomTableId: null } : z)) }))
  }
})

/** Items the party found: the shared stash and what each character carries. */
export const useLoot = createCollectionStore<LootItemRecord, LootItemCreate, LootItemPatch>({
  campaignScoped: true,
  api: () => window.api.loot,
  sort: bySortOrder
})

interface XpLogState {
  awards: XpAwardRecord[]
  load(): Promise<void>
  reset(): void
  award(input: XpAwardCreate): Promise<XpAwardRecord | null>
  undo(id: string): Promise<void>
}

const toastError = (err: unknown) => useUi.getState().toast(errorMessage(err), 'error')

/** XP awards of the active campaign, newest first. Awarding updates the party's XP. */
export const useXpLog = create<XpLogState>((set, get) => ({
  awards: [],
  load: async () => {
    try {
      set({ awards: await window.api.xp.list() })
    } catch (err) {
      toastError(err)
    }
  },
  reset: () => set({ awards: [] }),
  award: async (input) => {
    if (blockedInPast()) return null
    try {
      // Make sure pending edits to the characters land before Main adds XP to them.
      await useParty.getState().flush()
      const res = await window.api.xp.award(input)
      for (const c of res.characters) useParty.getState().upsert(c)
      if (res.award.encounterId) {
        useEncounters.setState((s) => ({ items: s.items.map((e) => (e.id === res.award.encounterId ? { ...e, xpAwarded: true } : e)) }))
      }
      set({ awards: [res.award, ...get().awards] })
      return res.award
    } catch (err) {
      toastError(err)
      return null
    }
  },
  undo: async (id) => {
    if (blockedInPast()) return
    try {
      await useParty.getState().flush()
      const award = get().awards.find((a) => a.id === id)
      const chars = await window.api.xp.undo(id)
      for (const c of chars) useParty.getState().upsert(c)
      if (award?.encounterId) {
        useEncounters.setState((s) => ({ items: s.items.map((e) => (e.id === award.encounterId ? { ...e, xpAwarded: false } : e)) }))
      }
      set({ awards: get().awards.filter((a) => a.id !== id) })
    } catch (err) {
      toastError(err)
    }
  }
}))

/** Handouts: world ones plus the campaign's own (Player View). */
export const useHandouts = createCollectionStore<HandoutRecord, HandoutCreate, HandoutPatch>({
  api: () => window.api.handouts,
  sort: (a, b) => a.sortOrder - b.sortOrder || a.createdAt - b.createdAt
})

export const useCalendarEvents = createCollectionStore<CalendarEventRecord, CalendarEventCreate, CalendarEventPatch>({
  campaignScoped: true,
  api: () => window.api.calendarEvents,
  sort: (a, b) => a.day - b.day || a.createdAt - b.createdAt
})

/** Sessions of the campaign, newest first. */
export const useSessions = createCollectionStore<SessionRecord, SessionCreate, SessionPatch>({
  api: () => window.api.sessions,
  sort: (a, b) => b.number - a.number || b.createdAt - a.createdAt
})

/** NPC & monster tracker tokens of the campaign (every map). */
export const useTrackers = createCollectionStore<TrackerRecord, TrackerCreate, TrackerPatch>({
  campaignScoped: true,
  api: () => window.api.trackers,
  sort: (a, b) => a.sortOrder - b.sortOrder || a.createdAt - b.createdAt
})

/** Operations: multi-step plans with deadlines. */
export const useOperations = createCollectionStore<OperationRecord, OperationCreate, OperationPatch>({
  campaignScoped: true,
  api: () => window.api.operations,
  sort: (a, b) => a.sortOrder - b.sortOrder || a.createdAt - b.createdAt
})

/** What the party knows: wiki pages and NPCs on the Player View quest board. */
export const useKnowledge = createCollectionStore<KnowledgeRecord, KnowledgeCreate, KnowledgePatch>({
  campaignScoped: true,
  api: () => window.api.knowledge,
  sort: (a, b) => a.sortOrder - b.sortOrder || a.createdAt - b.createdAt
})

/**
 * Lore reactions: the world's plus the campaign's own (to its PCs, on its quests). Not part of
 * the campaign's timeline, so they stay editable in the past view.
 */
export const useReactions = createCollectionStore<LoreReactionRecord, LoreReactionCreate, LoreReactionPatch>({
  api: () => window.api.lore,
  sort: bySortOrder
})

/** World History: dated events, eras and yearly holidays every campaign of the world shares. */
export const useHistory = createCollectionStore<HistoryEventRecord, HistoryEventCreate, HistoryEventPatch>({
  api: () => window.api.history,
  sort: (a, b) => (a.year ?? 0) - (b.year ?? 0) || a.sortOrder - b.sortOrder || a.createdAt - b.createdAt
})

/** The world's house rules (world content: editable on the World Hub and in the past view). */
export const useHouseRules = createCollectionStore<HouseRuleRecord, HouseRuleCreate, HouseRulePatch>({
  api: () => window.api.houseRules,
  sort: bySortOrder
})

const ALL = [
  useHouseRules,
  useWiki,
  useCreatures,
  useQuests,
  useParty,
  useEncounters,
  useTables,
  useLoot,
  useHandouts,
  useCalendarEvents,
  useSessions,
  useTrackers,
  useOperations,
  useKnowledge,
  useReactions
] as const

/** Stores that hold campaign content: Main refuses their lists while no campaign is open. */
const CAMPAIGN_ONLY: readonly (typeof ALL)[number][] = [useQuests, useParty, useEncounters, useLoot, useCalendarEvents, useSessions, useTrackers, useOperations, useKnowledge]

/** Loads the world's content, and the open campaign's too (`withCampaign`; false when working on the world alone). */
export async function loadCodex(withCampaign = true): Promise<void> {
  const stores = withCampaign ? ALL : ALL.filter((s) => !CAMPAIGN_ONLY.includes(s))
  await Promise.all([
    ...stores.map((s) => s.getState().load()),
    useOverlays.getState().load(),
    useHistory.getState().load(),
    ...(withCampaign ? [useXpLog.getState().load(), useFinds.getState().load(), useCrafting.getState().load()] : [])
  ])
}

export function resetCodex(): void {
  for (const s of ALL) s.getState().reset()
  useXpLog.getState().reset()
  useOverlays.getState().reset()
  useFinds.getState().reset()
  useCrafting.getState().reset()
  useHistory.getState().reset()
}

export async function flushCodex(): Promise<void> {
  await Promise.all([...ALL.map((s) => s.getState().flush()), useHistory.getState().flush()])
}
