import { describe, expect, it } from 'vitest'
import type { MapRecord, VttData } from '../src/shared/domain'
import { cleanStateMap, doorOpen, emptyVtt, hasWalls, lightOn, normalizeVtt, readMapLighting } from '../src/shared/walls'
import {
  darkvisionFt,
  eyeSight,
  inSight,
  isDaytime,
  partySight,
  sightFog,
  sightPolygon,
  sightScene,
  sightSegments,
  sightWorld,
  unionRings
} from '../src/renderer/lib/vision'
import { isFogged } from '../src/renderer/lib/fog'

/** A synthetic 1000×800 hall split by a wall at x = 500 with a door in the middle (y 380–420). */
const hall = (): VttData =>
  normalizeVtt({
    format: 0,
    walls: [{ points: [500, 0, 500, 380] }, { points: [500, 420, 500, 800] }],
    objectWalls: [],
    portals: [{ position: { x: 500, y: 400 }, bounds: [{ x: 500, y: 380 }, { x: 500, y: 420 }], rotation: 0, closed: true, freestanding: false }],
    lights: [{ position: { x: 750, y: 400 }, range: 150, intensity: 1, color: '#ffcc88', shadows: true }]
  })!

const map = (vtt: VttData | null, extra: Partial<MapRecord> = {}): MapRecord =>
  ({
    id: 'm',
    width: 1000,
    height: 800,
    vtt,
    lighting: null,
    wallsBlockSight: true,
    gridSize: 50,
    distancePerCell: 5,
    distanceUnit: 'ft',
    ...extra
  }) as unknown as MapRecord

describe('walls, doors and lights data', () => {
  it('gives doors and lights stable ids from their order, and keeps ids already set', () => {
    const v = hall()
    expect(v.portals[0]!.id).toBe('d1')
    expect(v.lights[0]!.id).toBe('l1')
    // Reading the same row again gives the same ids; a kept id is never given to another.
    expect(normalizeVtt(v)).toEqual(v)
    const two = normalizeVtt({ ...v, portals: [{ ...v.portals[0]!, id: 'd2' }, { ...v.portals[0]!, id: undefined }] })!
    expect(two.portals.map((d) => d.id)).toEqual(['d2', 'd1'])
    const dup = normalizeVtt({ ...v, portals: [v.portals[0]!, v.portals[0]!] })!
    expect(dup.portals.map((d) => d.id)).toEqual(['d1', 'd2'])
  })

  it('drops malformed walls, doors and lights', () => {
    const v = normalizeVtt({
      walls: [{ points: [0, 0] }, { points: [0, 0, 0, 0] }, { points: [1, 2, 'x', 4, 10, 10] }, 'junk'],
      portals: [{ bounds: [{ x: 1, y: 1 }, { x: 1, y: 1 }] }, { bounds: [{ x: 0, y: 0 }] }],
      lights: [{ position: { x: 1, y: 1 }, range: 0 }, { position: { x: 1, y: 1 }, range: 20, color: 'red' }]
    })!
    expect(v.walls).toEqual([{ points: [1, 2, 10, 10] }])
    expect(v.portals).toEqual([])
    expect(v.lights).toEqual([{ id: 'l1', position: { x: 1, y: 1 }, range: 20, intensity: 1, color: '#ffffff', shadows: true }])
    expect(normalizeVtt('nope')).toBeNull()
    expect(hasWalls(emptyVtt())).toBe(false)
    expect(hasWalls(hall())).toBe(true)
  })

  it('reads the light setting in words, and campaign door and light states', () => {
    expect(readMapLighting('Night')).toBe('dark')
    expect(readMapLighting('time of day')).toBe('clock')
    expect(readMapLighting('daylight')).toBeNull()
    expect(readMapLighting('day')).toBeNull()
    expect(readMapLighting(42)).toBeNull()
    const door = hall().portals[0]!
    expect(doorOpen(door, {})).toBe(false)
    expect(doorOpen(door, { d1: true })).toBe(true)
    expect(lightOn(hall().lights[0]!, { l1: false })).toBe(false)
    expect(cleanStateMap({ d1: true, 'bad id!': true, d2: 'yes', d3: false })).toEqual({ d1: true, d3: false })
  })

  it('reads darkvision from a senses line', () => {
    expect(darkvisionFt('Darkvision 60 ft., passive Perception 12')).toBe(60)
    expect(darkvisionFt('darkvision 120 feet')).toBe(120)
    expect(darkvisionFt('passive Perception 10')).toBe(0)
    expect(darkvisionFt('')).toBe(0)
  })

  it('is day on a clock map from 06:00 to 18:00', () => {
    expect(isDaytime('clock', 6 * 60)).toBe(true)
    expect(isDaytime('clock', 18 * 60)).toBe(false)
    expect(isDaytime('clock', 1440 * 3 + 5 * 60)).toBe(false)
    expect(isDaytime('clock', null)).toBe(true)
    expect(isDaytime('dark', 12 * 60)).toBe(false)
    expect(isDaytime(null, 0)).toBe(true)
  })
})

