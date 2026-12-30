/**
 * Phase 26: what the party can see. Walls, object walls and closed doors stop sight; in the dark,
 * each eye sees as far as its own darkvision or the party's light, plus the lit areas of the
 * map's lights it has a line to. Pure (no DOM): shared by the DM map, the Player View frame and tests.
 */
import * as clipping from 'polygon-clipping'
import type { MultiPolygon, Polygon, Ring } from 'polygon-clipping'
import type { CharacterRecord, FogShape, MapLighting, MapRecord, VttData, VttLight, WikiPageRecord } from '@shared/domain'
import { MINUTES_PER_DAY } from '@shared/calendar'
import { homebrewSpecies, mentionsName } from '@shared/homebrew'
import { pxPerFoot } from '@shared/tracker'
import { doorOpen, FOG_AREA_MAX_RINGS, FOG_RING_MAX_NUMBERS, hasWalls, lightOn } from '@shared/walls'
import type { Vec } from './mapMath'

// The package's ESM build has only a default export, its types only named ones: take whichever is there.
const polygonClipping: typeof clipping = (clipping as unknown as { default?: typeof clipping }).default ?? clipping

/** A wall segment: [ax, ay, bx, by] in map pixels. */
export type Segment = readonly [number, number, number, number]

/** Sight as rings of flat points ([x0, y0, x1, y1, …]) filled even-odd: holes are rings inside rings. */
export type SightRings = number[][]

/** Rays cast around a full circle where the range is finite (a 3.75° step). */
const ARC_STEPS = 96
/** Rays are cast this far either side of each wall end, so sight slips past corners. */
const NUDGE = 1e-4
/** Hits closer than this to the eye are ignored: an eye standing on a wall line sees past it. */
const MIN_HIT = 1e-3

/* ------------------------------- the walls ------------------------------- */

/** The segments that stop sight: walls, object walls and the doors that are closed in this campaign. */
export function sightSegments(vtt: VttData | null | undefined, doors?: Record<string, boolean> | null): Segment[] {
  if (!vtt) return []
  const out: Segment[] = []
  const add = (pts: number[]) => {
    for (let i = 0; i + 3 < pts.length; i += 2) {
      const ax = pts[i]!
      const ay = pts[i + 1]!
      const bx = pts[i + 2]!
      const by = pts[i + 3]!
      if (ax !== bx || ay !== by) out.push([ax, ay, bx, by])
    }
  }
  for (const w of vtt.walls) add(w.points)
  for (const w of vtt.objectWalls) add(w.points)
  for (const d of vtt.portals) {
    if (doorOpen(d, doors)) continue
    const [a, b] = d.bounds
    if (a.x !== b.x || a.y !== b.y) out.push([a.x, a.y, b.x, b.y])
  }
  return out
}

/** Segments in grid cells, so a ray only tests the walls along its way. */
export interface SightWorld {
  width: number
  height: number
  segments: Segment[]
  cell: number
  cols: number
  rows: number
  cells: number[][]
  /** Wall ends (deduplicated), where sight turns corners. */
  ends: number[]
  /** Sight polygons already worked out, by eye and range. */
  cache: Map<string, number[]>
}

