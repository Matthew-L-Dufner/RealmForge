import Database from 'better-sqlite3'
import { drizzle } from 'drizzle-orm/better-sqlite3'
import { describe, expect, it } from 'vitest'
import { bundledMigrations, runMigrations } from '../src/main/db/migrate'
import * as repo from '../src/main/db/repo'
import * as schema from '../src/main/db/schema'
import type { CharacterRecord, EncounterRecord, MapRecord, MapStateRecord, VttData } from '../src/shared/domain'
import { normalizeVtt } from '../src/shared/walls'
import { blankCombatant } from '../src/renderer/lib/encounter'
import { buildPlayerFrame, DEFAULT_PLAYER_SETTINGS, partyVision, type FrameInputs } from '../src/renderer/lib/playerFrame'
import { addDoor, addLight, addWall, eraseAt, eraseTarget, snapWallPoint, wallCounts } from '../src/renderer/lib/wallEdit'
import { characterDarkFt, inSight } from '../src/renderer/lib/vision'
import { isFogged } from '../src/renderer/lib/fog'

/** A synthetic 1000×800 hall split by a wall at x = 500 with a closed door in the middle (y 380–420). */
const hall = (): VttData =>
  normalizeVtt({
    walls: [{ points: [500, 0, 500, 380] }, { points: [500, 420, 500, 800] }],
    portals: [{ position: { x: 500, y: 400 }, bounds: [{ x: 500, y: 380 }, { x: 500, y: 420 }], rotation: 0, closed: true, freestanding: false }],
    lights: [{ position: { x: 750, y: 400 }, range: 150, intensity: 1, color: '#ffcc88', shadows: true }]
  })!

const map = (vtt: VttData | null, extra: Partial<MapRecord> = {}): MapRecord =>
  ({
    id: 'm1',
    name: 'Old Mill',
    imagePath: 'maps/mill.png',
    width: 1000,
    height: 800,
    gridType: 'square',
    gridVisible: true,
    gridSize: 50,
    gridOffsetX: 0,
    gridOffsetY: 0,
    gridColor: '#fff',
    gridOpacity: 0.3,
    distancePerCell: 5,
    distanceUnit: 'ft',
    vtt,
    lighting: null,
    wallsBlockSight: true,
    ...extra
  }) as unknown as MapRecord

const state = (over: Partial<MapStateRecord> = {}): MapStateRecord => ({
  mapId: 'm1',
  campaignId: 'c1',
  fogEnabled: true,
  // The DM revealed the whole hall by hand; the party stands in the west room.
  fog: [{ mode: 'reveal', type: 'rect', points: [0, 0, 1000, 800] }],
  partyX: 250,
  partyY: 400,
  doors: {},
  lights: {},
  updatedAt: 0,
  ...over
})

const ogre = { ...blankCombatant({ name: 'Ogre', kind: 'creature' }), id: 'o', token: { mapId: 'm1', x: 800, y: 400 } }
const fight = { id: 'e', name: 'Mill fight', status: 'running', round: 1, turnId: 'o', combatants: [ogre] } as unknown as EncounterRecord

function inputs(m: MapRecord, st: MapStateRecord, over: Partial<FrameInputs> = {}): FrameInputs {
  return {
    settings: { ...DEFAULT_PLAYER_SETTINGS, visionFt: 60, visionMode: 'sight' },
    activeMapId: 'm1',
    maps: [m],
    pins: [],
    mapStates: { m1: st },
    dmViews: {},
    handouts: [],
    encounters: [fight],
    party: [],
    campaign: null,
    ...over
  }
}

describe('wall editing', () => {
  it('adds walls, doors and lights with ids, and erases one segment of a wall', () => {
    let v = addWall(null, [
      { x: 0, y: 0 },
      { x: 100, y: 0 },
      { x: 100, y: 100 }
    ])
    v = addDoor(v, { x: 200, y: 0 }, { x: 200, y: 40 })
    v = addLight(v, map(null), { x: 50, y: 50 }, 30)
    expect(wallCounts(v)).toEqual({ walls: 2, doors: 1, lights: 1 })
    expect(v.portals[0]).toMatchObject({ closed: true, bounds: [{ x: 200, y: 0 }, { x: 200, y: 40 }] })
    expect(v.portals[0]!.id).toMatch(/^d[a-z0-9]+$/)
    // 30 ft on a 5-ft, 50-px grid is 300 px.
    expect(v.lights[0]!.range).toBe(300)
    // A door with no length or a wall of one point adds nothing.
    expect(addDoor(v, { x: 1, y: 1 }, { x: 1, y: 1 })).toBe(v)
    expect(addWall(v, [{ x: 1, y: 1 }])).toBe(v)

    // Erasing the first segment leaves the second as its own wall.
    expect(eraseTarget(v, { x: 50, y: 2 }, 5)).toEqual({ kind: 'wall', index: 0, segment: 0 })
    const cut = eraseAt(v, { x: 50, y: 2 }, 5)!
    expect(cut.walls).toEqual([{ points: [100, 0, 100, 100] }])
    // Lights and doors are found first, and nothing far away is erased.
    expect(eraseAt(v, { x: 52, y: 52 }, 5)!.lights).toEqual([])
    expect(eraseAt(v, { x: 201, y: 20 }, 5)!.portals).toEqual([])
    expect(eraseAt(v, { x: 600, y: 600 }, 5)).toBeNull()
  })

  it('snaps wall points to wall ends, then grid corners, unless Alt is held', () => {
    const v = addWall(null, [
      { x: 103, y: 7 },
      { x: 300, y: 7 }
    ])
    const grid = { gridType: 'square' as const, gridSize: 50, gridOffsetX: 0, gridOffsetY: 0 }
    expect(snapWallPoint({ x: 106, y: 9 }, v, grid, 10)).toEqual({ x: 103, y: 7 })
    expect(snapWallPoint({ x: 148, y: 203 }, v, grid, 10)).toEqual({ x: 150, y: 200 })
    expect(snapWallPoint({ x: 175, y: 175 }, v, grid, 10)).toEqual({ x: 175, y: 175 })
    expect(snapWallPoint({ x: 106, y: 9 }, v, grid, 10, true)).toEqual({ x: 106, y: 9 })
  })
})

