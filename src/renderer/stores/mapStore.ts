import { create } from 'zustand'
import type { MapLayer, MapPatch, MapRecord, MarkerKind, PinCategory, PinPatch, PinRecord, ZonePatch, ZoneRecord } from '@shared/domain'
import type { MarkerDate } from '@shared/markerVersions'
import type { FloorAlign, FloorChange } from '@shared/floors'
import { isWorldCategory } from '../lib/pins'
import type { MapImportResult } from '@preload/types'
import { createDebouncedSaver } from '../lib/debounce'
import type { FogBrush } from '../lib/fog'
import type { Vec } from '../lib/mapMath'
import { errorMessage } from '../lib/utils'
import { markerAt, useMarkerDates } from './markerTime'
import { blockedInPast } from './pastLock'
import { useUi } from './uiStore'
import { useWorld } from './worldStore'

/** `tracker` places NPC/monster tokens; `path` adds patrol waypoints to `pathTrackerId`; `area` draws spell areas. */
export type MapTool = 'select' | 'pin' | 'ruler' | 'calibrate' | 'zone' | 'fog' | 'party' | 'tracker' | 'path' | 'area' | 'walls'

/** Phase 26: what a click does with the walls tool (W). */
export type WallTool = 'wall' | 'door' | 'erase' | 'light'

export interface ViewState {
  scale: number
  position: Vec
}

const readFlag = (key: string, fallback: boolean): boolean => {
  try {
    const v = localStorage.getItem(key)
    return v === null ? fallback : v === '1'
  } catch {
    return fallback
  }
}
const writeFlag = (key: string, on: boolean) => {
  try {
    localStorage.setItem(key, on ? '1' : '0')
  } catch {
    // Storage unavailable: the switch lasts for this session only.
  }
}

const reportError = (err: unknown) => useUi.getState().toast(`Auto-save failed: ${errorMessage(err)}`, 'error')

/** Debounced auto-savers (CLAUDE.md: 300–500 ms). */
const mapSaver = createDebouncedSaver<MapPatch>((id, patch) => window.api.maps.update(id, patch), 400, reportError)
const pinSaver = createDebouncedSaver<PinPatch>((id, patch) => window.api.pins.update(id, patch), 400, reportError)
const zoneSaver = createDebouncedSaver<ZonePatch>((id, patch) => window.api.zones.update(id, patch), 400, reportError)

interface MapState {
  maps: MapRecord[]
  activeMapId: string | null
  /** Pins shown on the active map: the versions in effect on the day (Phase 23). */
  pins: PinRecord[]
  /** Encounter zones on the active map (the versions in effect). */
  zones: ZoneRecord[]
  /** Every pin and zone row of the active map the campaign can have, versions not in effect included. */
  pinRows: PinRecord[]
  zoneRows: ZoneRecord[]
  tool: MapTool
  /** Tracker whose patrol path the `path` tool edits. */
  pathTrackerId: string | null
  newPinCategory: PinCategory
  showWalls: boolean
  /** Phase 26: the walls tool's mode and the radius of new lights (feet). */
  wallTool: WallTool
  wallLightFt: number
  /** Outline what the party sees on the DM map (`rf.showSight`). */
  showSight: boolean
  /** Remembered zoom/pan per map for the session. */
  views: Record<string, ViewState>
  /** Fog tool options. `fogRadius` is in screen pixels. */
  fogMode: 'reveal' | 'hide'
  fogBrush: FogBrush
  fogRadius: number
  /** Scrolling in on a sub-map (or out past the whole map) carries on into it (or onto the parent). */
  zoomThrough: boolean
  /** Outline the boxes of sub-maps placed on the map. */
  showRegions: boolean
  /** Sub-map being placed on its parent (the parent is the active map meanwhile). */
  placing: { childId: string; returnTo: string | null } | null
  /** Phase 24: a floor whose image is being lined up on its building's main floor (shown on the main floor). */
  aligning: { floorId: string; returnTo: string | null } | null
  /** Draw the floor below faintly under this one (DM only, `rf.floorBelow`). */
  floorBelow: boolean
  /** The open map's zoom and pan and the canvas size, kept by the canvas (stairs keep the view). */
  liveView: { mapId: string; view: ViewState; size: { width: number; height: number } } | null
  /** The Layers panel stays open while moving from map to map. */
  layersOpen: boolean
  /** *Map over time* (H) stays open too. */
  timeOpen: boolean