/** Builds the index for a map of this size; segments outside the map still count where they reach in. */
export function sightWorld(segments: Segment[], width: number, height: number): SightWorld {
  const w = Math.max(1, width)
  const h = Math.max(1, height)
  const cell = Math.max(16, Math.ceil(Math.max(w, h) / 128))
  const cols = Math.ceil(w / cell) + 1
  const rows = Math.ceil(h / cell) + 1
  const cells: number[][] = Array.from({ length: cols * rows }, () => [])
  const clampC = (v: number) => Math.max(0, Math.min(cols - 1, Math.floor(v / cell)))
  const clampR = (v: number) => Math.max(0, Math.min(rows - 1, Math.floor(v / cell)))
  const ends = new Set<string>()
  const endList: number[] = []
  segments.forEach((s, i) => {
    const [ax, ay, bx, by] = s
    // Cells along the segment (a walk in small steps; walls are mostly short).
    const len = Math.hypot(bx - ax, by - ay)
    const steps = Math.max(1, Math.ceil(len / (cell / 2)))
    let last = -1
    for (let k = 0; k <= steps; k++) {
      const t = k / steps
      const c = clampC(ax + (bx - ax) * t)
      const r = clampR(ay + (by - ay) * t)
      const idx = r * cols + c
      if (idx === last) continue
      last = idx
      // A segment crossing a cell corner touches the cells beside it too.
      for (const [dc, dr] of [[0, 0], [1, 0], [-1, 0], [0, 1], [0, -1]] as const) {
        const cc = c + dc
        const rr = r + dr
        if (cc < 0 || rr < 0 || cc >= cols || rr >= rows) continue
        const list = cells[rr * cols + cc]!
        if (list[list.length - 1] !== i) list.push(i)
      }
    }
    for (const [x, y] of [[ax, ay], [bx, by]] as const) {
      const key = `${Math.round(x * 10)},${Math.round(y * 10)}`
      if (ends.has(key)) continue
      ends.add(key)
      endList.push(x, y)
    }
  })
  for (const list of cells) if (list.length > 1) dedupeSorted(list)
  return { width: w, height: h, segments, cell, cols, rows, cells, ends: endList, cache: new Map() }
}

function dedupeSorted(list: number[]): void {
  list.sort((a, b) => a - b)
  let j = 0
  for (let i = 0; i < list.length; i++) if (i === 0 || list[i] !== list[i - 1]) list[j++] = list[i]!
  list.length = j
}

/* -------------------------------- casting -------------------------------- */

/** How far a ray from (ox, oy) in direction (dx, dy) goes before a wall, the map's edge or `max`. */
function castRay(w: SightWorld, ox: number, oy: number, dx: number, dy: number, max: number, seen: Uint32Array, stamp: number): number {
  // The map's edge.
  let best = max
  if (dx > 0) best = Math.min(best, (w.width - ox) / dx)
  else if (dx < 0) best = Math.min(best, -ox / dx)
  if (dy > 0) best = Math.min(best, (w.height - oy) / dy)
  else if (dy < 0) best = Math.min(best, -oy / dy)
  best = Math.max(0, best)
  // Walk the grid cells along the ray (Amanatides & Woo).
  const cell = w.cell
  let c = Math.max(0, Math.min(w.cols - 1, Math.floor(ox / cell)))
  let r = Math.max(0, Math.min(w.rows - 1, Math.floor(oy / cell)))
  const stepC = dx > 0 ? 1 : dx < 0 ? -1 : 0
  const stepR = dy > 0 ? 1 : dy < 0 ? -1 : 0
  const tDeltaC = stepC ? Math.abs(cell / dx) : Infinity
  const tDeltaR = stepR ? Math.abs(cell / dy) : Infinity
  let tMaxC = stepC > 0 ? ((c + 1) * cell - ox) / dx : stepC < 0 ? (c * cell - ox) / dx : Infinity
  let tMaxR = stepR > 0 ? ((r + 1) * cell - oy) / dy : stepR < 0 ? (r * cell - oy) / dy : Infinity
  for (;;) {
    const list = w.cells[r * w.cols + c]
    if (list) {
      for (const i of list) {
        if (seen[i] === stamp) continue
        seen[i] = stamp
        const t = hitSegment(ox, oy, dx, dy, w.segments[i]!)
        if (t !== null && t < best) best = t
      }
    }
    const tNext = Math.min(tMaxC, tMaxR)
    if (tNext >= best) return best
    if (tMaxC < tMaxR) {
      c += stepC
      tMaxC += tDeltaC
      if (c < 0 || c >= w.cols) return best
    } else {
      r += stepR
      tMaxR += tDeltaR
      if (r < 0 || r >= w.rows) return best
    }
  }
}

/** Distance along the ray to the segment, or null if it misses (parallel rays miss). */
function hitSegment(ox: number, oy: number, dx: number, dy: number, s: Segment): number | null {
  const [ax, ay, bx, by] = s
  const ex = bx - ax
  const ey = by - ay
  const den = dx * ey - dy * ex
  if (Math.abs(den) < 1e-12) return null
  const qx = ax - ox
  const qy = ay - oy
  const t = (qx * ey - qy * ex) / den
  const u = (qx * dy - qy * dx) / den
  if (t <= MIN_HIT || u < -1e-9 || u > 1 + 1e-9) return null
  return t
}

