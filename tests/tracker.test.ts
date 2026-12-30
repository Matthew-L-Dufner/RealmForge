import Database from 'better-sqlite3'
import { drizzle } from 'drizzle-orm/better-sqlite3'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import type { WorldDb } from '../src/main/db/client'
import { bundledMigrations, runMigrations } from '../src/main/db/migrate'
import * as repo from '../src/main/db/repo'
import * as schema from '../src/main/db/schema'
import type { OperationRecord, TrackerRecord } from '../src/shared/domain'
import {
  activeStop,
  DEFAULT_ROUTINE,
  dueSteps,
  feetPerUnit,
  parseClockTime,
  clockTime,
  patrolCycle,
  positionOnPatrol,
  pxPerFoot,
  pointInPolygon,
  stepTracker,
  trackerStatus,
  type TickWorld
} from '../src/shared/tracker'
import { blankCombatant } from '../src/renderer/lib/encounter'

// 50 px per 5 ft cell = 10 px per foot.
const world = (over: Partial<TickWorld> = {}): TickWorld => ({
  map: { width: 10000, height: 10000, gridSize: 50, distancePerCell: 5, distanceUnit: 'ft' },
  party: null,
  zones: {},
  bloodied: false,
  ...over
})
const tracker = (over: Partial<TrackerRecord> = {}) => ({ id: 't1', x: 0, y: 0, mode: 'idle' as const, speed: 10, progress: 0, routine: { ...DEFAULT_ROUTINE }, ...over })

describe('tracker geometry', () => {
  it('converts map scale to pixels per foot', () => {
    expect(pxPerFoot({ gridSize: 50, distancePerCell: 5, distanceUnit: 'ft' })).toBe(10)
    expect(feetPerUnit('mi')).toBe(5280)
    expect(feetPerUnit('m')).toBeCloseTo(3.28, 2)
    expect(pxPerFoot({ gridSize: 100, distancePerCell: 1, distanceUnit: 'mi' })).toBeCloseTo(100 / 5280)
  })

  it('walks a patrol as a loop or back and forth', () => {
    const path = [
      { x: 0, y: 0 },
      { x: 100, y: 0 },
      { x: 100, y: 100 }
    ]
    expect(patrolCycle(path, true)).toBeCloseTo(200 + Math.hypot(100, 100))
    expect(patrolCycle(path, false)).toBe(400)
    expect(positionOnPatrol(path, false, 250)).toEqual({ x: 100, y: 50 })
    expect(positionOnPatrol(path, false, 450)).toEqual({ x: 50, y: 0 })
    expect(positionOnPatrol(path, true, 0)).toEqual({ x: 0, y: 0 })
    expect(positionOnPatrol([], true, 5)).toBeNull()
  })

  it('picks the schedule stop for the time of day, wrapping to yesterday', () => {
    const stops = [
      { id: 'a', minute: 8 * 60, x: 1, y: 1, label: 'Shop' },
      { id: 'b', minute: 20 * 60, x: 2, y: 2, label: 'Tavern' }
    ]
    expect(activeStop(stops, 12 * 60)?.label).toBe('Shop')
    expect(activeStop(stops, 21 * 60)?.label).toBe('Tavern')
    expect(activeStop(stops, 3 * 60)?.label).toBe('Tavern')
    expect(parseClockTime('18:30')).toBe(1110)
    expect(parseClockTime('7')).toBe(420)
    expect(parseClockTime('25:00')).toBeNull()
    expect(clockTime(1110)).toBe('18:30')
  })

  it('tests points in polygons', () => {
    expect(pointInPolygon({ x: 5, y: 5 }, [0, 0, 10, 0, 10, 10, 0, 10])).toBe(true)
    expect(pointInPolygon({ x: 15, y: 5 }, [0, 0, 10, 0, 10, 10, 0, 10])).toBe(false)
  })
})

