import { describe, expect, it } from 'vitest'
import { pointInPolygon, polygonCentroid, translatePolygon } from '../src/renderer/lib/zones'

const square = [0, 0, 10, 0, 10, 10, 0, 10]

describe('zones', () => {
  it('finds the centroid', () => {
    expect(polygonCentroid(square)).toEqual({ x: 5, y: 5 })
    expect(polygonCentroid([0, 0, 5, 0, 10, 0])).toEqual({ x: 5, y: 0 })
  })
  it('tests point containment', () => {
    expect(pointInPolygon({ x: 5, y: 5 }, square)).toBe(true)
    expect(pointInPolygon({ x: 15, y: 5 }, square)).toBe(false)
  })
  it('translates polygons', () => {
    expect(translatePolygon([1, 2, 3, 4], 10, -1)).toEqual([11, 1, 13, 3])
  })
})
