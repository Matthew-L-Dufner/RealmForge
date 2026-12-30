/**
 * Phase 26: walls, doors and lights of a map (`maps.vtt`), cleaned for storage and use.
 * Pure: shared by Main (writes, imports) and the renderer (vision, the Walls panel).
 */
import { MAP_LIGHTINGS, type MapLighting, type Point, type VttData, type VttLight, type VttPortal, type VttWall } from './domain'

/** Most wall segments a map keeps (walls and object walls together). */
export const MAX_WALL_SEGMENTS = 20000
/** Most doors and lights a map keeps. */
export const MAX_DOORS = 2000
export const MAX_LIGHTS = 500
/** Phase 26: an `area` fog shape keeps at most this many rings, each of at most this many numbers. */
export const FOG_AREA_MAX_RINGS = 512
export const FOG_RING_MAX_NUMBERS = 40000

/** Largest coordinate kept, in map pixels (anything past this is junk). */
const MAX_COORD = 1_000_000

const ID_RE = /^[A-Za-z0-9_-]{1,40}$/

const num = (v: unknown): number | null => {
  const n = typeof v === 'number' ? v : typeof v === 'string' && v.trim() !== '' ? Number(v) : NaN
  return Number.isFinite(n) && Math.abs(n) <= MAX_COORD ? n : null
}

const round = (n: number): number => Math.round(n * 100) / 100

function point(v: unknown): Point | null {
  if (!v || typeof v !== 'object') return null
  const o = v as Record<string, unknown>
  const x = num(o.x)
  const y = num(o.y)
  return x === null || y === null ? null : { x: round(x), y: round(y) }
}

function color(v: unknown): string {
  if (typeof v !== 'string') return '#ffffff'
  const h = v.trim().replace(/^#/, '')
  if (/^[0-9a-f]{6}$/i.test(h)) return `#${h.toLowerCase()}`
  if (/^[0-9a-f]{8}$/i.test(h)) return `#${h.slice(0, 6).toLowerCase()}`
  if (/^[0-9a-f]{3}$/i.test(h)) return `#${h.replace(/./g, (c) => c + c).toLowerCase()}`
  return '#ffffff'
}

/** A wall polyline: an even number of finite coordinates, at least one segment. Repeated points are dropped. */
function wall(v: unknown): VttWall | null {
  const raw = v && typeof v === 'object' && Array.isArray((v as VttWall).points) ? (v as VttWall).points : null
  if (!raw) return null
  const pts: number[] = []
  for (let i = 0; i + 1 < raw.length; i += 2) {
    const x = num(raw[i])
    const y = num(raw[i + 1])
    if (x === null || y === null) continue
    const rx = round(x)
    const ry = round(y)
    if (pts.length >= 2 && pts[pts.length - 2] === rx && pts[pts.length - 1] === ry) continue
    pts.push(rx, ry)
  }
  return pts.length >= 4 ? { points: pts } : null
}

/** Ids for doors (`d`) or lights (`l`): kept when valid and unused, else the next free `d1`, `d2`… in order. */
function withIds<T extends { id?: string }>(items: T[], prefix: string): (T & { id: string })[] {
  const used = new Set<string>()
  for (const it of items) if (typeof it.id === 'string' && ID_RE.test(it.id)) used.add(it.id)
  const seen = new Set<string>()
  let n = 1
  return items.map((it) => {
    let id = typeof it.id === 'string' && ID_RE.test(it.id) && !seen.has(it.id) ? it.id : ''
    if (!id) {
      while (used.has(`${prefix}${n}`) || seen.has(`${prefix}${n}`)) n++
      id = `${prefix}${n}`
    }
    seen.add(id)
    return { ...it, id }
  })
}

/**
 * Cleans walls, doors and lights for storage or use: drops anything malformed, caps the counts and
 * gives every door and light a stable id. Older rows have no ids: they get them from their order,
 * so reading the same row twice gives the same ids. Returns null for anything that isn't an object.
 */
export function normalizeVtt(raw: unknown): VttData | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null
  const o = raw as Record<string, unknown>
  let segments = 0
  const walls = (list: unknown): VttWall[] => {
    if (!Array.isArray(list)) return []
    const out: VttWall[] = []
    for (const w of list) {
      const clean = wall(w)
      if (!clean) continue
      const segs = clean.points.length / 2 - 1
      if (segments + segs > MAX_WALL_SEGMENTS) break
      segments += segs
      out.push(clean)
    }
    return out
  }
  const portals: VttPortal[] = []
  for (const p of Array.isArray(o.portals) ? o.portals : []) {
    if (portals.length >= MAX_DOORS) break
    if (!p || typeof p !== 'object') continue
    const r = p as Record<string, unknown>
    const bounds = Array.isArray(r.bounds) ? r.bounds.map(point) : []
    const a = bounds[0]
    const b = bounds[1]
    if (!a || !b || (a.x === b.x && a.y === b.y)) continue
    portals.push({
      ...(typeof r.id === 'string' ? { id: r.id } : {}),
      position: point(r.position) ?? { x: round((a.x + b.x) / 2), y: round((a.y + b.y) / 2) },
      bounds: [a, b],
      rotation: num(r.rotation) ?? 0,
      closed: r.closed !== false,
      freestanding: r.freestanding === true
    })
  }
  const lights: VttLight[] = []
  for (const l of Array.isArray(o.lights) ? o.lights : []) {
    if (lights.length >= MAX_LIGHTS) break
    if (!l || typeof l !== 'object') continue
    const r = l as Record<string, unknown>
    const position = point(r.position)
    const range = num(r.range)
    if (!position || range === null || range <= 0) continue
    const intensity = num(r.intensity)
    lights.push({
      ...(typeof r.id === 'string' ? { id: r.id } : {}),
      position,
      range: round(range),
      intensity: intensity === null ? 1 : Math.max(0, Math.min(10, intensity)),
      color: color(r.color),
      shadows: r.shadows !== false
    })
  }
  return {
    format: num(o.format) ?? 0,
    walls: walls(o.walls),
    objectWalls: walls(o.objectWalls),
    portals: withIds(portals, 'd'),
    lights: withIds(lights, 'l')
  }
}