/**
 * What an eye at `eye` sees: a polygon (flat points, in order around the eye) bounded by walls,
 * the map's edge and, when `rangePx` is set, a circle of that radius. Rays go to every wall end
 * (and just past it, either way), the map's corners, and around the circle.
 */
export function sightPolygon(eye: Vec, w: SightWorld, rangePx: number | null): number[] {
  const ox = Math.max(0, Math.min(w.width, eye.x))
  const oy = Math.max(0, Math.min(w.height, eye.y))
  const range = rangePx !== null && Number.isFinite(rangePx) ? Math.max(0, rangePx) : null
  if (range === 0) return []
  const key = `${Math.round(ox * 4)},${Math.round(oy * 4)},${range === null ? '-' : Math.round(range)}`
  const hit = w.cache.get(key)
  if (hit) return hit
  const angles: number[] = []
  const reach = range ?? Infinity
  const addEnd = (x: number, y: number) => {
    const dx = x - ox
    const dy = y - oy
    if (range !== null && Math.hypot(dx, dy) > range + 1) return
    const a = Math.atan2(dy, dx)
    angles.push(a - NUDGE, a, a + NUDGE)
  }
  for (let i = 0; i + 1 < w.ends.length; i += 2) addEnd(w.ends[i]!, w.ends[i + 1]!)
  for (const [x, y] of [[0, 0], [w.width, 0], [w.width, w.height], [0, w.height]] as const) addEnd(x, y)
  if (range !== null) {
    for (let k = 0; k < ARC_STEPS; k++) angles.push(-Math.PI + (2 * Math.PI * k) / ARC_STEPS)
    // Where walls cross the edge of the range, so the outline follows them there.
    for (const s of w.segments) for (const a of circleCrossings(ox, oy, range, s)) angles.push(a - NUDGE, a + NUDGE)
  }
  const norm = angles.map((a) => (a > Math.PI ? a - 2 * Math.PI : a < -Math.PI ? a + 2 * Math.PI : a)).sort((a, b) => a - b)
  const seen = new Uint32Array(w.segments.length)
  const out: number[] = []
  let stamp = 0
  let lastA = NaN
  for (const a of norm) {
    if (a - lastA < 1e-9) continue
    lastA = a
    const dx = Math.cos(a)
    const dy = Math.sin(a)
    stamp++
    const t = castRay(w, ox, oy, dx, dy, reach, seen, stamp)
    const x = round2(ox + dx * t)
    const y = round2(oy + dy * t)
    const n = out.length
    if (n >= 2 && out[n - 2] === x && out[n - 1] === y) continue
    out.push(x, y)
  }
  const ring = simplifyRing(out)
  if (w.cache.size > 400) w.cache.clear()
  w.cache.set(key, ring)
  return ring
}

const round2 = (n: number) => Math.round(n * 100) / 100

/**
 * Drops points closer than `tol` px to the last kept one and points on a straight line between their
 * neighbours (rays either side of a corner, many rays along one wall), so fog stays small.
 */
export function simplifyRing(flat: number[], tol = 0.5): number[] {
  const pts: [number, number][] = []
  for (let i = 0; i + 1 < flat.length; i += 2) {
    const x = flat[i]!
    const y = flat[i + 1]!
    const last = pts[pts.length - 1]
    if (last && Math.abs(last[0] - x) < tol && Math.abs(last[1] - y) < tol) continue
    pts.push([x, y])
  }
  const first = pts[0]
  const tail = pts[pts.length - 1]
  if (pts.length > 1 && first && tail && Math.abs(first[0] - tail[0]) < tol && Math.abs(first[1] - tail[1]) < tol) pts.pop()
  if (pts.length < 3) return []
  // Collinear points: twice the triangle's area over the base length is the middle point's distance from the line.
  const keep: [number, number][] = [pts[0]!]
  const n = pts.length
  for (let i = 1; i < n; i++) {
    const a = keep[keep.length - 1]!
    const b = pts[i]!
    const c = pts[(i + 1) % n]!
    const base = Math.hypot(c[0] - a[0], c[1] - a[1])
    const off = base === 0 ? 0 : Math.abs((b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0])) / base
    if (off >= tol / 2) keep.push(b)
  }
  return keep.length >= 3 ? keep.flatMap((p) => p) : []
}