describe('stepTracker', () => {
  it('does nothing when idle or when time goes back', () => {
    expect(stepTracker(tracker(), 0, 60, world())).toMatchObject({ x: 0, y: 0 })
    expect(stepTracker(tracker({ mode: 'guard', routine: { ...DEFAULT_ROUTINE, anchor: { x: 500, y: 0 } } }), 60, 0, world())).toMatchObject({ x: 0, y: 0 })
  })

  it('patrols at its speed, first walking back onto the route', () => {
    const path = [
      { x: 100, y: 0 },
      { x: 1100, y: 0 }
    ]
    // 10 ft/min × 10 px/ft = 100 px per minute.
    const t = tracker({ mode: 'patrol', routine: { ...DEFAULT_ROUTINE, path, loop: false } })
    expect(stepTracker(t, 0, 1, world())).toMatchObject({ x: 100, y: 0, progress: 0 })
    const on = tracker({ ...t, x: 100 })
    expect(stepTracker(on, 0, 3, world())).toMatchObject({ x: 400, y: 0, progress: 300 })
    // 15 minutes = 1500 px: to the end (1000) and 500 back.
    expect(stepTracker(on, 0, 15, world())).toMatchObject({ x: 600, progress: 1500 })
    // A full cycle wraps the progress.
    expect(stepTracker(on, 0, 21, world())).toMatchObject({ x: 200, progress: 100 })
  })

  it('follows its schedule, guards its post and follows the party', () => {
    const sched = tracker({
      mode: 'schedule',
      routine: { ...DEFAULT_ROUTINE, schedule: [{ id: 's', minute: 0, x: 300, y: 400, label: 'Home' }] }
    })
    expect(stepTracker(sched, 0, 2, world())).toMatchObject({ x: 120, y: 160 })
    expect(stepTracker(sched, 0, 60, world())).toMatchObject({ x: 300, y: 400 })
    const guard = tracker({ mode: 'guard', x: 1000, routine: { ...DEFAULT_ROUTINE, anchor: { x: 0, y: 0 } } })
    expect(stepTracker(guard, 0, 60, world())).toMatchObject({ x: 0, y: 0 })
    const follow = tracker({ mode: 'follow', routine: { ...DEFAULT_ROUTINE, followDistance: 10 } })
    expect(stepTracker(follow, 0, 60, world({ party: { x: 1000, y: 0 } }))).toMatchObject({ x: 900, y: 0 })
    expect(stepTracker(follow, 0, 60, world())).toMatchObject({ x: 0, y: 0 })
  })

  it('wanders inside its zone, the same way for the same hour', () => {
    const zone = [1000, 1000, 2000, 1000, 2000, 2000, 1000, 2000]
    const t = tracker({ mode: 'wander', x: 1500, y: 1500, speed: 1000, routine: { ...DEFAULT_ROUTINE, zoneId: 'z' } })
    const a = stepTracker(t, 0, 90, world({ zones: { z: zone } }))
    const b = stepTracker(t, 30, 90, world({ zones: { z: zone } }))
    expect(a).toEqual(b)
    expect(pointInPolygon(a, zone)).toBe(true)
    const r = tracker({ mode: 'wander', x: 5000, y: 5000, speed: 1000, routine: { ...DEFAULT_ROUTINE, wanderRadius: 20 } })
    const c = stepTracker(r, 0, 60, world())
    expect(Math.hypot(c.x - 5000, c.y - 5000)).toBeLessThanOrEqual(200)
  })

  it('flees from the party while Bloodied, staying on the map', () => {
    const t = tracker({ x: 500, y: 0, mode: 'guard', routine: { ...DEFAULT_ROUTINE, fleeBloodied: true, anchor: { x: 0, y: 0 } } })
    const s = stepTracker(t, 0, 2, world({ party: { x: 0, y: 0 }, bloodied: true }))
    expect(s).toMatchObject({ x: 700, y: 0, fleeing: true })
    expect(stepTracker({ ...t, x: 9990 }, 0, 2, world({ party: { x: 0, y: 0 }, bloodied: true })).x).toBe(10000)
    expect(stepTracker(t, 0, 2, world({ party: { x: 0, y: 0 } }))).toMatchObject({ x: 300, fleeing: false })
  })

  it('describes its routine', () => {
    expect(trackerStatus({ mode: 'patrol', routine: DEFAULT_ROUTINE }, null)).toMatch(/at least 2/)
    expect(trackerStatus({ mode: 'schedule', routine: { ...DEFAULT_ROUTINE, schedule: [{ id: 's', minute: 1080, x: 0, y: 0, label: 'Tavern' }] } }, 1200)).toBe('Tavern (from 18:00)')
  })
})

