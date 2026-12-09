import type {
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
import { createCollectionStore } from './collection'
import { useMaps } from './mapStore'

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
  }
})

/** NPCs & monsters (world content). */
export const useCreatures = createCollectionStore<CreatureRecord, CreatureCreate, CreaturePatch>({
  api: () => window.api.creatures,
  sort: byName,
  onRemoved: (id) => {
    unlinkPins(id)
    useQuests.setState((s) => ({ items: s.items.map((q) => (q.giverId === id ? { ...q, giverId: null } : q)) }))
  }
})

/** Quests of the active campaign. */
export const useQuests = createCollectionStore<QuestRecord, QuestCreate, QuestPatch>({
  api: () => window.api.quests,
  sort: bySortOrder,
  onRemoved: unlinkPins
})

/** Player characters of the active campaign. */
export const useParty = createCollectionStore<CharacterRecord, CharacterCreate, CharacterPatch>({
  api: () => window.api.characters,
  sort: bySortOrder,
  onRemoved: unlinkPins
})

const ALL = [useWiki, useCreatures, useQuests, useParty] as const

export async function loadCodex(): Promise<void> {
  await Promise.all(ALL.map((s) => s.getState().load()))
}

export function resetCodex(): void {
  for (const s of ALL) s.getState().reset()
}

export async function flushCodex(): Promise<void> {
  await Promise.all(ALL.map((s) => s.getState().flush()))
}