/** Angles from (ox, oy) to where segment `s` crosses the circle of radius `r` around it. */
function circleCrossings(ox: number, oy: number, r: number, s: Segment): number[] {
  const [ax, ay, bx, by] = s
  const dx = bx - ax
  const dy = by - ay
  const fx = ax - ox
  const fy = ay - oy
  const a = dx * dx + dy * dy
  if (a === 0) return []
  const b = 2 * (fx * dx + fy * dy)
  const c = fx * fx + fy * fy - r * r
  const disc = b * b - 4 * a * c
  if (disc < 0) return []
  const sq = Math.sqrt(disc)
  const out: number[] = []
  for (const t of [(-b - sq) / (2 * a), (-b + sq) / (2 * a)]) {
    if (t >= 0 && t <= 1) out.push(Math.atan2(ay + dy * t - oy, ax + dx * t - ox))
  }
  return out
}

/* --------------------------------- light --------------------------------- */

/** A circle as a polygon (lights that cast no shadows). */
function circleRing(x: number, y: number, r: number): number[] {
  const out: number[] = []
  for (let k = 0; k < ARC_STEPS; k++) {
    const a = (2 * Math.PI * k) / ARC_STEPS
    out.push(round2(x + Math.cos(a) * r), round2(y + Math.sin(a) * r))
  }
  return out
}

/** The areas each lit light reaches, stopped by walls unless it casts no shadows. */
export function litAreas(lights: VttLight[], on: Record<string, boolean> | null | undefined, w: SightWorld): number[][] {
  const out: number[][] = []
  for (const l of lights) {
    if (!lightOn(l, on) || !(l.range > 0) || l.intensity <= 0) continue
    const ring = l.shadows ? sightPolygon(l.position, w, l.range) : circleRing(l.position.x, l.position.y, l.range)
    if (ring.length >= 6) out.push(ring)
  }
  return out
}

/** Is it daylight on this map now? A `clock` map is light from 06:00 to 18:00; with no clock it is day. */
export function isDaytime(lighting: MapLighting | null | undefined, gameTime: number | null | undefined): boolean {
  if (!lighting || lighting === 'day') return true
  if (lighting === 'dark') return false
  if (gameTime == null || !Number.isFinite(gameTime)) return true
  const m = ((Math.floor(gameTime) % MINUTES_PER_DAY) + MINUTES_PER_DAY) % MINUTES_PER_DAY
  return m >= 6 * 60 && m < 18 * 60
}

/* --------------------------------- sight --------------------------------- */

/** An eye of the party: where it is and how far it sees in the dark (feet; 0 = only lit areas). */
export interface Eye {
  x: number
  y: number
  darkFt: number
}

/** Everything sight on one map depends on (built once per map, door and light state). */
export interface SightScene {
  world: SightWorld
  day: boolean
  /** The lit areas as one shape (null = none lit, or daylight). */
  lit: MultiPolygon | null
  pxPerFt: number
  /** The party's sight already worked out, by its eyes. */
  seen: Map<string, SightRings>
}

/** The scene for a map: its walls (or none when switched off), its doors and lights in this campaign, and the time. */
export function sightScene(
  map: Pick<MapRecord, 'width' | 'height' | 'vtt' | 'lighting' | 'wallsBlockSight' | 'gridSize' | 'distancePerCell' | 'distanceUnit'>,
  doors: Record<string, boolean> | null | undefined,
  lights: Record<string, boolean> | null | undefined,
  gameTime: number | null | undefined
): SightScene {
  const segments = map.wallsBlockSight === false ? [] : sightSegments(map.vtt, doors)
  const world = sightWorld(segments, map.width, map.height)
  const day = isDaytime(map.lighting, gameTime)
  const rings = day ? [] : litAreas(map.vtt?.lights ?? [], lights, world)
  return { world, day, lit: rings.length ? unionAll(rings.map((r) => [toRing(r)])) : null, pxPerFt: pxPerFoot(map), seen: new Map() }
}

type SceneMap = Parameters<typeof sightScene>[0]
const scenes = new WeakMap<object, Map<string, SightScene>>()
const NO_WALLS = {}

