/**
 * Map layers (world › region › local › place › site): reading and cleaning the stored
 * values. Shared by Main (repo, bundles) and the renderer (map canvas, Player View frame).
 */
import { MAP_LAYERS, type MapFootprint, type MapLayer } from './domain'

export const DEFAULT_LAYER_ZOOM = 2
export const LAYER_ZOOM_MIN = 1.25
export const LAYER_ZOOM_MAX = 16

export function isMapLayer(v: unknown): v is MapLayer {
  return typeof v === 'string' && (MAP_LAYERS as readonly string[]).includes(v)
}

/** 0 = world … 4 = site. */
export function layerIndex(layer: MapLayer): number {
  return MAP_LAYERS.indexOf(layer)
}

/** The layer `steps` closer in than `layer`, stopping at the last one. */
export function layerAfter(layer: MapLayer, steps = 1): MapLayer {
  return MAP_LAYERS[Math.max(0, Math.min(MAP_LAYERS.length - 1, layerIndex(layer) + steps))]!
}

/** Words a bundle (or a DM) may use for a layer. */
const LAYER_WORDS: Record<string, MapLayer> = {
  world: 'world',
  continent: 'world',
  globe: 'world',
  planet: 'world',
  realm: 'world',
  region: 'region',
  regional: 'region',
  kingdom: 'region',
  country: 'region',
  nation: 'region',
  province: 'region',
  local: 'local',
  area: 'local',
  locale: 'local',
  district: 'local',
  wilderness: 'local',
  place: 'place',
  city: 'place',
  town: 'place',
  village: 'place',
  settlement: 'place',
  site: 'site',
  building: 'site',
  dungeon: 'site',
  interior: 'site',
  room: 'site',
  tavern: 'site',
  inn: 'site',
  battle: 'site',
  battlemap: 'site',
  encounter: 'site'
}

/** A layer from its id, a word for it ("city", "dungeon") or its number (0 = world … 4 = site). */
export function readMapLayer(raw: unknown): MapLayer | null {
  if (typeof raw === 'number' && Number.isInteger(raw) && raw >= 0 && raw < MAP_LAYERS.length) return MAP_LAYERS[raw]!
  if (typeof raw !== 'string') return null
  const word = raw
    .trim()
    .toLowerCase()
    .replace(/\s*(?:scale|layer|level|map)$/, '')
    .replace(/[\s_-]+/g, '')
  return isMapLayer(word) ? word : (LAYER_WORDS[word] ?? null)
}

/** A footprint box from `{ x, y, width, height }` (or `w`/`h`) or `[x, y, width, height]`; null if it isn't one. */
export function normalizeFootprint(raw: unknown): MapFootprint | null {
  let v: unknown[] | null = null
  if (Array.isArray(raw)) v = raw.slice(0, 4)
  else if (raw && typeof raw === 'object') {
    const o = raw as Record<string, unknown>
    v = [o.x, o.y, o.width ?? o.w, o.height ?? o.h]
  }
  if (!v || v.length < 4) return null
  const [x, y, width, height] = v.map((n) => (typeof n === 'number' ? n : typeof n === 'string' ? Number(n) : NaN))
  if (![x, y, width, height].every((n) => Number.isFinite(n))) return null
  if (!(width! > 0) || !(height! > 0)) return null
  return { x: x!, y: y!, width: width!, height: height! }
}

export function normalizeLayerZoom(raw: unknown): number {
  const n = typeof raw === 'number' ? raw : typeof raw === 'string' ? Number(raw.replace(/^[x×]|[x×]$/gi, '')) : NaN
  if (!Number.isFinite(n)) return DEFAULT_LAYER_ZOOM
  return Math.min(LAYER_ZOOM_MAX, Math.max(LAYER_ZOOM_MIN, Math.round(n * 100) / 100))
}
