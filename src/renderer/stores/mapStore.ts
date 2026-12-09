import { create } from 'zustand'
import type { MapPatch, MapRecord, PinCategory, PinPatch, PinRecord } from '@shared/domain'
import { isWorldCategory } from '../lib/pins'
import type { MapImportResult } from '@preload/types'
import { createDebouncedSaver } from '../lib/debounce'
import type { Vec } from '../lib/mapMath'
import { errorMessage } from '../lib/utils'
import { useUi } from './uiStore'
import { useWorld } from './worldStore'

export type MapTool = 'select' | 'pin' | 'ruler' | 'calibrate'

export interface ViewState {
  scale: number
  position: Vec
}

const reportError = (err: unknown) => useUi.getState().toast(`Auto-save failed: ${errorMessage(err)}`, 'error')

/** Debounced auto-savers (CLAUDE.md: 300–500 ms). */
const mapSaver = createDebouncedSaver<MapPatch>((id, patch) => window.api.maps.update(id, patch), 400, reportError)
const pinSaver = createDebouncedSaver<PinPatch>((id, patch) => window.api.pins.update(id, patch), 400, reportError)

interface MapState {
  maps: MapRecord[]
  activeMapId: string | null
  pins: PinRecord[]
  tool: MapTool
  newPinCategory: PinCategory
  showWalls: boolean
  /** Remembered zoom/pan per map for the session. */
  views: Record<string, ViewState>

  load(): Promise<void>
  reset(): void
  flushAll(): Promise<void>
  selectMap(id: string | null): Promise<void>
  importDialog(parentMapId?: string | null): Promise<void>
  importPaths(paths: string[], parentMapId?: string | null): Promise<void>
  updateMap(id: string, patch: MapPatch): void
  deleteMap(id: string): Promise<void>
  setTool(tool: MapTool): void
  setNewPinCategory(category: PinCategory): void
  toggleWalls(): void
  setView(mapId: string, view: ViewState): void

  createPin(x: number, y: number): Promise<PinRecord | null>
  /** Optimistic update; `immediate` bypasses the debounce (e.g. drag end). */
  updatePin(id: string, patch: PinPatch, immediate?: boolean): void
  deletePin(id: string): Promise<void>
}

export const useMaps = create<MapState>((set, get) => {
  const handleImport = async (res: MapImportResult) => {
    const ui = useUi.getState()
    for (const e of res.errors) ui.toast(`${e.file}: ${e.message}`, 'error')
    if (res.imported.length === 0) return
    set({ maps: [...get().maps, ...res.imported] })
    ui.toast(`Imported ${res.imported.length} map${res.imported.length === 1 ? '' : 's'}`, 'success')
    await get().selectMap(res.imported[0]!.id)
  }

  return {
    maps: [],
    activeMapId: null,
    pins: [],
    tool: 'select',
    newPinCategory: 'location',
    showWalls: false,
    views: {},

    load: async () => {
      const maps = await window.api.maps.list()
      const lastId = localStorage.getItem('rf.lastMap')
      const first = maps.find((m) => m.id === lastId) ?? maps.find((m) => !m.parentMapId) ?? maps[0]
      set({ maps, views: {}, pins: [], activeMapId: null })
      if (first) await get().selectMap(first.id)
    },

    reset: () => set({ maps: [], activeMapId: null, pins: [], tool: 'select', views: {} }),

    flushAll: async () => {
      await Promise.all([mapSaver.flush(), pinSaver.flush()])
    },

    selectMap: async (id) => {
      await pinSaver.flush()
      if (!id) {
        set({ activeMapId: null, pins: [] })
        return
      }
      const pins = await window.api.pins.list(id)
      localStorage.setItem('rf.lastMap', id)
      const drawer = useUi.getState().drawer
      if (drawer?.kind === 'pin') useUi.getState().closeDrawer()
      set({ activeMapId: id, pins })
    },

    importDialog: async (parentMapId = null) => {
      try {
        await handleImport(await window.api.maps.importDialog({ parentMapId }))
      } catch (err) {
        useUi.getState().toast(errorMessage(err), 'error')
      }
    },

    importPaths: async (paths, parentMapId = null) => {
      try {
        await handleImport(await window.api.maps.importPaths(paths, { parentMapId }))
      } catch (err) {
        useUi.getState().toast(errorMessage(err), 'error')
      }
    },

    updateMap: (id, patch) => {
      set({ maps: get().maps.map((m) => (m.id === id ? { ...m, ...patch } : m)) })
      mapSaver.schedule(id, patch)
    },

    deleteMap: async (id) => {
      mapSaver.cancel(id)
      try {
        await window.api.maps.delete(id)
        const target = get().maps.find((m) => m.id === id)
        const maps = get()
          .maps.filter((m) => m.id !== id)
          .map((m) => (m.parentMapId === id ? { ...m, parentMapId: target?.parentMapId ?? null } : m))
        set({ maps })
        if (get().activeMapId === id) await get().selectMap(target?.parentMapId ?? maps[0]?.id ?? null)
        else set({ pins: get().pins.map((p) => (p.linkedMapId === id ? { ...p, linkedMapId: null } : p)) })
      } catch (err) {
        useUi.getState().toast(errorMessage(err), 'error')
      }
    },

    setTool: (tool) => set({ tool }),
    setNewPinCategory: (newPinCategory) => set({ newPinCategory }),
    toggleWalls: () => set({ showWalls: !get().showWalls }),
    setView: (mapId, view) => set({ views: { ...get().views, [mapId]: view } }),

    createPin: async (x, y) => {
      const mapId = get().activeMapId
      if (!mapId) return null
      try {
        const category = get().newPinCategory
        // World-building pins (places, shops, NPCs) are shared by every campaign in the world;
        // quests, encounters and traps belong to the campaign being played. Editable in the drawer.
        const campaignId = isWorldCategory(category) ? null : (useWorld.getState().session?.activeCampaignId ?? null)
        const pin = await window.api.pins.create({ mapId, x, y, category, campaignId })
        set({ pins: [...get().pins, pin] })
        return pin
      } catch (err) {
        useUi.getState().toast(errorMessage(err), 'error')
        return null
      }
    },

    updatePin: (id, patch, immediate = false) => {
      set({ pins: get().pins.map((p) => (p.id === id ? { ...p, ...patch } : p)) })
      pinSaver.schedule(id, patch)
      if (immediate) void pinSaver.flush(id)
    },

    deletePin: async (id) => {
      pinSaver.cancel(id)
      set({ pins: get().pins.filter((p) => p.id !== id) })
      const drawer = useUi.getState().drawer
      if (drawer?.kind === 'pin' && drawer.pinId === id) useUi.getState().closeDrawer()
      try {
        await window.api.pins.delete(id)
      } catch (err) {
        useUi.getState().toast(errorMessage(err), 'error')
      }
    }
  }
})

window.addEventListener('beforeunload', () => {
  void useMaps.getState().flushAll()
})

/** Breadcrumb chain from root map to `mapId`. */
export function mapAncestry(maps: MapRecord[], mapId: string | null): MapRecord[] {
  const byId = new Map(maps.map((m) => [m.id, m]))
  const chain: MapRecord[] = []
  const seen = new Set<string>()
  let cur = mapId ? byId.get(mapId) : undefined
  while (cur && !seen.has(cur.id)) {
    seen.add(cur.id)
    chain.unshift(cur)
    cur = cur.parentMapId ? byId.get(cur.parentMapId) : undefined
  }
  return chain
}
