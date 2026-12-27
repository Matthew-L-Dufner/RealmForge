/**
 * Map layers on the canvas (pure, unit-tested): which layer a zoom shows, which markers show
 * at it, and moving between a map and its sub-maps by zooming. Scrolling in on a sub-map's
 * box (its footprint) carries on into the sub-map with the same spot under the pointer;
 * scrolling out past the whole map carries on onto its parent the same way.
 */
import { MAP_LAYERS, type MapLayer, type MapRecord, type PinRecord } from '@shared/domain'
import { DEFAULT_LAYER_ZOOM, layerAfter, layerIndex, normalizeLayerZoom } from '@shared/mapLayers'
import { viewOnFloor } from '@shared/floors'
import { MAX_ZOOM, fitToView, screenToWorld, type Vec } from './mapMath'

export const LAYER_LABEL: Record<MapLayer, string> = {
  world: 'World',
  region: 'Region',
  local: 'Local',
  place: 'Place / City',
  site: 'Building / Dungeon'
}

export const LAYER_HINT: Record<MapLayer, string> = {
  world: 'Continents, oceans, the whole setting',
  region: 'Kingdoms, provinces, mountain ranges',
  local: 'A few days of travel around a place',
  place: 'Cities, towns, villages',
  site: 'Taverns, inns, dungeons, rooms'
}

export interface View {
  scale: number
  position: Vec
}

export interface Viewport {
  width: number
  height: number
}

/** A move to another map: which one, and the view to open it at. */
export interface LayerJump {
  mapId: string
  view: View
  /** footprint = the same spot stays under the pointer; pin = centred on the pin that opens it; parent = the whole parent map. */
  via: 'footprint' | 'pin' | 'parent'
}

/** How close a pin that opens a map must be to the pointer (screen px) for scrolling in to enter it. */
export const PIN_REACH_PX = 36
/** Coming back out through a pin lands this much short of the zoom that goes back in. */
export const ZOOM_BACK = 1.25

export function zoomStep(map: Pick<MapRecord, 'layerZoom'>): number {
  return normalizeLayerZoom(map.layerZoom ?? DEFAULT_LAYER_ZOOM)
}

export function fitScale(map: Pick<MapRecord, 'width' | 'height'>, viewport: Viewport): number {
  return fitToView(map.width, map.height, viewport.width, viewport.height).scale
}

/** Zoom compared with the whole map fitting the window (1 = fitted). */
export function relativeZoom(map: Pick<MapRecord, 'width' | 'height'>, scale: number, viewport: Viewport): number {
  const fit = fitScale(map, viewport)
  return fit > 0 ? scale / fit : 1
}

/** The layer a zoom shows: the map's own layer, one closer in each time the zoom grows by `layerZoom`. Null for a map without a layer. */
export function viewLayer(map: Pick<MapRecord, 'layer' | 'layerZoom' | 'width' | 'height'>, scale: number, viewport: Viewport): MapLayer | null {
  if (!map.layer) return null
  const rel = relativeZoom(map, scale, viewport)
  const steps = rel <= 1 ? 0 : Math.floor(Math.log(rel) / Math.log(zoomStep(map)) + 1e-9)
  return layerAfter(map.layer, steps)
}

/** The layers a map's zoom goes through, from its own, with the zoom (× fitted) each starts at. */
export function layerLadder(map: Pick<MapRecord, 'layer' | 'layerZoom'>): { layer: MapLayer; zoom: number }[] {
  if (!map.layer) return []
  const step = zoomStep(map)
  const from = layerIndex(map.layer)
  return MAP_LAYERS.slice(from).map((layer, k) => ({ layer, zoom: Math.pow(step, k) }))
}

/** A view that shows `layer`, centred on the same point as `view`. */
export function viewForLayer(map: MapRecord, layer: MapLayer, view: View, viewport: Viewport): View {
  const rung = layerLadder(map).find((r) => r.layer === layer)
  if (!rung || rung.zoom === 1) return fitToView(map.width, map.height, viewport.width, viewport.height)
  // A little past the start, so the layer shows for sure.
  const scale = fitScale(map, viewport) * rung.zoom * 1.02
  const center = screenToWorld({ x: viewport.width / 2, y: viewport.height / 2 }, view.scale, view.position)
  return { scale, position: { x: viewport.width / 2 - center.x * scale, y: viewport.height / 2 - center.y * scale } }
}

/**
 * Does a marker show at the layer the map is zoomed to? Markers without a layer, and every
 * marker on a map without one, show at every zoom. A marker set broader than its map shows at
 * the map's own layer.
 */
export function pinShownAt(pin: Pick<PinRecord, 'layer'>, map: Pick<MapRecord, 'layer'>, layer: MapLayer | null): boolean {
  if (!pin.layer || !map.layer || !layer) return true
  return Math.max(layerIndex(pin.layer), layerIndex(map.layer)) === layerIndex(layer)
}

