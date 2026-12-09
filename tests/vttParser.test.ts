import { describe, expect, it } from 'vitest'
import { parseVtt, VttParseError } from '../src/main/services/vttParser'
import { fakePng } from './helpers'

function sampleVtt(overrides: Record<string, unknown> = {}) {
  return {
    format: 0.3,
    resolution: { map_origin: { x: 0, y: 0 }, map_size: { x: 10, y: 8 }, pixels_per_grid: 100 },
    line_of_sight: [
      [
        { x: 0, y: 0 },
        { x: 10, y: 0 },
        { x: 10, y: 8 }
      ],
      [{ x: 1, y: 1 }] // degenerate, ignored
    ],
    objects_line_of_sight: [
      [
        { x: 2, y: 2 },
        { x: 3, y: 2 }
      ]
    ],
    portals: [
      {
        position: { x: 5, y: 0 },
        bounds: [
          { x: 4.5, y: 0 },
          { x: 5.5, y: 0 }
        ],
        rotation: 1.5708,
        closed: true,
        freestanding: false
      }
    ],
    lights: [{ position: { x: 3, y: 4 }, range: 6, intensity: 0.8, color: 'ffeccd8b', shadows: true }],
    environment: { baked_lighting: true, ambient_light: 'ffffffff' },
    image: fakePng(1000, 800).toString('base64'),
    ...overrides
  }
}

describe('parseVtt', () => {
  it('extracts the embedded image and grid resolution', () => {
    const res = parseVtt(JSON.stringify(sampleVtt()))
    expect(res.imageFormat).toBe('png')
    expect(res.width).toBe(1000)
    expect(res.height).toBe(800)
    expect(res.gridSize).toBe(100)
    expect(res.image.subarray(1, 4).toString('ascii')).toBe('PNG')
    expect(res.data.format).toBe(0.3)
  })

  it('converts walls, portals and lights to pixel coordinates', () => {
    const { data } = parseVtt(Buffer.from(JSON.stringify(sampleVtt())))
    expect(data.walls).toEqual([{ points: [0, 0, 1000, 0, 1000, 800] }])
    expect(data.objectWalls).toEqual([{ points: [200, 200, 300, 200] }])
    expect(data.portals).toHaveLength(1)
    expect(data.portals[0]).toMatchObject({
      position: { x: 500, y: 0 },
      bounds: [
        { x: 450, y: 0 },
        { x: 550, y: 0 }
      ],
      closed: true,
      freestanding: false
    })
    expect(data.lights[0]).toEqual({
      position: { x: 300, y: 400 },
      range: 600,
      intensity: 0.8,
      color: '#eccd8b',
      shadows: true
    })
  })

  it('applies map_origin offsets', () => {
    const vtt = sampleVtt({
      resolution: { map_origin: { x: -2, y: 1 }, map_size: { x: 10, y: 8 }, pixels_per_grid: 100 }
    })
    const { data } = parseVtt(JSON.stringify(vtt))
    expect(data.walls[0]!.points.slice(0, 2)).toEqual([200, -100])
  })

  it('rescales geometry when the embedded image was downscaled', () => {
    const vtt = sampleVtt({ image: fakePng(500, 400).toString('base64') })
    const res = parseVtt(JSON.stringify(vtt))
    expect(res.gridSize).toBe(50)
    expect(res.data.walls[0]!.points).toEqual([0, 0, 500, 0, 500, 400])
  })

  it('accepts data-URL images and missing optional blocks', () => {
    const vtt = sampleVtt({
      image: `data:image/png;base64,${fakePng(100, 100).toString('base64')}`,
      line_of_sight: undefined,
      portals: undefined,
      lights: undefined,
      resolution: { pixels_per_grid: 50 }
    })
    const res = parseVtt(JSON.stringify(vtt))
    expect(res.width).toBe(100)
    expect(res.data.walls).toEqual([])
    expect(res.data.portals).toEqual([])
    expect(res.data.lights).toEqual([])
  })

  it('rejects malformed files', () => {
    expect(() => parseVtt('not json')).toThrow(VttParseError)
    expect(() => parseVtt('[]')).toThrow(/Root/)
    expect(() => parseVtt(JSON.stringify({ image: 'x' }))).toThrow(/resolution/)
    expect(() => parseVtt(JSON.stringify(sampleVtt({ image: '' })))).toThrow(/image/)
    expect(() => parseVtt(JSON.stringify(sampleVtt({ image: Buffer.from('nope').toString('base64') })))).toThrow(
      /PNG, JPEG/
    )
    expect(() =>
      parseVtt(JSON.stringify(sampleVtt({ resolution: { pixels_per_grid: 0, map_size: { x: 1, y: 1 } } })))
    ).toThrow(/pixels_per_grid/)
  })
})