/**
 * The scene for a map, kept while its walls (the same `vtt` object), size, scale, door and light
 * states and the time of day stay the same, so rebuilding a frame doesn't rebuild the walls' index.
 */
export function cachedSightScene(
  map: SceneMap,
  doors: Record<string, boolean> | null | undefined,
  lights: Record<string, boolean> | null | undefined,
  gameTime: number | null | undefined
): SightScene {
  const owner = map.vtt ?? NO_WALLS
  const key = [
    map.width,
    map.height,
    map.wallsBlockSight !== false,
    isDaytime(map.lighting, gameTime),
    pxPerFoot(map),
    JSON.stringify(doors ?? {}),
    JSON.stringify(lights ?? {})
  ].join('|')
  let byKey = scenes.get(owner)
  if (!byKey) scenes.set(owner, (byKey = new Map()))
  const hit = byKey.get(key)
  if (hit) return hit
  const scene = sightScene(map, doors, lights, gameTime)
  if (byKey.size > 8) byKey.clear()
  byKey.set(key, scene)
  return scene
}

/** Does sight on this map need the walls and light (else a distance around each eye will do)? */
export function usesSight(map: Pick<MapRecord, 'vtt' | 'wallsBlockSight' | 'lighting'>, gameTime: number | null | undefined): boolean {
  return (map.wallsBlockSight !== false && hasWalls(map.vtt)) || !isDaytime(map.lighting, gameTime)
}

/** The union of polygons, one at a time so a degenerate one is skipped rather than losing the rest. */
function unionAll(polys: Polygon[]): MultiPolygon {
  let acc: MultiPolygon = []
  for (const p of polys) {
    try {
      acc = acc.length ? polygonClipping.union(acc, p) : polygonClipping.union(p)
    } catch {
      // skip it
    }
  }
  return acc
}

const toRing = (flat: number[]): Ring => {
  const ring: Ring = []
  for (let i = 0; i + 1 < flat.length; i += 2) ring.push([flat[i]!, flat[i + 1]!])
  const first = ring[0]
  if (first) ring.push([first[0], first[1]])
  return ring
}

const fromMulti = (mp: MultiPolygon): SightRings =>
  mp
    .flatMap((poly) =>
      poly.map((ring) => {
        const out: number[] = []
        // polygon-clipping closes rings by repeating the first point; drop it.
        for (let i = 0; i < ring.length - 1; i++) out.push(round2(ring[i]![0]), round2(ring[i]![1]))
        return simplifyRing(out)
      })
    )
    .filter((r) => r.length >= 6)

/** What one eye sees, as polygons: daylight = everything in line of sight; dark = its own range plus the lit areas in line of sight. */
export function eyeSight(eye: Eye, scene: SightScene): Polygon[] {
  if (scene.day) {
    const ring = sightPolygon(eye, scene.world, null)
    return ring.length ? [[toRing(ring)]] : []
  }
  const parts: Polygon[] = []
  const own = eye.darkFt > 0 ? sightPolygon(eye, scene.world, eye.darkFt * scene.pxPerFt) : []
  if (own.length) parts.push([toRing(own)])
  if (scene.lit?.length) {
    const los = sightPolygon(eye, scene.world, null)
    if (los.length) {
      try {
        for (const p of polygonClipping.intersection([toRing(los)], scene.lit)) parts.push(p)
      } catch {
        // A degenerate shape: the eye's own range still counts.
      }
    }
  }
  return parts
}

/** What the whole party sees (the union over its eyes), as even-odd rings. */
export function partySight(eyes: Eye[], scene: SightScene): SightRings {
  const key = eyes.map((e) => `${Math.round(e.x * 4)},${Math.round(e.y * 4)},${e.darkFt}`).join(';')
  const hit = scene.seen.get(key)
  if (hit) return hit
  const parts = eyes.flatMap((e) => eyeSight(e, scene))
  const rings = parts.length === 0 ? [] : parts.length === 1 ? fromMulti([parts[0]!]) : fromMulti(unionAll(parts))
  if (scene.seen.size > 64) scene.seen.clear()
  scene.seen.set(key, rings)
  return rings
}