/** Walls, doors and lights of nothing yet (a map the DM starts drawing on). */
export function emptyVtt(): VttData {
  return { format: 0, walls: [], objectWalls: [], portals: [], lights: [] }
}

/** Does the map have anything that stops sight? */
export function hasWalls(vtt: VttData | null | undefined): boolean {
  return !!vtt && (vtt.walls.length > 0 || vtt.objectWalls.length > 0 || vtt.portals.length > 0)
}

/** How a map is lit, from stored or imported words ("daylight", "night", "time of day"); null = daylight. */
export function readMapLighting(v: unknown): MapLighting | null {
  if (typeof v !== 'string') return null
  const w = v.trim().toLowerCase().replace(/[\s_-]+/g, ' ')
  if ((MAP_LIGHTINGS as readonly string[]).includes(w)) return w === 'day' ? null : (w as MapLighting)
  if (['daylight', 'bright', 'light', 'lit', 'outdoors day', 'sun', 'sunlight'].includes(w)) return null
  if (['dark', 'darkness', 'night', 'unlit', 'underground', 'cave'].includes(w)) return 'dark'
  if (['time of day', 'by the time of day', 'clock', 'by the clock', 'outdoors', 'day and night', 'day night'].includes(w)) return 'clock'
  return null
}

/** A door's state in a campaign: its own override, else the map's. */
export function doorOpen(door: Pick<VttPortal, 'id' | 'closed'>, doors: Record<string, boolean> | null | undefined): boolean {
  const v = door.id ? doors?.[door.id] : undefined
  return typeof v === 'boolean' ? v : !door.closed
}

/** A light's state in a campaign: its own override, else on. */
export function lightOn(light: Pick<VttLight, 'id'>, lights: Record<string, boolean> | null | undefined): boolean {
  const v = light.id ? lights?.[light.id] : undefined
  return typeof v === 'boolean' ? v : true
}

/** Door or light states kept for a campaign: valid ids with true/false, at most `max`. */
export function cleanStateMap(raw: unknown, max = MAX_DOORS): Record<string, boolean> {
  const out: Record<string, boolean> = {}
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return out
  let n = 0
  for (const [k, v] of Object.entries(raw as Record<string, unknown>)) {
    if (n >= max) break
    if (!ID_RE.test(k) || typeof v !== 'boolean') continue
    out[k] = v
    n++
  }
  return out
}

/** Walls, doors and lights scaled by `f` (a scene drawn for a picture of another size). */
export function scaleVtt(vtt: VttData, f: number): VttData {
  if (!(f > 0) || f === 1) return vtt
  const p = (pt: { x: number; y: number }) => ({ x: pt.x * f, y: pt.y * f })
  return {
    ...vtt,
    walls: vtt.walls.map((w) => ({ ...w, points: w.points.map((n) => n * f) })),
    objectWalls: vtt.objectWalls.map((w) => ({ ...w, points: w.points.map((n) => n * f) })),
    portals: vtt.portals.map((d) => ({ ...d, position: p(d.position), bounds: [p(d.bounds[0]), p(d.bounds[1])] })),
    lights: vtt.lights.map((l) => ({ ...l, position: p(l.position), range: l.range * f }))
  }
}