  load(): Promise<void>
  reset(): void
  flushAll(): Promise<void>
  selectMap(id: string | null): Promise<void>
  importDialog(parentMapId?: string | null): Promise<void>
  importPaths(paths: string[], parentMapId?: string | null): Promise<void>
  updateMap(id: string, patch: MapPatch): void
  deleteMap(id: string): Promise<void>
  setTool(tool: MapTool): void
  /** Starts adding patrol waypoints to a tracker by clicking the map. */
  editPath(trackerId: string): void
  setNewPinCategory(category: PinCategory): void
  toggleWalls(): void
  setWallOptions(patch: Partial<Pick<MapState, 'wallTool' | 'wallLightFt' | 'showWalls'>>): void
  setShowSight(on: boolean): void
  setView(mapId: string, view: ViewState): void
  setFogOptions(patch: Partial<Pick<MapState, 'fogMode' | 'fogBrush' | 'fogRadius'>>): void
  setZoomThrough(on: boolean): void
  setShowRegions(on: boolean): void
  setLayersOpen(open: boolean): void
  setTimeOpen(open: boolean): void
  /** Opens a map at the given zoom and pan (moving between layers). */
  enterMap(id: string, view: ViewState): Promise<void>
  /** Opens a sub-map's parent to drag and size the sub-map's box on it. */
  startPlacing(childId: string): Promise<void>
  /** Ends placing; with `save`, stores the box. */
  finishPlacing(footprint: MapRecord['footprint'] | null): Promise<void>
  /** Moves a map under another (null = top level); refused by Main for loops. */
  moveMap(id: string, parentMapId: string | null): Promise<boolean>
  /** Phase 24: joins, leaves or edits a building's floors (Main does it; the map list is read again). */
  changeFloor(id: string, change: FloorChange): Promise<boolean>
  /**
   * Phase 25: stores a video map's still frame and the size its decoder reports (Main rescales the grid,
   * pins, zones and sub-map boxes when it differs; the maps and markers are read again then).
   */
  setPoster(id: string, dataUrl: string, size: { width: number; height: number } | null): Promise<void>
  /** Imports images as new floors of `mainId`'s building, from `start` on in direction `dir`. */
  importFloors(mainId: string, start: number, dir: 1 | -1): Promise<void>
  /** Opens the building's main floor to line `floorId`'s image up on it. */
  startAligning(floorId: string): Promise<void>
  /** Ends aligning; with an alignment, stores it. */
  finishAligning(align: FloorAlign | null | undefined): Promise<void>
  setFloorBelow(on: boolean): void
  setLiveView(v: MapState['liveView']): void

  /** `layer` = the map layer the new marker shows at (null = every zoom). */
  createPin(x: number, y: number, layer?: MapLayer | null): Promise<PinRecord | null>
  /** Optimistic update; `immediate` bypasses the debounce (e.g. drag end). */
  updatePin(id: string, patch: PinPatch, immediate?: boolean): void
  deletePin(id: string): Promise<void>

  /** Creates a zone from a polygon (flat [x1, y1, x2, y2, …] in map pixels). */
  createZone(points: number[]): Promise<ZoneRecord | null>
  updateZone(id: string, patch: ZonePatch, immediate?: boolean): void
  deleteZone(id: string): Promise<void>