describe('operations', () => {
  it('fire steps whose deadline the clock passes', () => {
    const op = {
      id: 'o',
      name: 'Ritual',
      status: 'active',
      steps: [
        { id: 'a', title: 'Gather', dueAt: 100, done: false, firedAt: null, notes: '' },
        { id: 'b', title: 'Done already', dueAt: 100, done: true, firedAt: null, notes: '' },
        { id: 'c', title: 'Summon', dueAt: 300, done: false, firedAt: null, notes: '' }
      ]
    } as unknown as OperationRecord
    expect(dueSteps([op], 0, 200).map((f) => f.stepTitle)).toEqual(['Gather'])
    expect(dueSteps([op], 200, 100)).toEqual([])
    expect(dueSteps([{ ...op, status: 'failed' }], 0, 400)).toEqual([])
  })
})

let sqlite: Database.Database
let db: WorldDb
let c1: string
let c2: string

const insertMap = () =>
  repo.insertMap(db, {
    name: 'Town', parentMapId: null, kind: 'image', imagePath: 'maps/m.png', width: 2000, height: 2000, gridType: 'square', gridVisible: true,
    gridSize: 50, gridOffsetX: 0, gridOffsetY: 0, gridColor: '#fff', gridOpacity: 0.2, distancePerCell: 5, distanceUnit: 'ft', vtt: null
  })

beforeEach(() => {
  sqlite = new Database(':memory:')
  sqlite.pragma('foreign_keys = ON')
  runMigrations(sqlite)
  db = drizzle(sqlite, { schema })
  repo.ensureWorldRow(db, 'Faerûn')
  c1 = repo.createCampaign(db, { name: 'Lost Mine' }).id
  c2 = repo.createCampaign(db, { name: 'Strahd' }).id
})
afterEach(() => sqlite.close())

describe('phase 6 migration', () => {
  it('upgrades a Phase 5 database', () => {
    const old = new Database(':memory:')
    old.pragma('foreign_keys = ON')
    const all = bundledMigrations()
    runMigrations(old, all.slice(0, 6))
    expect(runMigrations(old, all)).toEqual(['0006_phase6_tracker', '0007_timeline_saves', '0008_saves_portability', '0009_phase9_spellcasting', '0010_phase10_party_knowledge', '0011_phase12_xp_shares', '0012_phase14_lore_reactions', '0013_phase15_house_rules', '0014_phase16_variant_rules', '0015_phase17_species_overlays', '0016_phase18_gathering', '0017_phase19_world_calendar', '0018_phase20_crafting', '0019_map_layers', '0020_marker_versions', '0021_map_floors', '0022_map_media', '0023_wall_vision'])
    old.close()
  })
})