describe('party vision through walls on the Player View', () => {
  it('hides a creature behind a closed door even where the DM revealed the fog, and shows it once the door opens', () => {
    const m = map(hall())
    const shut = buildPlayerFrame(inputs(m, state()))
    if (shut.scene.kind !== 'map') throw new Error('map scene expected')
    expect(shut.scene.combat).toEqual([])
    const open = buildPlayerFrame(inputs(m, state({ doors: { d1: true } })))
    if (open.scene.kind !== 'map') throw new Error('map scene expected')
    expect(open.scene.combat.map((t) => t.label)).toEqual(['Ogre'])
    // With *Hide creatures out of sight* off, the DM's fog alone decides.
    const shown = buildPlayerFrame(inputs(m, state(), { settings: { ...DEFAULT_PLAYER_SETTINGS, visionFt: 60, visionMode: 'sight', hideUnseen: false } }))
    if (shown.scene.kind !== 'map') throw new Error('map scene expected')
    expect(shown.scene.combat.map((t) => t.label)).toEqual(['Ogre'])
  })

  it('cuts sight into the fog, sends the dimming area only when asked, and never sends walls, doors, lights or ranges', () => {
    const m = map(hall())
    const st = state({ fog: [] })
    const pc = { id: 'pc1', name: 'Brindle', senses: 'Darkvision 60 ft.', species: 'Dwarf' } as unknown as CharacterRecord
    const f = buildPlayerFrame(inputs(m, st, { party: [pc] }))
    if (f.scene.kind !== 'map') throw new Error('map scene expected')
    const shapes = f.scene.fog.shapes
    expect(shapes.at(-1)?.type).toBe('area')
    // The west room is seen; the east room beyond the closed door stays fogged.
    expect(isFogged(shapes, { x: 250, y: 200 })).toBe(false)
    expect(isFogged(shapes, { x: 750, y: 400 })).toBe(true)
    expect(f.scene.sight ?? null).toBeNull()
    const dimmed = buildPlayerFrame(inputs(m, st, { party: [pc], settings: { ...DEFAULT_PLAYER_SETTINGS, visionFt: 60, visionMode: 'sight', dimUnseen: true } }))
    if (dimmed.scene.kind !== 'map') throw new Error('map scene expected')
    expect(dimmed.scene.sight?.length).toBeGreaterThan(0)
    expect(inSight(dimmed.scene.sight!, { x: 250, y: 200 })).toBe(true)
    expect(inSight(dimmed.scene.sight!, { x: 750, y: 400 })).toBe(false)
    const json = JSON.stringify(dimmed)
    for (const key of ['walls', 'objectWalls', 'portals', 'lights', 'lighting', 'wallsBlockSight', 'darkFt', 'sightFt', 'doors', 'senses', 'Darkvision']) {
      expect(json).not.toContain(key)
    }
  })

  it('in the dark sees only as far as darkvision or the party’s light, and into lit places in line of sight', () => {
    const m = map(hall(), { lighting: 'dark' })
    const st = state({ fog: [], doors: { d1: true } })
    const blind = partyVision(inputs(m, st), m)!
    // No darkvision and no light: nothing around the party, but the lit east room through the open door.
    expect(blind.sees({ x: 260, y: 400 })).toBe(false)
    expect(blind.sees({ x: 760, y: 400 })).toBe(true)
    const torch = partyVision(inputs(m, st, { settings: { ...DEFAULT_PLAYER_SETTINGS, visionFt: 60, visionMode: 'sight', partyLightFt: 40 } }), m)!
    // 40 ft = 400 px on this grid.
    expect(torch.sees({ x: 260, y: 400 })).toBe(true)
    expect(torch.sees({ x: 20, y: 790 })).toBe(false)
    // The light put out: the east room is dark again.
    const out = partyVision(inputs(m, { ...st, lights: { l1: false } }), m)!
    expect(out.sees({ x: 760, y: 400 })).toBe(false)
  })

  it('a PC token sees as far as its own range, and distance mode ignores walls', () => {
    const m = map(hall(), { lighting: 'dark' })
    const st = state({ fog: [], partyX: null, partyY: null })
    const pcTok = { ...blankCombatant({ name: 'Brindle', kind: 'pc' }), id: 'p', refId: 'pc1', token: { mapId: 'm1', x: 250, y: 400, sightFt: 10 } }
    const enc = { ...fight, combatants: [pcTok, ogre] } as unknown as EncounterRecord
    const v = partyVision(inputs(m, st, { encounters: [enc] }), m)!
    expect(v.sees({ x: 280, y: 400 })).toBe(true)
    expect(v.sees({ x: 400, y: 400 })).toBe(false)
    const radius = partyVision(inputs(m, st, { encounters: [enc], settings: { ...DEFAULT_PLAYER_SETTINGS, visionFt: 60, visionMode: 'radius' } }), m)!
    expect(radius.sight).toBeNull()
    // 60 ft = 600 px, through the wall.
    expect(radius.sees({ x: 800, y: 400 })).toBe(true)
  })

  it('reads darkvision from the sheet, else from the homebrew species page', () => {
    const page = { type: 'species', title: 'Thornbound', data: { fields: { darkvision: '30 ft' } } }
    expect(characterDarkFt({ senses: 'darkvision 120 ft', species: 'Thornbound' } as CharacterRecord, [page] as never)).toBe(120)
    expect(characterDarkFt({ senses: '', species: 'Thornbound' } as CharacterRecord, [page] as never)).toBe(30)
    expect(characterDarkFt({ senses: '', species: 'Human' } as CharacterRecord, [page] as never)).toBe(0)
  })
})