/**
 * Markers that may lead into a sub-map when scrolling in: those opening a map that are showing
 * now or belong to a broader layer than the zoom (zoomed past, still under the pointer), not
 * ones of a closer layer that hasn't shown yet.
 */
export function pinsLeadingIn(pins: PinRecord[], map: Pick<MapRecord, 'layer'>, layer: MapLayer | null): PinRecord[] {
  return pins.filter((p) => p.linkedMapId && (!p.layer || !map.layer || !layer || layerIndex(p.layer) <= layerIndex(layer)))
}

/** The layer a new marker gets: the one the map is zoomed to (null on a map without layers). */
export function newPinLayer(map: Pick<MapRecord, 'layer'>, layer: MapLayer | null): MapLayer | null {
  return map.layer ? layer : null
}

/** How deep a map is: its layer, else how many parents it has (capped at the last layer). */
export function mapLevel(map: MapRecord, maps: MapRecord[]): number {
  if (map.layer) return layerIndex(map.layer)
  const byId = new Map(maps.map((m) => [m.id, m]))
  const seen = new Set<string>([map.id])
  let depth = 0
  let cur = map.parentMapId ? byId.get(map.parentMapId) : undefined
  while (cur && !seen.has(cur.id)) {
    seen.add(cur.id)
    if (cur.layer) return Math.min(MAP_LAYERS.length - 1, layerIndex(cur.layer) + depth + 1)
    depth++
    cur = cur.parentMapId ? byId.get(cur.parentMapId) : undefined
  }
  return Math.min(MAP_LAYERS.length - 1, depth)
}

/** Layers between a map and one it opens (at least 1). */
export function levelGap(from: MapRecord, to: MapRecord, maps: MapRecord[]): number {
  return Math.max(1, mapLevel(to, maps) - mapLevel(from, maps))
}

/** Sub-maps placed on `map` (with a footprint on it). */
export function placedChildren(map: Pick<MapRecord, 'id'>, maps: MapRecord[]): MapRecord[] {
  return maps.filter((m) => m.parentMapId === map.id && m.footprint && m.id !== map.id)
}

/** The placed sub-map whose box holds a point of `map` (the smallest when boxes overlap). */
export function childAt(map: Pick<MapRecord, 'id'>, maps: MapRecord[], point: Vec): MapRecord | null {
  let best: MapRecord | null = null
  let bestArea = Infinity
  for (const m of placedChildren(map, maps)) {
    const f = m.footprint!
    if (point.x < f.x || point.y < f.y || point.x > f.x + f.width || point.y > f.y + f.height) continue
    const area = f.width * f.height
    if (area < bestArea) {
      best = m
      bestArea = area
    }
  }
  return best
}

/** The scale at which `child` (placed on its parent) fills the window like the child fitted. */
export function enterScale(child: MapRecord, viewport: Viewport): number {
  const f = child.footprint
  if (!f) return Infinity
  return fitScale(child, viewport) * (child.width / f.width)
}

/** The highest zoom the parent may reach at a point: far enough in to enter the sub-map there. */
export function zoomCeiling(map: Pick<MapRecord, 'id'>, maps: MapRecord[], point: Vec, viewport: Viewport): number {
  const child = childAt(map, maps, point)
  return child ? Math.max(MAX_ZOOM, enterScale(child, viewport) * 1.05) : MAX_ZOOM
}

/** Child-map view for a parent view, keeping the point under `pointer` in place. */
export function childView(child: MapRecord, parentView: View, pointer: Vec): View {
  const f = child.footprint!
  const scale = parentView.scale * (f.width / child.width)
  const w = screenToWorld(pointer, parentView.scale, parentView.position)
  const c = { x: ((w.x - f.x) * child.width) / f.width, y: ((w.y - f.y) * child.height) / f.height }
  return { scale, position: { x: pointer.x - c.x * scale, y: pointer.y - c.y * scale } }
}

/** Parent-map view for a child view, keeping the point under `pointer` in place. */
export function parentView(child: MapRecord, view: View, pointer: Vec): View {
  const f = child.footprint!
  const scale = view.scale * (child.width / f.width)
  const c = screenToWorld(pointer, view.scale, view.position)
  const p = { x: f.x + (c.x * f.width) / child.width, y: f.y + (c.y * f.height) / child.height }
  return { scale, position: { x: pointer.x - p.x * scale, y: pointer.y - p.y * scale } }
}

/**
 * Scrolling in to `next` with the pointer at `pointer` (screen px): the sub-map to carry on
 * into, or null to keep zooming this map. A placed sub-map is entered once its box fills the
 * window as the sub-map would fitted; a pin that opens a map, once the zoom reaches the
 * sub-map's layer (one `layerZoom` step per layer) with the pointer on the pin.
 * `pins` are the markers showing on this map.
 */