/** Circles of radius `r` around points, joined (vision by distance, as rings for dimming). */
export function circleSight(points: Vec[], r: number): SightRings {
  if (!(r > 0) || points.length === 0) return []
  return fromMulti(unionAll(points.map((p) => [toRing(circleRing(p.x, p.y, r))])))
}

/** Do these rings fit in one fog shape (Main drops a shape over the limits)? */
export function fitsFogArea(rings: SightRings): boolean {
  return rings.length <= FOG_AREA_MAX_RINGS && rings.every((r) => r.length <= FOG_RING_MAX_NUMBERS)
}

/** Unions sight rings (keeping what the party saw before and what it sees now as one shape). */
export function unionRings(a: SightRings, b: SightRings): SightRings {
  if (!a.length) return b
  if (!b.length) return a
  try {
    return fromMulti(polygonClipping.union(ringsToMulti(a), ringsToMulti(b)))
  } catch {
    return a
  }
}

/** Even-odd rings back into polygons with holes (a ring inside an odd number of others is a hole). */
function ringsToMulti(rings: SightRings): MultiPolygon {
  // XOR of all rings is exactly the even-odd fill.
  const polys = rings.filter((r) => r.length >= 6).map((r) => [toRing(r)] as Polygon)
  if (polys.length === 0) return []
  if (polys.length === 1) return [polys[0]!]
  return polygonClipping.xor(...(polys as [Polygon, ...Polygon[]]))
}

/** Is a point inside sight (even-odd over the rings)? */
export function inSight(rings: SightRings, p: Vec): boolean {
  let inside = false
  for (const pts of rings) {
    for (let i = 0, j = pts.length - 2; i < pts.length - 1; j = i, i += 2) {
      const xi = pts[i]!
      const yi = pts[i + 1]!
      const xj = pts[j]!
      const yj = pts[j + 1]!
      if (yi > p.y !== yj > p.y && p.x < ((xj - xi) * (p.y - yi)) / (yj - yi) + xi) inside = !inside
    }
  }
  return inside
}

/** Sight as a fog edit: an `area` shape revealing (or hiding) the rings. */
export function sightFog(rings: SightRings, mode: FogShape['mode'] = 'reveal'): FogShape | null {
  return rings.length ? { mode, type: 'area', points: [], rings } : null
}

/* ------------------------------ darkvision ------------------------------ */

/** Darkvision in feet from a senses line ("Darkvision 60 ft., passive Perception 12"); 0 = none. */
export function darkvisionFt(text: string | null | undefined): number {
  if (!text) return 0
  const m = /\bdark\s*vision\b[^0-9]{0,12}(\d{1,4})\s*(?:ft|feet|foot|')?/i.exec(text)
  if (m) return Math.min(1000, Number(m[1]))
  const metres = /\bdark\s*vision\b[^0-9]{0,12}(\d{1,3})\s*(?:m|metres|meters)\b/i.exec(text)
  return metres ? Math.round((Number(metres[1]) * 10) / 3) : 0
}

/** How far a character sees in the dark: darkvision in their senses, else the darkvision of the homebrew species page they name. */
export function characterDarkFt(
  pc: Pick<CharacterRecord, 'senses' | 'species'>,
  wiki?: Pick<WikiPageRecord, 'type' | 'title' | 'data'>[] | null
): number {
  const own = darkvisionFt(pc.senses)
  if (own > 0) return own
  const species = (pc.species ?? '').trim()
  if (!species || !wiki?.length) return 0
  const pages = wiki.filter((p) => p.type === 'species')
  const page = pages.find((p) => p.title.trim().toLowerCase() === species.toLowerCase()) ?? pages.find((p) => mentionsName(p.title, species))
  const m = page ? /(\d{1,4})/.exec(homebrewSpecies(page).darkvision) : null
  return m ? Math.min(1000, Number(m[1])) : 0
}

/** Party light sources (bright plus dim light, SRD values), in feet. */
export const PARTY_LIGHTS = [
  { id: 'none', label: 'None', ft: 0 },
  { id: 'candle', label: 'Candle (10 ft)', ft: 10 },
  { id: 'torch', label: 'Torch or Light cantrip (40 ft)', ft: 40 },
  { id: 'lantern', label: 'Lantern (60 ft)', ft: 60 },
  { id: 'daylight', label: 'Daylight spell (120 ft)', ft: 120 }
] as const