describe('walls in the database', () => {
  it('upgrades a database from migration 0022: daylight, walls block sight, every door as drawn', () => {
    const old = new Database(':memory:')
    old.pragma('foreign_keys = ON')
    const all = bundledMigrations()
    runMigrations(old, all.slice(0, 23))
    old.exec(`
      INSERT INTO worlds (id, name) VALUES ('w', 'W');
      INSERT INTO campaigns (id, world_id, name) VALUES ('c', 'w', 'Old');
      INSERT INTO maps (id, world_id, name, kind, image_path, width, height) VALUES ('m', 'w', 'Mill', 'image', 'maps/a.png', 10, 10);
      INSERT INTO map_states (campaign_id, map_id, fog_enabled, fog) VALUES ('c', 'm', 1, '[]');
    `)
    expect(runMigrations(old, all)).toEqual(['0023_wall_vision'])
    const db = drizzle(old, { schema })
    expect(repo.getMap(db, 'm')).toMatchObject({ lighting: null, wallsBlockSight: true })
    expect(repo.getMapState(db, 'c', 'm')).toMatchObject({ doors: {}, lights: {} })
    old.close()
  })

  it('saves walls cleaned with ids, the light setting and a campaign’s doors and lights', () => {
    const sqlite = new Database(':memory:')
    sqlite.pragma('foreign_keys = ON')
    runMigrations(sqlite, bundledMigrations())
    sqlite.exec(`
      INSERT INTO worlds (id, name) VALUES ('w', 'W');
      INSERT INTO campaigns (id, world_id, name) VALUES ('c', 'w', 'Now');
      INSERT INTO maps (id, world_id, name, kind, image_path, width, height) VALUES ('m', 'w', 'Mill', 'image', 'maps/a.png', 1000, 800);
    `)
    const db = drizzle(sqlite, { schema })
    const saved = repo.setMapVtt(db, 'm', { ...hall(), walls: [...hall().walls, { points: [1, 1] }], portals: hall().portals.map((d) => ({ ...d, id: undefined })) })
    expect(saved.vtt?.walls).toHaveLength(2)
    expect(saved.vtt?.portals[0]?.id).toBe('d1')
    expect(repo.updateMap(db, 'm', { lighting: 'clock', wallsBlockSight: false })).toMatchObject({ lighting: 'clock', wallsBlockSight: false })
    expect(repo.setMapVtt(db, 'm', null).vtt).toBeNull()
    const st = repo.updateMapState(db, 'c', 'm', { doors: { d1: true, 'no good!': true } as never, lights: { l1: false } })
    expect(st).toMatchObject({ doors: { d1: true }, lights: { l1: false } })
    // An area shape over the limits is dropped whole, never cut down to some of its rings.
    const big = { mode: 'reveal' as const, type: 'area' as const, points: [], rings: Array.from({ length: 600 }, () => [0, 0, 10, 0, 10, 10]) }
    const ok = { mode: 'reveal' as const, type: 'area' as const, points: [], rings: [[0, 0, 10, 0, 10, 10]] }
    expect(repo.updateMapState(db, 'c', 'm', { fog: [big, ok] }).fog).toEqual([ok])
    sqlite.close()
  })
})
