import { create } from 'zustand'
import type { SrdMonster } from '@shared/statblock'

export const SRD_EDITIONS = {
  '5.2': { label: 'SRD 5.2 (2024)', source: 'SRD 5.2' },
  '5.1': { label: 'SRD 5.1 (2014)', source: 'SRD 5.1' },
  '3.5': { label: 'SRD 3.5 (3.5e)', source: 'SRD 3.5' }
} as const
export type SrdEdition = keyof typeof SRD_EDITIONS

/** Monster SRD for a campaign's game rules: 5.5e → SRD 5.2, 3.5e → SRD 3.5, else SRD 5.1. */
export function monsterSrdForRules(rules: string | null | undefined): SrdEdition {
  return rules === '3.5e' ? '3.5' : rules === '5e' ? '5.1' : '5.2'
}

interface SrdState {
  monsters: Partial<Record<SrdEdition, SrdMonster[]>>
  load(edition: SrdEdition): Promise<SrdMonster[]>
}

/** Bundled SRD monsters (5.1 / 5.2 CC-BY-4.0, 3.5 OGL), lazy-loaded into their own chunks. */
export const useSrd = create<SrdState>((set, get) => ({
  monsters: {},
  load: async (edition) => {
    const cached = get().monsters[edition]
    if (cached) return cached
    const mod =
      edition === '5.1' ? await import('../data/srd-5.1.json') : edition === '3.5' ? await import('../data/srd-3.5.json') : await import('../data/srd-5.2.json')
    const list = mod.default as SrdMonster[]
    set({ monsters: { ...get().monsters, [edition]: list } })
    return list
  }
}))