describe('trackers in the database', () => {
  it('are campaign content with cleaned routines, and cascade with the map', () => {
    const m = insertMap()
    const t = repo.createTracker(db, c1, {
      mapId: m.id,
      x: 10,
      y: 20,
      name: '  Guard captain ',
      mode: 'bogus' as never,
      routine: { path: [{ x: 1, y: 2 }, { x: 'no' } as never], schedule: [{ minute: 99999, x: 1, y: 1, label: 'x' } as never] } as never
    })
    expect(t).toMatchObject({ name: 'Guard captain', mode: 'idle', speed: 264, playerVisible: false })
    expect(t.routine.path).toEqual([{ x: 1, y: 2 }])
    expect(t.routine.schedule[0]).toMatchObject({ minute: 1439 })
    expect(repo.listTrackers(db, c2)).toEqual([])
    expect(repo.updateTracker(db, t.id, { mode: 'patrol', speed: -5 })).toMatchObject({ mode: 'patrol', speed: 0 })
    repo.deleteMap(db, m.id)
    expect(repo.listTrackers(db, c1)).toEqual([])
  })

  it('tick moves trackers, fires deadlines once and flees when Bloodied', () => {
    const m = insertMap()
    const goblin = repo.createCreature(db, { kind: 'monster', name: 'Goblin' })
    repo.updateMapState(db, c1, m.id, { partyX: 0, partyY: 0 })
    const g = repo.createTracker(db, c1, { mapId: m.id, x: 1000, y: 0, mode: 'guard', speed: 10, routine: { ...DEFAULT_ROUTINE, anchor: { x: 1000, y: 1000 } } })
    const f = repo.createTracker(db, c1, { mapId: m.id, x: 500, y: 0, mode: 'follow', speed: 10, creatureId: goblin.id, routine: { ...DEFAULT_ROUTINE, fleeBloodied: true } })
    const other = repo.createTracker(db, c2, { mapId: m.id, x: 0, y: 0, mode: 'guard', routine: { ...DEFAULT_ROUTINE, anchor: { x: 99, y: 99 } } })
    const op = repo.createOperation(db, c1, {
      name: 'Cult ritual',
      steps: [{ id: 's1', title: 'Kidnap the priest', dueAt: 120, done: false, firedAt: null, notes: '' }]
    } as never)

    const r = repo.tickTrackers(db, c1, 0, 2)
    expect(r.trackers.map((t) => [t.id, Math.round(t.x), Math.round(t.y)])).toEqual([
      [g.id, 1000, 200],
      [f.id, 300, 0]
    ])
    expect(r.fired).toEqual([])
    expect(repo.getTracker(db, other.id)).toMatchObject({ x: 0, y: 0 })

    const r2 = repo.tickTrackers(db, c1, 2, 200)
    expect(r2.fired).toEqual([expect.objectContaining({ operationId: op.id, stepTitle: 'Kidnap the priest', dueAt: 120 })])
    expect(r2.operations[0]).toMatchObject({ status: 'active', steps: [expect.objectContaining({ firedAt: 120 })] })
    expect(repo.tickTrackers(db, c1, 0, 300).fired).toEqual([])

    // Combat: the goblin is Bloodied, so its tracker runs from the party.
    const before = repo.getTracker(db, f.id)!
    repo.createEncounter(db, c1, {
      name: 'Ambush',
      status: 'running',
      combatants: [blankCombatant({ name: 'Goblin', kind: 'creature', refId: goblin.id, hpMax: 10, hpCurrent: 4 })]
    })
    const r3 = repo.tickTrackers(db, c1, 300, 301)
    expect(r3.fleeing).toEqual([f.id])
    expect(repo.getTracker(db, f.id)!.x).toBeGreaterThan(before.x)
  })

  it('operations clean their steps and keep owners consistent', () => {
    const o = repo.createOperation(db, c1, { name: ' ', status: 'nope' as never, steps: [{ title: 'A', dueAt: 'x' } as never] })
    expect(o).toMatchObject({ name: 'New operation', status: 'planned' })
    expect(o.steps[0]).toMatchObject({ title: 'A', dueAt: null, done: false, firedAt: null })
    expect(repo.updateOperation(db, o.id, { ownerKind: 'creature', ownerId: null })).toMatchObject({ ownerKind: null, ownerId: null })
    expect(repo.listOperations(db, c2)).toEqual([])
    repo.deleteOperation(db, o.id)
    expect(repo.listOperations(db, c1)).toEqual([])
  })
})
