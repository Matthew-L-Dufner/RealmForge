import { create } from 'zustand'
import { parseHomebrewSpellRef } from '@shared/homebrew'
import { compendiumId, parseCompendiumId, type Compendium, type SrdEdition, type SrdMagicItem, type SrdSpell } from '@shared/compendium'

export interface CompendiumFilters {
  query: string
  /** Spells: level (0 = cantrips), null = any. */
  level: number | null
  school: string
  className: string
  concentration: boolean
  ritual: boolean
  /** Items. */
  rarity: string
  category: string
  attunement: '' | 'yes' | 'no'
}

export const EMPTY_FILTERS: CompendiumFilters = { query: '', level: null, school: '', className: '', concentration: false, ritual: false, rarity: '', category: '', attunement: '' }

interface CompendiumState {
  data: Partial<Record<SrdEdition, Compendium>>
  load(edition: SrdEdition): Promise<Compendium>

  /** Compendium page: shown tab and edition (null = the campaign's), selection and filters. */
  tab: 'spell' | 'item'
  edition: SrdEdition | null
  selected: string | null
  filters: CompendiumFilters
  /** Selects an entry (and shows its tab and edition); `wiki:<page id>` selects a homebrew spell or item. */
  select(id: string | null): void
  setTab(tab: 'spell' | 'item'): void
  setEdition(edition: SrdEdition | null): void
  setFilters(patch: Partial<CompendiumFilters>): void
}

/** Bundled SRD spells and magic items (5.1/5.2 CC-BY-4.0, 3.5 OGL 1.0a), lazy-loaded into their own chunk per edition. */
export const useCompendium = create<CompendiumState>((set, get) => {
  const pending: Partial<Record<SrdEdition, Promise<Compendium>>> = {}
  return {
    data: {},
    tab: 'spell',
    edition: null,
    selected: null,
    filters: EMPTY_FILTERS,
    select: (id) => {
      const key = id ? parseCompendiumId(id) : null
      // Homebrew entries are wiki pages (`wiki:<page id>`): they show in either tab and every edition.
      const page = id ? parseHomebrewSpellRef(id) : null
      set(key ? { selected: id, tab: key.type, edition: key.edition } : page ? { selected: id } : { selected: null })
    },
    setTab: (tab) => set({ tab }),
    setEdition: (edition) => set({ edition }),
    setFilters: (patch) => set({ filters: { ...get().filters, ...patch } }),
    load: (edition) => {
      const cached = get().data[edition]
      if (cached) return Promise.resolve(cached)
      pending[edition] ??= (
        edition === '3.5' ? import('../data/compendium-3.5.json') : edition === '5.1' ? import('../data/compendium-5.1.json') : import('../data/compendium-5.2.json')
      ).then((mod) => {
        const c = mod.default as Compendium
        set({ data: { ...get().data, [edition]: c } })
        return c
      })
      return pending[edition]
    }
  }
})

export type CompendiumEntry = { type: 'spell'; edition: SrdEdition; id: string; spell: SrdSpell } | { type: 'item'; edition: SrdEdition; id: string; item: SrdMagicItem }

/** Looks up a compendium id in the loaded data (undefined while its edition isn't loaded or for unknown ids). */
export function findCompendium(data: Partial<Record<SrdEdition, Compendium>>, id: string): CompendiumEntry | undefined {
  const key = parseCompendiumId(id)
  const c = key && data[key.edition]
  if (!key || !c) return undefined
  if (key.type === 'spell') {
    const spell = c.spells.find((s) => s.slug === key.slug)
    return spell && { type: 'spell', edition: key.edition, id, spell }
  }
  const item = c.items.find((i) => i.slug === key.slug)
  return item && { type: 'item', edition: key.edition, id, item }
}

/** The compendium entry for an id, loading its edition if needed. */
export function useCompendiumEntry(id: string | null | undefined): CompendiumEntry | undefined {
  const data = useCompendium((s) => s.data)
  const key = id ? parseCompendiumId(id) : null
  if (key && !data[key.edition]) void useCompendium.getState().load(key.edition)
  return id ? findCompendium(data, id) : undefined
}

export const spellRef = (edition: SrdEdition, s: SrdSpell) => compendiumId('spell', edition, s.slug)
export const itemRef = (edition: SrdEdition, i: SrdMagicItem) => compendiumId('item', edition, i.slug)
