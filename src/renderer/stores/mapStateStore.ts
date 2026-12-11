import { create } from 'zustand'
import type { FogShape, MapStatePatch, MapStateRecord } from '@shared/domain'
import { createDebouncedSaver } from '../lib/debounce'
import { addFogShape } from '../lib/fog'
import { errorMessage } from '../lib/utils'
import { blockedInPast } from './pastLock'
import { useUi } from './uiStore'

/** Fog of war and party token per map, for the active campaign. */
interface MapStateState {
  states: Record<string, MapStateRecord>
  /** Undo stack of fog lists per map (session only). */
  history: Record<string, FogShape[][]>
  load(mapId: string): Promise<MapStateRecord | null>
  update(mapId: string, patch: MapStatePatch, immediate?: boolean): void
  addFog(mapId: string, shape: FogShape, width: number, height: number): void
  setFog(mapId: string, fog: FogShape[]): void
  undoFog(mapId: string): void
  reset(): void
  flushAll(): Promise<void>
}

const saver = createDebouncedSaver<MapStatePatch>(
  (mapId, patch) => window.api.mapState.update(mapId, patch),
  400,
  (err) => useUi.getState().toast(`Auto-save failed: ${errorMessage(err)}`, 'error')
)

const UNDO_DEPTH = 50

export const useMapState = create<MapStateState>((set, get) => {
  const pushHistory = (mapId: string) => {
    const cur = get().states[mapId]
    if (!cur) return
    const stack = [...(get().history[mapId] ?? []), cur.fog].slice(-UNDO_DEPTH)
    set({ history: { ...get().history, [mapId]: stack } })
  }

  return {
    states: {},
    history: {},

    load: async (mapId) => {
      const cached = get().states[mapId]
      if (cached) return cached
      try {
        const state = await window.api.mapState.get(mapId)
        set({ states: { ...get().states, [mapId]: state } })
        return state
      } catch (err) {
        useUi.getState().toast(errorMessage(err), 'error')
        return null
      }
    },

    update: (mapId, patch, immediate = false) => {
      if (blockedInPast()) return
      const cur = get().states[mapId]
      if (!cur) return
      set({ states: { ...get().states, [mapId]: { ...cur, ...patch, updatedAt: Date.now() } } })
      saver.schedule(mapId, patch)
      if (immediate) void saver.flush(mapId)
    },

    addFog: (mapId, shape, width, height) => {
      if (blockedInPast()) return
      const cur = get().states[mapId]
      if (!cur) return
      pushHistory(mapId)
      get().update(mapId, { fog: addFogShape(cur.fog, shape, width, height) })
    },

    setFog: (mapId, fog) => {
      if (blockedInPast()) return
      if (!get().states[mapId]) return
      pushHistory(mapId)
      get().update(mapId, { fog }, true)
    },

    undoFog: (mapId) => {
      if (blockedInPast()) return
      const stack = get().history[mapId] ?? []
      const prev = stack[stack.length - 1]
      if (!prev) return
      set({ history: { ...get().history, [mapId]: stack.slice(0, -1) } })
      get().update(mapId, { fog: prev })
    },

    reset: () => set({ states: {}, history: {} }),
    flushAll: () => saver.flush()
  }
})

window.addEventListener('beforeunload', () => void saver.flush())
