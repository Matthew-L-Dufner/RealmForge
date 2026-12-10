/** Pure helpers for polygon encounter zones (no DOM/React). */
import type { Vec } from './mapMath'

export const ZONE_COLORS = ['#f59e0b', '#ef4444', '#a78bfa', '#22d3ee', '#3fb27f', '#f472b6'] as const

/** Area-weighted centroid of a flat [x1, y1, x2, y2, …] polygon (falls back to the vertex average). */
export function polygonCentroid(points: number[]): Vec {
  const n = Math.floor(points.length / 2)
  if (n === 0) return { x: 0, y: 0 }
  let a = 0
  let cx = 0
  let cy = 0
  for (let i = 0; i < n; i++) {
    const x0 = points[i * 2]!
    const y0 = points[i * 2 + 1]!
    const x1 = points[((i + 1) % n) * 2]!
    const y1 = points[((i + 1) % n) * 2 + 1]!
    const cross = x0 * y1 - x1 * y0
    a += cross
    cx += (x0 + x1) * cross
    cy += (y0 + y1) * cross
  }
  if (Math.abs(a) < 1e-9) {
    let sx = 0
    let sy = 0
    for (let i = 0; i < n; i++) {
      sx += points[i * 2]!
      sy += points[i * 2 + 1]!
    }
    return { x: sx / n, y: sy / n }
  }
  return { x: cx / (3 * a), y: cy / (3 * a) }
}

/** Ray-casting point-in-polygon test. */
export function pointInPolygon(p: Vec, points: number[]): boolean {
  const n = Math.floor(points.length / 2)
  let inside = false
  for (let i = 0, j = n - 1; i < n; j = i++) {
    const xi = points[i * 2]!
    const yi = points[i * 2 + 1]!
    const xj = points[j * 2]!
    const yj = points[j * 2 + 1]!
    if (yi > p.y !== yj > p.y && p.x < ((xj - xi) * (p.y - yi)) / (yj - yi) + xi) inside = !inside
  }
  return inside
}

/** Moves every vertex by (dx, dy). */
export function translatePolygon(points: number[], dx: number, dy: number): number[] {
  return points.map((v, i) => (i % 2 === 0 ? v + dx : v + dy))
}