export function zoomInJump(
  map: MapRecord,
  maps: MapRecord[],
  pins: PinRecord[],
  next: View,
  pointer: Vec,
  viewport: Viewport,
  /** Phase 24: the floor to go into when the sub-map is a building (the party's floor); the map itself otherwise. */
  enterFloor: (m: MapRecord) => MapRecord = (m) => m
): LayerJump | null {
  const w = screenToWorld(pointer, next.scale, next.position)
  const child = childAt(map, maps, w)
  if (child) {
    if (next.scale < enterScale(child, viewport) * (1 - 1e-9)) return null
    const view = childView(child, next, pointer)
    const floor = enterFloor(child)
    if (floor.id !== child.id) return { mapId: floor.id, view: viewOnFloor(child, floor, view), via: 'footprint' }
    return { mapId: child.id, view, via: 'footprint' }
  }
  let best: { pin: PinRecord; target: MapRecord; d: number } | null = null
  for (const pin of pins) {
    if (!pin.linkedMapId || pin.linkedMapId === map.id) continue
    const target = maps.find((m) => m.id === pin.linkedMapId)
    if (!target) continue
    const d = Math.hypot(pin.x - w.x, pin.y - w.y) * next.scale
    if (d <= PIN_REACH_PX && (!best || d < best.d)) best = { pin, target, d }
  }
  if (!best) return null
  const needed = Math.pow(zoomStep(map), levelGap(map, best.target, maps))
  if (relativeZoom(map, next.scale, viewport) < needed * (1 - 1e-9)) return null
  // A pin that opens a building's main floor leads to the party's floor; a pin to one floor goes to that floor.
  const target = best.target.floorOf ? best.target : enterFloor(best.target)
  return { mapId: target.id, view: fitToView(target.width, target.height, viewport.width, viewport.height), via: 'pin' }
}

/**
 * Scrolling out to `next` past the whole map: the map to carry on onto, or null to keep
 * zooming this one. Its box on its parent keeps the spot under the pointer; otherwise a pin
 * that opens it (on its parent first) is put under the pointer, just short of the zoom that
 * goes back in; otherwise the parent opens whole. `links` are the pins that open this map.
 */
export function zoomOutJump(map: MapRecord, maps: MapRecord[], links: PinRecord[], next: View, pointer: Vec, viewport: Viewport): LayerJump | null {
  if (next.scale >= fitScale(map, viewport) * (1 - 1e-9)) return null
  // Phase 24: every floor of a building leaves through the main floor's box on the parent.
  const main = map.floorOf ? maps.find((m) => m.id === map.floorOf && m.id !== map.id) : undefined
  if (main) return outOf(main, maps, links, viewOnFloor(map, main, next), pointer, viewport)
  return outOf(map, maps, links, next, pointer, viewport)
}

function outOf(map: MapRecord, maps: MapRecord[], links: PinRecord[], next: View, pointer: Vec, viewport: Viewport): LayerJump | null {
  const parent = map.parentMapId ? maps.find((m) => m.id === map.parentMapId && m.id !== map.id) : undefined
  if (parent && map.footprint) return { mapId: parent.id, view: parentView(map, next, pointer), via: 'footprint' }
  const others = links.filter((p) => p.mapId !== map.id && maps.some((m) => m.id === p.mapId))
  const pin = others.find((p) => p.mapId === parent?.id) ?? others[0]
  if (pin) {
    const host = maps.find((m) => m.id === pin.mapId)!
    const scale = (fitScale(host, viewport) * Math.pow(zoomStep(host), levelGap(host, map, maps))) / ZOOM_BACK
    return { mapId: host.id, view: { scale, position: { x: pointer.x - pin.x * scale, y: pointer.y - pin.y * scale } }, via: 'pin' }
  }
  if (parent) return { mapId: parent.id, view: fitToView(parent.width, parent.height, viewport.width, viewport.height), via: 'parent' }
  return null
}

/** The ids of a map's sub-maps, theirs and so on (for a building's main floor: every floor's too). */
export function descendantIds(maps: MapRecord[], id: string): Set<string> {
  const out = new Set<string>()
  const walk = (parent: string) => {
    for (const m of maps) {
      if (m.parentMapId === parent && !out.has(m.id) && m.id !== id) {
        out.add(m.id)
        walk(m.id)
      }
    }
  }
  walk(id)
  for (const m of maps) if (m.floorOf === id) walk(m.id)
  return out
}

/** Maps a map may be moved under: not itself and not one of its own sub-maps. */
export function moveTargets(maps: MapRecord[], id: string): MapRecord[] {
  const blocked = descendantIds(maps, id)
  return maps.filter((m) => m.id !== id && !blocked.has(m.id))
}

/** A starting box for placing `child` on `parent`: centred, a quarter of the parent's width, the child's shape. */
export function defaultFootprint(child: Pick<MapRecord, 'width' | 'height'>, parent: Pick<MapRecord, 'width' | 'height'>, center?: Vec) {
  const ratio = child.height / Math.max(1, child.width)
  let width = parent.width / 4
  let height = width * ratio
  if (height > parent.height / 2) {
    height = parent.height / 2
    width = height / ratio
  }
  const cx = center?.x ?? parent.width / 2
  const cy = center?.y ?? parent.height / 2
  return { x: cx - width / 2, y: cy - height / 2, width, height }
}
