import { create } from 'zustand'
import type { CharacterRecord, Combatant } from '@shared/domain'
import type { CharacterOverlayState, SpeciesOverlayDefinition, SpeciesOverlayRecord } from '@shared/speciesOverlay'
import type { StatBlock } from '@shared/statblock'
import type { AbilityKey } from '@shared/statblock'
import { abilityScoreMax, type ActiveRules } from '@shared/houseRules'
import { overlayView, type OverlayView } from '../lib/speciesOverlays'
import { errorMessage } from '../lib/utils'
import { currentRules, useActiveRules } from './houseRulesStore'
import { useUi } from './uiStore'

interface OverlayState {
  items: SpeciesOverlayRecord[]
  selectedId: string | null
  loaded: boolean
  load(): Promise<void>
  reset(): void
  select(id: string | null): void
  /** Saves checked definitions (one with the same id is replaced). */
  importDefinitions(definitions: unknown[]): Promise<{ saved: SpeciesOverlayRecord[]; replaced: string[] } | null>
  /** Replaces a definition; throws with the format's problems so editors can show them. */
  update(id: string, definition: unknown): Promise<SpeciesOverlayRecord>
  remove(id: string): Promise<void>
}

const sorted = (items: SpeciesOverlayRecord[]) => [...items].sort((a, b) => a.name.localeCompare(b.name))

/** The world's species adjustment overlays (world content). */
export const useOverlays = create<OverlayState>((set, get) => ({
  items: [],
  selectedId: null,
  loaded: false,
  load: async () => {
    try {
      const items = await window.api.overlays.list()
      set({ items: sorted(items), loaded: true })
    } catch (err) {
      useUi.getState().toast(errorMessage(err), 'error')
    }
  },
  reset: () => set({ items: [], selectedId: null, loaded: false }),
  select: (selectedId) => set({ selectedId }),
  importDefinitions: async (definitions) => {
    try {
      const res = await window.api.overlays.import(definitions)
      const byId = new Map(get().items.map((o) => [o.id, o]))
      for (const o of res.saved) byId.set(o.id, o)
      set({ items: sorted([...byId.values()]) })
      return res
    } catch (err) {
      useUi.getState().toast(errorMessage(err), 'error')
      return null
    }
  },
  update: async (id, definition) => {
    const o = await window.api.overlays.update(id, definition)
    set({ items: sorted(get().items.map((x) => (x.id === id ? o : x))) })
    return o
  },
  remove: async (id) => {
    try {
      await window.api.overlays.delete(id)
      set({ items: get().items.filter((x) => x.id !== id), selectedId: get().selectedId === id ? null : get().selectedId })
    } catch (err) {
      useUi.getState().toast(errorMessage(err), 'error')
    }
  }
}))

/** The definition an overlay state points at (by the pack's id). */
export function overlayDefinition(items: SpeciesOverlayRecord[], state: CharacterOverlayState | null | undefined): SpeciesOverlayDefinition | null {
  if (!state) return null
  return items.find((o) => o.key === state.overlayId)?.definition ?? null
}

type Bearer = { abilities: Record<AbilityKey, number>; level?: number }

/** The bearer with the ability score maximum of the house rules: PCs pass their level, NPCs and monsters don't. */
function withMax(bearer: Bearer, rules: ActiveRules): Bearer & { maxScore: number | null } {
  return { ...bearer, maxScore: abilityScoreMax(rules, bearer.level === undefined ? 'creature' : 'pc') }
}

/** What a bearer's overlay gives now; null without one (or when its pack is missing). */
export function useOverlayView(state: CharacterOverlayState | null | undefined, bearer: Bearer): OverlayView | null {
  const items = useOverlays((s) => s.items)
  const rules = useActiveRules()
  const def = overlayDefinition(items, state)
  return def && state ? overlayView(def, state, withMax(bearer, rules)) : null
}

/** Outside React. */
export function currentOverlayView(state: CharacterOverlayState | null | undefined, bearer: Bearer): OverlayView | null {
  const def = overlayDefinition(useOverlays.getState().items, state)
  return def && state ? overlayView(def, state, withMax(bearer, currentRules())) : null
}

const NEUTRAL: Record<AbilityKey, number> = { str: 10, dex: 10, con: 10, int: 10, wis: 10, cha: 10 }

/**
 * The overlay of a combatant: a PC's is on the character; a monster's copy is on the combatant
 * (set when it was added), else the creature's own.
 */
export function combatantOverlay(
  c: Pick<Combatant, 'kind' | 'overlay'>,
  pc: Pick<CharacterRecord, 'overlay' | 'abilities' | 'level'> | undefined,
  creature: { overlay: CharacterOverlayState | null } | undefined,
  stats: StatBlock | null | undefined
): { state: CharacterOverlayState | null; bearer: { abilities: Record<AbilityKey, number>; level?: number } } {
  if (pc) return { state: pc.overlay, bearer: { abilities: pc.abilities, level: pc.level } }
  const state = c.overlay !== undefined ? c.overlay : (creature?.overlay ?? null)
  return { state, bearer: { abilities: stats?.abilities ?? NEUTRAL } }
}
