/**
 * Phase 26: editing a map's walls, doors and lights in the Walls panel. Pure: each edit returns
 * a new `VttData` (ids from `normalizeVtt`), so the panel can keep the old one for undo.
 */
import type { MapRecord, VttData } from '@shared/domain'
import { emptyVtt, normalizeVtt } from '@shared/walls'
import { pxPerFoot } from '@shared/tracker'
import type { Vec } from './mapMath'

const clean = (v: VttData): VttData => normalizeVtt(v) ?? emptyVtt()

/** A fresh id for a door or light drawn here, so it never takes over a deleted one's state in a campaign. */
const freshId = (prefix: string) => `${prefix}${Date.now().toString(36)}${Math.floor(Math.random() * 46656).toString(36)}`

/** Adds a wall through these points (a polyline; at least two different points). */
export function addWall(vtt: VttData | null, points: Vec[]): VttData {
  const base = vtt ?? emptyVtt()
  if (points.length < 2) return base
  return clean({ ...base, walls: [...base.walls, { points: points.flatMap((p) => [p.x, p.y]) }] })
}

/** Adds a closed door from `a` to `b`. */
export function addDoor(vtt: VttData | null, a: Vec, b: Vec): VttData {
  const base = vtt ?? emptyVtt()
  if (a.x === b.x && a.y === b.y) return base
  const door = {
    id: freshId('d'),
    position: { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 },
    bounds: [{ x: a.x, y: a.y }, { x: b.x, y: b.y }] as [Vec, Vec],
    rotation: Math.atan2(b.y - a.y, b.x - a.x),
    closed: true,
    freestanding: false
  }
  return clean({ ...base, portals: [...base.portals, door] })
}

/** Adds a light reaching `feet` (bright plus dim) on this map's scale. */
export function addLight(vtt: VttData | null, map: Pick<MapRecord, 'gridSize' | 'distancePerCell' | 'distanceUnit'>, at: Vec, feet: number): VttData {
  const base = vtt ?? emptyVtt()
  const range = Math.max(1, feet) * pxPerFoot(map)
  return clean({ ...base, lights: [...base.lights, { id: freshId('l'), position: { x: at.x, y: at.y }, range, intensity: 1, color: '#ffd9a0', shadows: true }] })
}

function distToSegment(p: Vec, ax: number, ay: number, bx: number, by: number): number {
  const dx = bx - ax
  const dy = by - ay
  const len2 = dx * dx + dy * dy
  const t = len2 === 0 ? 0 : Math.max(0, Math.min(1, ((p.x - ax) * dx + (p.y - ay) * dy) / len2))
  return Math.hypot(p.x - (ax + t * dx), p.y - (ay + t * dy))
}

/** What erasing at `p` would hit: the nearest light, door or wall segment within `tol` pixels. */
export type EraseHit = { kind: 'light' | 'door'; index: number } | { kind: 'wall' | 'objectWall'; index: number; segment: number }

export function eraseTarget(vtt: VttData | null, p: Vec, tol: number): EraseHit | null {
  if (!vtt) return null
  let best: { d: number; hit: EraseHit } | null = null
  const consider = (d: number, hit: EraseHit) => {
    if (d <= tol && (!best || d < best.d)) best = { d, hit }
  }
  // Lights and doors first: they sit on top of walls and are small.
  vtt.lights.forEach((l, index) => consider(Math.hypot(l.position.x - p.x, l.position.y - p.y) * 0.5, { kind: 'light', index }))
  vtt.portals.forEach((d, index) => consider(distToSegment(p, d.bounds[0].x, d.bounds[0].y, d.bounds[1].x, d.bounds[1].y) * 0.75, { kind: 'door', index }))
  for (const kind of ['walls', 'objectWalls'] as const) {
    vtt[kind].forEach((w, index) => {
      for (let i = 0; i + 3 < w.points.length; i += 2) {
        consider(distToSegment(p, w.points[i]!, w.points[i + 1]!, w.points[i + 2]!, w.points[i + 3]!), {
          kind: kind === 'walls' ? 'wall' : 'objectWall',
          index,
          segment: i / 2
        })
      }
    })
  }
  return (best as { d: number; hit: EraseHit } | null)?.hit ?? null
}

/** Removes what `eraseTarget` hit: a light, a door, or one segment of a wall (the wall splits in two). */
export function eraseAt(vtt: VttData | null, p: Vec, tol: number): VttData | null {
  const hit = eraseTarget(vtt, p, tol)
  if (!vtt || !hit) return null
  if (hit.kind === 'light') return clean({ ...vtt, lights: vtt.lights.filter((_, i) => i !== hit.index) })
  if (hit.kind === 'door') return clean({ ...vtt, portals: vtt.portals.filter((_, i) => i !== hit.index) })
  if (!('segment' in hit)) return null
  const key = hit.kind === 'wall' ? 'walls' : 'objectWalls'
  const list = vtt[key]
  const w = list[hit.index]!
  const before = w.points.slice(0, (hit.segment + 1) * 2)
  const after = w.points.slice((hit.segment + 1) * 2)
  const parts = [before, after].filter((pts) => pts.length >= 4).map((points) => ({ points }))
  return clean({ ...vtt, [key]: [...list.slice(0, hit.index), ...parts, ...list.slice(hit.index + 1)] })
}

/**
 * Where a click puts a wall point: on a wall end within `tol` pixels, else on a grid corner within a
 * quarter of a cell, else where it was clicked. Alt (`free`) skips the snapping.
 */
export function snapWallPoint(
  p: Vec,
  vtt: VttData | null,
  map: Pick<MapRecord, 'gridType' | 'gridSize' | 'gridOffsetX' | 'gridOffsetY'>,
  tol: number,
  free = false
): Vec {
  if (free) return p
  let best: Vec | null = null
  let bestD = tol
  const ends = (pts: number[]) => {
    for (let i = 0; i + 1 < pts.length; i += 2) {
      const d = Math.hypot(pts[i]! - p.x, pts[i + 1]! - p.y)
      if (d <= bestD) {
        bestD = d
        best = { x: pts[i]!, y: pts[i + 1]! }
      }
    }
  }
  if (vtt) {
    for (const w of vtt.walls) ends(w.points)
    for (const w of vtt.objectWalls) ends(w.points)
    for (const d of vtt.portals) ends([d.bounds[0].x, d.bounds[0].y, d.bounds[1].x, d.bounds[1].y])
  }
  if (best) return best
  if (map.gridType === 'square' && map.gridSize >= 4) {
    const cx = Math.round((p.x - map.gridOffsetX) / map.gridSize) * map.gridSize + map.gridOffsetX
    const cy = Math.round((p.y - map.gridOffsetY) / map.gridSize) * map.gridSize + map.gridOffsetY
    if (Math.hypot(cx - p.x, cy - p.y) <= map.gridSize / 4) return { x: cx, y: cy }
  }
  return p
}

/** "12 walls · 3 doors · 2 lights" for the panel. */
export function wallCounts(vtt: VttData | null): { walls: number; doors: number; lights: number } {
  if (!vtt) return { walls: 0, doors: 0, lights: 0 }
  const segs = (list: VttData['walls']) => list.reduce((n, w) => n + Math.max(0, w.points.length / 2 - 1), 0)
  return { walls: segs(vtt.walls) + segs(vtt.objectWalls), doors: vtt.portals.length, lights: vtt.lights.length }
}