describe('sight', () => {
  const eye = { x: 250, y: 400, darkFt: 0 }

  it('closed doors stop sight, open ones let it through', () => {
    const v = hall()
    expect(sightSegments(v, {})).toHaveLength(3)
    expect(sightSegments(v, { d1: true })).toHaveLength(2)
    const closed = sightScene(map(v), {}, {}, null)
    const shut = partySight([eye], closed)
    expect(inSight(shut, { x: 100, y: 100 })).toBe(true)
    expect(inSight(shut, { x: 750, y: 400 })).toBe(false)
    const open = partySight([eye], sightScene(map(v), { d1: true }, {}, null))
    expect(inSight(open, { x: 750, y: 400 })).toBe(true)
    // Only a cone through the doorway: the far corner stays out of sight.
    expect(inSight(open, { x: 750, y: 50 })).toBe(false)
  })

  it('with walls switched off or none on the map, sight goes to the map’s edge', () => {
    const off = partySight([eye], sightScene(map(hall(), { wallsBlockSight: false }), {}, {}, null))
    expect(inSight(off, { x: 900, y: 50 })).toBe(true)
    const none = partySight([eye], sightScene(map(null), {}, {}, null))
    expect(inSight(none, { x: 990, y: 790 })).toBe(true)
    expect(inSight(none, { x: 1010, y: 400 })).toBe(false)
  })

  it('in the dark an eye sees its own range and the lit areas it has a line to', () => {
    const dark = map(hall(), { lighting: 'dark' })
    const blind = partySight([eye], sightScene(dark, {}, {}, null))
    expect(blind).toEqual([])
    const darkvision = partySight([{ ...eye, darkFt: 60 }], sightScene(dark, {}, {}, null))
    // 60 ft = 12 squares = 600 px at 50 px per 5 ft; the wall still stops it.
    expect(inSight(darkvision, { x: 250 + 150, y: 400 })).toBe(true)
    expect(inSight(darkvision, { x: 250, y: 400 - 250 })).toBe(true)
    expect(inSight(darkvision, { x: 600, y: 400 })).toBe(false)
    // The lamp beyond the door: seen once the door opens, but not lit corners.
    const lit = partySight([eye], sightScene(dark, { d1: true }, {}, null))
    expect(inSight(lit, { x: 700, y: 400 })).toBe(true)
    expect(inSight(lit, { x: 950, y: 400 })).toBe(false)
    const out = partySight([eye], sightScene(dark, { d1: true }, { l1: false }, null))
    expect(inSight(out, { x: 700, y: 400 })).toBe(false)
  })

  it('a clock map is dark at night', () => {
    const m = map(hall(), { lighting: 'clock' })
    expect(sightScene(m, {}, {}, 12 * 60).day).toBe(true)
    expect(sightScene(m, {}, {}, 23 * 60).day).toBe(false)
  })

  it('joins the eyes of the party, and sight turns into a fog edit with holes that isFogged reads', () => {
    const v = hall()
    const scene = sightScene(map(v), {}, {}, null)
    const both = partySight([eye, { x: 750, y: 400, darkFt: 0 }], scene)
    expect(inSight(both, { x: 100, y: 100 })).toBe(true)
    expect(inSight(both, { x: 900, y: 700 })).toBe(true)
    const fog = sightFog(both)!
    expect(fog.type).toBe('area')
    expect(isFogged([fog], { x: 100, y: 100 })).toBe(false)
    // A pillar in an open room: the area behind it stays fogged (a hole in the sight).
    const pillar = normalizeVtt({ walls: [{ points: [600, 350, 650, 350, 650, 450, 600, 450, 600, 350] }] })!
    const room = partySight([eye], sightScene(map(pillar), {}, {}, null))
    const shape = sightFog(room)!
    expect(isFogged([shape], { x: 625, y: 400 })).toBe(true)
    expect(isFogged([shape], { x: 900, y: 400 })).toBe(true)
    expect(isFogged([shape], { x: 900, y: 100 })).toBe(false)
  })

  it('unions what the party saw before with what it sees now', () => {
    const scene = sightScene(map(hall(), { lighting: 'dark' }), {}, {}, null)
    const a = partySight([{ x: 100, y: 100, darkFt: 10 }], scene)
    const b = partySight([{ x: 300, y: 600, darkFt: 10 }], scene)
    const ab = unionRings(a, b)
    expect(inSight(ab, { x: 100, y: 100 })).toBe(true)
    expect(inSight(ab, { x: 300, y: 600 })).toBe(true)
    expect(inSight(ab, { x: 200, y: 350 })).toBe(false)
  })

  it('keeps maps with thousands of walls fast', () => {
    // A synthetic maze of short walls (deterministic).
    let seed = 7
    const rand = () => ((seed = (seed * 16807) % 2147483647) / 2147483647)
    const walls = Array.from({ length: 3000 }, () => {
      const x = rand() * 4000
      const y = rand() * 4000
      return { points: [x, y, x + (rand() - 0.5) * 80, y + (rand() - 0.5) * 80] }
    })
    const v = normalizeVtt({ walls })!
    const t0 = performance.now()
    const world = sightWorld(sightSegments(v, {}), 4000, 4000)
    const ring = sightPolygon({ x: 2000, y: 2000 }, world, null)
    const ms = performance.now() - t0
    expect(ring.length).toBeGreaterThan(6)
    expect(ms).toBeLessThan(1500)
    // The same eye again comes from the cache.
    expect(sightPolygon({ x: 2000, y: 2000 }, world, null)).toBe(ring)
    expect(eyeSight({ x: 2000, y: 2000, darkFt: 0 }, { world, day: true, lit: null, pxPerFt: 10, seen: new Map() })).toHaveLength(1)
  })
})