  /** Reads the active map's pins and zones again (the day changed, or versions did). */
  reloadMarkers(): Promise<void>
  /** *Add a later version*: the world item's version ends at `at` and a copy starts there. Returns the copy's id. */
  addVersion(kind: MarkerKind, id: string, at: MarkerDate): Promise<string | null>
  /** The open campaign's own version of a world item (`removed` = gone in this campaign). Returns its id. */
  campaignVersion(kind: MarkerKind, id: string, removed: boolean): Promise<string | null>
  /** Drops a campaign's own version: the campaign sees the world's again. */
  backToWorld(kind: MarkerKind, id: string): Promise<void>
}

/** A patch that can change which version of an item is in effect. */
const changesWindow = (patch: object) => 'validFrom' in patch || 'validUntil' in patch || 'eraId' in patch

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
    zones: [],
    pinRows: [],
    zoneRows: [],
    tool: 'select',
    pathTrackerId: null,
    newPinCategory: 'location',
    showWalls: false,
    wallTool: 'wall',
    wallLightFt: 30,
    showSight: readFlag('rf.showSight', true),
    views: {},
    fogMode: 'reveal',
    fogBrush: 'rect',
    fogRadius: 40,
    zoomThrough: readFlag('rf.zoomThrough', true),
    showRegions: readFlag('rf.showRegions', true),
    placing: null,
    aligning: null,
    floorBelow: readFlag('rf.floorBelow', false),
    liveView: null,
    layersOpen: false,
    timeOpen: false,

    load: async () => {
      const maps = await window.api.maps.list()
      useMarkerDates.getState().loadWorld(useWorld.getState().session?.world.id ?? null)
      const lastId = localStorage.getItem('rf.lastMap')
      const first = maps.find((m) => m.id === lastId) ?? maps.find((m) => !m.parentMapId) ?? maps[0]
      set({ maps, views: {}, pins: [], zones: [], pinRows: [], zoneRows: [], activeMapId: null })
      if (first) await get().selectMap(first.id)
    },

    reset: () =>
      set({ maps: [], activeMapId: null, pins: [], zones: [], pinRows: [], zoneRows: [], tool: 'select', pathTrackerId: null, views: {}, placing: null, aligning: null, layersOpen: false, timeOpen: false }),

    flushAll: async () => {
      await Promise.all([mapSaver.flush(), pinSaver.flush(), zoneSaver.flush()])
    },

    selectMap: async (id) => {
      await Promise.all([pinSaver.flush(), zoneSaver.flush()])
      if (!id) {
        set({ activeMapId: null, pins: [], zones: [], pinRows: [], zoneRows: [] })
        return
      }
      const at = markerAt()
      const [pins, zones, pinRows, zoneRows] = await Promise.all([
        window.api.pins.list(id, at),
        window.api.zones.list(id, at),
        window.api.pins.rows(id),
        window.api.zones.rows(id)
      ])
      localStorage.setItem('rf.lastMap', id)
      const drawer = useUi.getState().drawer
      if (drawer?.kind === 'pin' || drawer?.kind === 'zone') useUi.getState().closeDrawer()
      // Placing a sub-map ends when its parent is left.
      const placing = get().placing
      const keepPlacing = placing && get().maps.find((m) => m.id === placing.childId)?.parentMapId === id
      // Aligning a floor ends when its main floor is left.
      const aligning = get().aligning
      const keepAligning = aligning && get().maps.find((m) => m.id === aligning.floorId)?.floorOf === id
      set({ activeMapId: id, pins, zones, pinRows, zoneRows, ...(keepPlacing ? {} : { placing: null }), ...(keepAligning ? {} : { aligning: null }) })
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
      // A building follows its main floor's layer and zoom step (Main does the same).
      const follows: Partial<MapRecord> = {}
      if ('layer' in patch) follows.layer = patch.layer ?? null
      if ('layerZoom' in patch && patch.layerZoom !== undefined) follows.layerZoom = patch.layerZoom
      set({
        maps: get().maps.map((m) => (m.id === id ? { ...m, ...patch } : m.floorOf === id && Object.keys(follows).length ? { ...m, ...follows } : m))
      })
      mapSaver.schedule(id, patch)
    },

    deleteMap: async (id) => {
      mapSaver.cancel(id)
      try {
        await mapSaver.flush()
        const target = get().maps.find((m) => m.id === id)
        await window.api.maps.delete(id)
        // Sub-maps move up and a building may hand its main floor on: read the list again.
        const maps = await window.api.maps.list()
        set({ maps })
        const nextInBuilding = target?.floor != null ? maps.find((m) => m.floor != null && (m.id === target.floorOf || m.floorOf === (target.floorOf ?? id))) : undefined
        if (get().activeMapId === id) await get().selectMap(nextInBuilding?.id ?? target?.parentMapId ?? maps[0]?.id ?? null)
        else set({ pins: get().pins.map((p) => (p.linkedMapId === id ? { ...p, linkedMapId: null } : p)) })
      } catch (err) {
        useUi.getState().toast(errorMessage(err), 'error')
      }
    },

    setTool: (tool) => set({ tool, pathTrackerId: tool === 'path' ? get().pathTrackerId : null }),
    editPath: (trackerId) => set({ tool: 'path', pathTrackerId: trackerId }),
    setNewPinCategory: (newPinCategory) => set({ newPinCategory }),
    toggleWalls: () => set({ showWalls: !get().showWalls }),
    setWallOptions: (patch) => set(patch),
    setShowSight: (showSight) => {
      writeFlag('rf.showSight', showSight)
      set({ showSight })
    },
    setView: (mapId, view) => set({ views: { ...get().views, [mapId]: view } }),
    setFogOptions: (patch) => set(patch),
    setZoomThrough: (zoomThrough) => {
      writeFlag('rf.zoomThrough', zoomThrough)
      set({ zoomThrough })
    },
    setShowRegions: (showRegions) => {
      writeFlag('rf.showRegions', showRegions)
      set({ showRegions })
    },
    setLayersOpen: (layersOpen) => set({ layersOpen }),
    setTimeOpen: (timeOpen) => set({ timeOpen }),

    enterMap: async (id, view) => {
      if (!get().maps.some((m) => m.id === id)) return
      set({ views: { ...get().views, [id]: view } })
      await get().selectMap(id)
    },

    startPlacing: async (childId) => {
      const child = get().maps.find((m) => m.id === childId)
      if (!child?.parentMapId) return
      set({ placing: { childId, returnTo: get().activeMapId }, tool: 'select' })
      if (get().activeMapId !== child.parentMapId) await get().selectMap(child.parentMapId)
    },

    finishPlacing: async (footprint) => {
      const placing = get().placing
      set({ placing: null })
      if (!placing || footprint === null) return
      const child = get().maps.find((m) => m.id === placing.childId)
      if (!child) return
      get().updateMap(child.id, { footprint })
      await mapSaver.flush(child.id)
      useUi.getState().toast(`${child.name} placed: scroll in on it to go in`, 'success')
    },

    moveMap: async (id, parentMapId) => {
      try {
        await mapSaver.flush()
        const rec = await window.api.maps.update(id, { parentMapId })
        // A building's floors follow its main floor; a floor moved elsewhere leaves its building.
        const inBuilding = get().maps.some((m) => m.id === id && m.floor != null)
        set({ maps: inBuilding ? await window.api.maps.list() : get().maps.map((m) => (m.id === id ? rec : m)) })
        return true
      } catch (err) {
        useUi.getState().toast(errorMessage(err), 'error')
        return false
      }
    },

    changeFloor: async (id, change) => {
      try {
        await mapSaver.flush()
        await window.api.maps.floor(id, change)
        set({ maps: await window.api.maps.list() })
        return true
      } catch (err) {
        useUi.getState().toast(errorMessage(err), 'error')
        return false
      }
    },

    setPoster: async (id, dataUrl, size) => {
      const before = get().maps.find((m) => m.id === id)
      if (!before) return
      await Promise.all([mapSaver.flush(), pinSaver.flush(), zoneSaver.flush()])
      const rec = await window.api.maps.setPoster(id, dataUrl, size)
      if (rec.width !== before.width || rec.height !== before.height) {
        set({ maps: await window.api.maps.list() })
        if (get().activeMapId === id) await get().reloadMarkers()
      } else set({ maps: get().maps.map((m) => (m.id === id ? rec : m)) })
    },

    importFloors: async (mainId, start, dir) => {
      const main = get().maps.find((m) => m.id === mainId)
      if (!main) return
      try {
        const res = await window.api.maps.importDialog({ parentMapId: main.parentMapId })
        for (const e of res.errors) useUi.getState().toast(`${e.file}: ${e.message}`, 'error')
        if (res.imported.length === 0) return
        set({ maps: [...get().maps, ...res.imported] })
        let floor = start
        for (const rec of res.imported) {
          await window.api.maps.floor(rec.id, { op: 'join', mainId, floor })
          floor += dir
        }
        set({ maps: await window.api.maps.list() })
        const n = res.imported.length
        useUi.getState().toast(`Added ${n} floor${n === 1 ? '' : 's'} to ${main.name}`, 'success')
      } catch (err) {
        useUi.getState().toast(errorMessage(err), 'error')
        set({ maps: await window.api.maps.list() })
      }
    },

    startAligning: async (floorId) => {
      const floor = get().maps.find((m) => m.id === floorId)
      if (!floor?.floorOf) return
      set({ aligning: { floorId, returnTo: get().activeMapId }, placing: null, tool: 'select' })
      if (get().activeMapId !== floor.floorOf) await get().selectMap(floor.floorOf)
    },

    finishAligning: async (align) => {
      const aligning = get().aligning
      set({ aligning: null })
      if (!aligning || align === undefined) return
      const floor = get().maps.find((m) => m.id === aligning.floorId)
      if (!floor) return
      if (await get().changeFloor(floor.id, { op: 'edit', floorAlign: align })) {
        useUi.getState().toast(`${floor.name} lined up with the main floor`, 'success')
      }
    },

    setFloorBelow: (floorBelow) => {
      writeFlag('rf.floorBelow', floorBelow)
      set({ floorBelow })
    },
    setLiveView: (liveView) => set({ liveView }),

    createPin: async (x, y, layer = null) => {
      const mapId = get().activeMapId
      if (!mapId || blockedInPast()) return null
      try {
        const category = get().newPinCategory
        // World-building pins (places, shops, NPCs) are shared by every campaign in the world;
        // quests, encounters and traps belong to the campaign being played. Editable in the drawer.
        const campaignId = isWorldCategory(category) ? null : (useWorld.getState().session?.activeCampaignId ?? null)
        const pin = await window.api.pins.create({ mapId, x, y, category, campaignId, layer })
        set({ pins: [...get().pins, pin], pinRows: [...get().pinRows, pin] })
        return pin
      } catch (err) {
        useUi.getState().toast(errorMessage(err), 'error')
        return null
      }
    },

    updatePin: (id, patch, immediate = false) => {
      if (blockedInPast()) return
      const apply = (p: PinRecord) => (p.id === id ? { ...p, ...patch } : p)
      set({ pins: get().pins.map(apply), pinRows: get().pinRows.map(apply) })
      pinSaver.schedule(id, patch)
      // New dates can put another version in effect: read the map again once they are saved.
      if (changesWindow(patch)) void pinSaver.flush(id).then(() => get().reloadMarkers())
      else if (immediate) void pinSaver.flush(id)
    },

    createZone: async (points) => {
      const mapId = get().activeMapId
      if (!mapId || points.length < 6 || blockedInPast()) return null
      try {
        // Zones are the world's, like the places they mark; a campaign changes or removes one for itself
        // (Map over time), or keeps one to itself with the drawer's switch.
        const n = get().zones.length + 1
        const zone = await window.api.zones.create({ mapId, points, campaignId: null, name: `Zone ${n}` })
        set({ zones: [...get().zones, zone], zoneRows: [...get().zoneRows, zone] })
        return zone
      } catch (err) {
        useUi.getState().toast(errorMessage(err), 'error')
        return null
      }
    },

    updateZone: (id, patch, immediate = false) => {
      if (blockedInPast()) return
      const apply = (z: ZoneRecord) => (z.id === id ? { ...z, ...patch } : z)
      set({ zones: get().zones.map(apply), zoneRows: get().zoneRows.map(apply) })
      zoneSaver.schedule(id, patch)
      if (changesWindow(patch)) void zoneSaver.flush(id).then(() => get().reloadMarkers())
      else if (immediate) void zoneSaver.flush(id)
    },

    deleteZone: async (id) => {
      if (blockedInPast()) return
      zoneSaver.cancel(id)
      set({ zones: get().zones.filter((z) => z.id !== id), zoneRows: get().zoneRows.filter((z) => z.id !== id) })
      const drawer = useUi.getState().drawer
      if (drawer?.kind === 'zone' && drawer.zoneId === id) useUi.getState().closeDrawer()
      try {
        await window.api.zones.delete(id)
        // Deleting a version moves its neighbours' dates.
        await get().reloadMarkers()
      } catch (err) {
        useUi.getState().toast(errorMessage(err), 'error')
      }
    },

    deletePin: async (id) => {
      if (blockedInPast()) return
      pinSaver.cancel(id)
      set({ pins: get().pins.filter((p) => p.id !== id), pinRows: get().pinRows.filter((p) => p.id !== id) })
      const drawer = useUi.getState().drawer
      if (drawer?.kind === 'pin' && drawer.pinId === id) useUi.getState().closeDrawer()
      try {
        await window.api.pins.delete(id)
        await get().reloadMarkers()
      } catch (err) {
        useUi.getState().toast(errorMessage(err), 'error')
      }
    },

    reloadMarkers: async () => {
      const id = get().activeMapId
      if (!id) return
      // Main reads the campaign's clock: save it (and pending marker edits) first.
      await Promise.all([pinSaver.flush(), zoneSaver.flush(), useWorld.getState().flushCampaign()])
      try {
        const at = markerAt()
        const [pins, zones, pinRows, zoneRows] = await Promise.all([
          window.api.pins.list(id, at),
          window.api.zones.list(id, at),
          window.api.pins.rows(id),
          window.api.zones.rows(id)
        ])
        if (get().activeMapId === id) set({ pins, zones, pinRows, zoneRows })
      } catch (err) {
        useUi.getState().toast(errorMessage(err), 'error')
      }
    },

    addVersion: async (kind, id, at) => {
      if (blockedInPast()) return null
      try {
        await Promise.all([pinSaver.flush(), zoneSaver.flush()])
        const res = kind === 'pin' ? await window.api.pins.addVersion(id, at) : await window.api.zones.addVersion(id, at)
        await get().reloadMarkers()
        return res.after.id
      } catch (err) {
        useUi.getState().toast(errorMessage(err), 'error')
        return null
      }
    },

    campaignVersion: async (kind, id, removed) => {
      if (blockedInPast()) return null
      try {
        await Promise.all([pinSaver.flush(), zoneSaver.flush()])
        const row = kind === 'pin' ? await window.api.pins.forCampaign(id, removed) : await window.api.zones.forCampaign(id, removed)
        await get().reloadMarkers()
        return row.id
      } catch (err) {
        useUi.getState().toast(errorMessage(err), 'error')
        return null
      }
    },

    backToWorld: async (kind, id) => {
      if (blockedInPast()) return
      try {
        if (kind === 'pin') {
          pinSaver.cancel(id)
          await window.api.pins.backToWorld(id)
        } else {
          zoneSaver.cancel(id)
          await window.api.zones.backToWorld(id)
        }
        await get().reloadMarkers()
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
    // A building's other floors sit inside its main floor.
    const up = cur.floorOf ?? cur.parentMapId
    cur = up ? byId.get(up) : undefined
  }
  return chain
}
