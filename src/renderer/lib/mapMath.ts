/** Pure geometry helpers for the map canvas (unit-tested; no React/Konva imports). */

export interface Vec {
  x: number
  y: number
}

export const MIN_ZOOM = 0.05
export const MAX_ZOOM = 8

export function clamp(v: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, v))
}

/** Total length in pixels of a polyline through the given waypoints. */
export function pathLengthPx(points: Vec[]): number {
  let total = 0
  for (let i = 1; i < points.length; i++) {
    total += Math.hypot(points[i]!.x - points[i - 1]!.x, points[i]!.y - points[i - 1]!.y)
  }
  return total
}

/** Converts a pixel length to world distance using the map's grid calibration. */
export function pxToDistance(px: number, gridSize: number, distancePerCell: number): number {
  if (gridSize <= 0) return 0
  return (px / gridSize) * distancePerCell
}

export function formatDistance(value: number, unit: string): string {
  const rounded = value >= 100 ? Math.round(value) : Math.round(value * 10) / 10
  return `${rounded.toLocaleString()} ${unit}`
}

const MILES_PER_UNIT: Record<string, number> = {
  mi: 1,
  mile: 1,
  miles: 1,
  km: 0.621371,
  ft: 1 / 5280,
  feet: 1 / 5280
}

export interface TravelEstimate {
  pace: 'fast' | 'normal' | 'slow'
  mph: number
  hours: number
  days: number
}

/**
 * 5e overland travel time. Fast 4 mph / 30 mi day, normal 3 mph / 24 mi day,
 * slow 2 mph / 18 mi day (8 hours of travel per day). Returns null for short
 * (sub-mile) or unknown units — those are tactical-scale maps.
 */
export function travelTime(distance: number, unit: string): TravelEstimate[] | null {
  const factor = MILES_PER_UNIT[unit.trim().toLowerCase()]
  if (factor === undefined) return null
  const miles = distance * factor
  if (miles < 1) return null
  return (
    [
      ['fast', 4],
      ['normal', 3],
      ['slow', 2]
    ] as const
  ).map(([pace, mph]) => {
    const hours = miles / mph
    return { pace, mph, hours, days: hours / 8 }
  })
}

export function formatDuration(hours: number): string {
  if (hours < 1) return `${Math.max(1, Math.round(hours * 60))} min`
  if (hours < 8) return `${Math.round(hours * 10) / 10} h`
  const days = hours / 8
  return `${Math.round(days * 10) / 10} days`
}

/** Grid size (px/cell) from a calibration line drawn across a known number of cells. */
export function gridSizeFromCalibration(lineLengthPx: number, cells: number): number {
  if (!(cells > 0) || !(lineLengthPx > 0)) throw new Error('Calibration needs a positive length and cell count')
  return lineLengthPx / cells
}

/** New stage scale + position for a zoom that keeps `pointer` (screen px) fixed. */
export function zoomAt(
  scale: number,
  position: Vec,
  pointer: Vec,
  factor: number,
  min = MIN_ZOOM,
  max = MAX_ZOOM
): { scale: number; position: Vec } {
  const next = clamp(scale * factor, min, max)
  const world = { x: (pointer.x - position.x) / scale, y: (pointer.y - position.y) / scale }
  return { scale: next, position: { x: pointer.x - world.x * next, y: pointer.y - world.y * next } }
}

/** Scale/position that fits a content box inside a viewport with padding, centred. */
export function fitToView(
  contentW: number,
  contentH: number,
  viewW: number,
  viewH: number,
  padding = 24
): { scale: number; position: Vec } {
  if (contentW <= 0 || contentH <= 0 || viewW <= 0 || viewH <= 0) return { scale: 1, position: { x: 0, y: 0 } }
  const scale = clamp(Math.min((viewW - padding * 2) / contentW, (viewH - padding * 2) / contentH), MIN_ZOOM, MAX_ZOOM)
  return { scale, position: { x: (viewW - contentW * scale) / 2, y: (viewH - contentH * scale) / 2 } }
}

/** Converts a screen-space point to map (image pixel) space. */
export function screenToWorld(p: Vec, scale: number, position: Vec): Vec {
  return { x: (p.x - position.x) / scale, y: (p.y - position.y) / scale }
}

/** Positions of vertical/horizontal square-grid lines covering [0,width]x[0,height]. */
export function squareGridLines(width: number, height: number, size: number, offsetX = 0, offsetY = 0) {
  const xs: number[] = []
  const ys: number[] = []
  if (size <= 1) return { xs, ys }
  const startX = ((offsetX % size) + size) % size
  const startY = ((offsetY % size) + size) % size
  for (let x = startX; x <= width; x += size) xs.push(x)
  for (let y = startY; y <= height; y += size) ys.push(y)
  return { xs, ys }
}

/**
 * Pointy-top hex grid where `size` is the distance between adjacent hex centres
 * in a row (i.e. the hex's flat-to-flat width). Returns hex centres covering the area.
 */
export function hexCenters(width: number, height: number, size: number, offsetX = 0, offsetY = 0): Vec[] {
  const out: Vec[] = []
  if (size <= 1) return out
  const r = size / Math.sqrt(3)
  const rowH = 1.5 * r
  const ox = ((offsetX % size) + size) % size
  const oy = ((offsetY % (rowH * 2)) + rowH * 2) % (rowH * 2)
  let row = 0
  for (let y = oy - rowH * 2; y <= height + rowH; y += rowH, row++) {
    const shift = row % 2 === 0 ? 0 : size / 2
    for (let x = ox - size + shift; x <= width + size; x += size) out.push({ x, y })
  }
  return out
}

/** Corner points [x0,y0,...,x5,y5] of a pointy-top hex with the given centre and centre-to-centre size. */
export function hexCorners(cx: number, cy: number, size: number): number[] {
  const r = size / Math.sqrt(3)
  const pts: number[] = []
  for (let i = 0; i < 6; i++) {
    const angle = (Math.PI / 180) * (60 * i - 30)
    pts.push(cx + r * Math.cos(angle), cy + r * Math.sin(angle))
  }
  return pts
}
