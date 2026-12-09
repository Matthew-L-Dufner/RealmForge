import { describe, expect, it } from 'vitest'
import {
  fitToView,
  formatDistance,
  formatDuration,
  gridSizeFromCalibration,
  hexCenters,
  hexCorners,
  pathLengthPx,
  pxToDistance,
  screenToWorld,
  squareGridLines,
  travelTime,
  zoomAt
} from '../src/renderer/lib/mapMath'

describe('ruler math', () => {
  it('measures multi-waypoint paths', () => {
    expect(pathLengthPx([{ x: 0, y: 0 }, { x: 30, y: 40 }, { x: 30, y: 100 }])).toBe(110)
    expect(pathLengthPx([{ x: 5, y: 5 }])).toBe(0)
  })

  it('converts pixels to distance with the grid scale', () => {
    expect(pxToDistance(140, 70, 5)).toBe(10)
    expect(pxToDistance(100, 0, 5)).toBe(0)
    expect(formatDistance(12.345, 'ft')).toBe('12.3 ft')
    expect(formatDistance(1234.5, 'mi')).toBe('1,235 mi')
  })

  it('estimates 5e overland travel time', () => {
    const t = travelTime(24, 'mi')!
    expect(t.find((p) => p.pace === 'normal')!.days).toBe(1)
    expect(t.find((p) => p.pace === 'fast')!.hours).toBe(6)
    expect(travelTime(30, 'ft')).toBeNull()
    expect(travelTime(10, 'parsecs')).toBeNull()
    expect(formatDuration(0.5)).toBe('30 min')
    expect(formatDuration(16)).toBe('2 days')
  })

  it('calibrates grid size', () => {
    expect(gridSizeFromCalibration(350, 5)).toBe(70)
    expect(() => gridSizeFromCalibration(350, 0)).toThrow()
  })
})

describe('view math', () => {
  it('zooms around the pointer', () => {
    const { scale, position } = zoomAt(1, { x: 0, y: 0 }, { x: 100, y: 100 }, 2)
    expect(scale).toBe(2)
    // world point under the pointer stays fixed
    expect(screenToWorld({ x: 100, y: 100 }, scale, position)).toEqual({ x: 100, y: 100 })
  })

  it('clamps zoom', () => {
    expect(zoomAt(1, { x: 0, y: 0 }, { x: 0, y: 0 }, 1000).scale).toBe(8)
  })

  it('fits content in view', () => {
    const { scale, position } = fitToView(1000, 500, 548, 548, 24)
    expect(scale).toBe(0.5)
    expect(position).toEqual({ x: 24, y: 149 })
  })
})

describe('grid geometry', () => {
  it('generates square grid lines with offset', () => {
    const { xs, ys } = squareGridLines(200, 100, 50, 10, -20)
    expect(xs).toEqual([10, 60, 110, 160])
    expect(ys).toEqual([30, 80])
  })

  it('generates hex centres and corners', () => {
    const centres = hexCenters(300, 300, 60)
    expect(centres.length).toBeGreaterThan(20)
    const corners = hexCorners(0, 0, 60)
    expect(corners).toHaveLength(12)
    // flat-to-flat width equals the centre spacing
    expect(corners[0]! - corners[6]!).toBeCloseTo(60)
  })
})
