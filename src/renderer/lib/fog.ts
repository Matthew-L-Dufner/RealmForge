/**
 * Fog of war edits. The fog is a list of shapes applied in order over a fully fogged map:
 * `reveal` cuts a hole, `hide` paints fog back. Pure helpers, shared by the DM map and the
 * Player View.
 */
import type { FogShape } from '@shared/domain'
import type { Vec } from './mapMath'

/** `room` (Phase 26): what can be seen from the clicked spot, stopped by walls and closed doors. */
export type FogBrush = 'rect' | 'brush' | 'poly' | 'room'

/** Rectangle [x, y, w, h] from two corners, clamped to the map. */
export function rectFromCorners(a: Vec, b: Vec, width: number, height: number): number[] {
  const x1 = Math.max(0, Math.min(a.x, b.x))
  const y1 = Math.max(0, Math.min(a.y, b.y))
  const x2 = Math.min(width, Math.max(a.x, b.x))
  const y2 = Math.min(height, Math.max(a.y, b.y))
  return [x1, y1, Math.max(0, x2 - x1), Math.max(0, y2 - y1)]
}

/** A shape covering the whole map: revealing it clears the fog, hiding it covers everything. */
export function wholeMap(mode: FogShape['mode'], width: number, height: number): FogShape {
  return { mode, type: 'rect', points: [0, 0, width, height] }
}

function coversMap(s: FogShape, width: number, height: number): boolean {
  if (s.type !== 'rect') return false
  const [x = 0, y = 0, w = 0, h = 0] = s.points
  return x <= 0 && y <= 0 && x + w >= width && y + h >= height
}

/**
 * Appends a shape and drops edits it makes irrelevant: anything before a whole-map shape is
 * invisible, and a whole-map `hide` is the same as starting over.
 */
export function addFogShape(shapes: FogShape[], shape: FogShape, width: number, height: number): FogShape[] {
  if (coversMap(shape, width, height)) return shape.mode === 'hide' ? [] : [shape]
  return [...shapes, shape]
}

/** Removes points closer than `minDist` to the previous one (brush strokes get many). */
export function thinPath(points: Vec[], minDist: number): Vec[] {
  const out: Vec[] = []
  for (const p of points) {
    const last = out[out.length - 1]
    if (!last || Math.hypot(p.x - last.x, p.y - last.y) >= minDist) out.push(p)
  }
  const tail = points[points.length - 1]
  if (tail && out[out.length - 1] !== tail && out.length > 0) out.push(tail)
  return out
}

/** Is the map fully revealed (the fog has no effect)? */
export function isFullyRevealed(shapes: FogShape[], width: number, height: number): boolean {
  const last = shapes[shapes.length - 1]
  return shapes.length === 1 && !!last && last.mode === 'reveal' && coversMap(last, width, height)
}

/**
 * Is point `p` under fog? Used to hide pins from players. Brush strokes are tested against
 * their segments; polygons with even-odd ray casting.
 */
export function isFogged(shapes: FogShape[], p: Vec): boolean {
  let fogged = true
  for (const s of shapes) {
    if (shapeContains(s, p)) fogged = s.mode === 'hide'
  }
  return fogged
}

function shapeContains(s: FogShape, p: Vec): boolean {
  const pts = s.points
  // Phase 26: sight with holes, even-odd over its rings.
  if (s.type === 'area') return (s.rings ?? []).reduce((inside, ring) => (ringContains(ring, p) ? !inside : inside), false)
  if (s.type === 'rect') {
    const [x = 0, y = 0, w = 0, h = 0] = pts
    return p.x >= x && p.x <= x + w && p.y >= y && p.y <= y + h
  }
  if (s.type === 'poly') return ringContains(pts, p)
  const r = s.radius ?? 1
  if (pts.length === 2) return Math.hypot(p.x - pts[0]!, p.y - pts[1]!) <= r
  for (let i = 0; i + 3 < pts.length; i += 2) {
    if (distToSegment(p, pts[i]!, pts[i + 1]!, pts[i + 2]!, pts[i + 3]!) <= r) return true
  }
  return false
}

function ringContains(pts: number[], p: Vec): boolean {
  let inside = false
  for (let i = 0, j = pts.length - 2; i < pts.length - 1; j = i, i += 2) {
    const xi = pts[i]!
    const yi = pts[i + 1]!
    const xj = pts[j]!
    const yj = pts[j + 1]!
    if (yi > p.y !== yj > p.y && p.x < ((xj - xi) * (p.y - yi)) / (yj - yi) + xi) inside = !inside
  }
  return inside
}

function distToSegment(p: Vec, x1: number, y1: number, x2: number, y2: number): number {
  const dx = x2 - x1
  const dy = y2 - y1
  const len2 = dx * dx + dy * dy
  const t = len2 === 0 ? 0 : Math.max(0, Math.min(1, ((p.x - x1) * dx + (p.y - y1) * dy) / len2))
  return Math.hypot(p.x - (x1 + t * dx), p.y - (y1 + t * dy))
}
