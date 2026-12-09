import { create } from 'zustand'
import type { SrdMonster } from '@shared/statblock'

export const SRD_EDITIONS = {
  '5.2': { label: 'SRD 5.2 (2024)', source: 'SRD 5.2' },
  '5.1': { label: 'SRD 5.1 (2014)', source: 'SRD 5.1' }
} as const
export type SrdEdition = keyof typeof SRD_EDITIONS

interface SrdState {
  monsters: Partial<Record<SrdEdition, SrdMonster[]>>
  load(edition: SrdEdition): Promise<SrdMonster[]>
}

/** Bundled CC-BY-4.0 SRD monsters, lazy-loaded into their own chunk. */
export const useSrd = create<SrdState>((set, get) => ({
  monsters: {},
  load: async (edition) => {
    const cached = get().monsters[edition]
    if (cached) return cached
    const mod = edition === '5.1' ? await import('../data/srd-5.1.json') : await import('../data/srd-5.2.json')
    const list = mod.default as SrdMonster[]
    set({ monsters: { ...get().monsters, [edition]: list } })
    return list
  }
}))
