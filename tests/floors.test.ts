import Database from 'better-sqlite3'
import { drizzle } from 'drizzle-orm/better-sqlite3'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import type { WorldDb } from '../src/main/db/client'
import { bundledMigrations, runMigrations } from '../src/main/db/migrate'
import * as repo from '../src/main/db/repo'
import * as schema from '../src/main/db/schema'
import { applyBundle } from '../src/main/services/bundleImporter'
import { normalizeBundle } from '../src/shared/importBundle'
import { makeTempDir, removeDir } from './helpers'
import type { EncounterRecord, MapRecord, MapStateRecord } from '../src/shared/domain'
import {
  buildingFloors,
  defaultAlign,
  defaultFloorName,
  floorLabel,
  floorShort,
  footprintForFloor,
  freeFloor,
  nextFloor,
  nextMainFloor,
  normalizeAlign,
  normalizeFloor,
  pointOnFloor,
  rebaseAligns,
  toMain,
  viewOnFloor,
  type FloorFields
} from '../src/shared/floors'

const f = (id: string, floor: number | null, floorOf: string | null, extra: Partial<FloorFields> = {}): FloorFields => ({
  id,
  floor,
  floorOf,
  floorName: '',
  floorAlign: null,
  width: 1000,
  height: 800,
  ...extra
})

describe('floors engine', () => {
  const mill = [
    f('ground', 0, null),
    f('loft', 1, 'ground', { floorName: 'Loft', floorAlign: { x: 100, y: 50, scale: 0.5 }, width: 1200, height: 900 }),
    f('cellar', -1, 'ground', { floorName: 'Cellar' }),
    f('plain', null, null)
  ]

  it('lists a building lowest first and names its floors', () => {
    expect(buildingFloors(mill, 'loft').map((m) => m.id)).toEqual(['cellar', 'ground', 'loft'])
    expect(buildingFloors(mill, 'plain')).toEqual([])
    expect(buildingFloors(mill, null)).toEqual([])
    expect(nextFloor(mill, 'ground', 1)?.id).toBe('loft')
    expect(nextFloor(mill, 'ground', -1)?.id).toBe('cellar')
    expect(nextFloor(mill, 'loft', 1)).toBeNull()
    expect([0, 1, 3, -1, -2].map(defaultFloorName)).toEqual(['Ground floor', 'Floor 1', 'Floor 3', 'Basement', 'Basement 2'])
    expect([0, 2, -1].map(floorShort)).toEqual(['G', '2', 'B1'])
    expect(floorLabel(mill[1]!)).toBe('Loft')
    expect(floorLabel(mill[0]!)).toBe('Ground floor')
  })

  it('tolerates maps without the floor fields (older data)', () => {
    const old = { id: 'x', width: 10, height: 10 } as unknown as FloorFields
    expect(buildingFloors([old], 'x')).toEqual([])
  })

  it('cleans numbers and alignments', () => {
    expect(normalizeFloor('2')).toBe(2)
    expect(normalizeFloor(-1.4)).toBe(-1)
    expect(normalizeFloor(999)).toBe(50)
    expect(normalizeFloor('up')).toBeNull()
    expect(normalizeAlign({ x: 0, y: 0, scale: 1 })).toBeNull()
    expect(normalizeAlign({ x: '10', y: 5, scale: 0 })).toEqual({ x: 10, y: 5, scale: 0.01 })
    expect(normalizeAlign('nope')).toBeNull()
  })

  it('maps a spot and a view between floors through their alignments', () => {
    const [ground, loft, cellar] = mill
    // Loft pixel (200, 100) sits at main pixel (100 + 0.5·200, 50 + 0.5·100) = (200, 100).
    expect(toMain(loft!.floorAlign, { x: 200, y: 100 })).toEqual({ x: 200, y: 100 })
    expect(pointOnFloor(ground!, loft!, { x: 200, y: 100 })).toEqual({ x: 200, y: 100 })
    expect(pointOnFloor(ground!, loft!, { x: 600, y: 300 })).toEqual({ x: 1000, y: 500 })
    expect(pointOnFloor(loft!, cellar!, { x: 1000, y: 500 })).toEqual({ x: 600, y: 300 })
    // Kept inside the target image unless asked not to.
    expect(pointOnFloor(loft!, cellar!, { x: 4000, y: 4000 })).toEqual({ x: 1000, y: 800 })
    expect(pointOnFloor(loft!, cellar!, { x: 4000, y: 4000 }, false)).toEqual({ x: 2100, y: 2050 })
    // The same screen spot shows the same place.
    const view = { scale: 2, position: { x: 30, y: -40 } }
    const v = viewOnFloor(ground!, loft!, view)
    const screen = (p: { x: number; y: number }, vw: typeof view) => ({ x: p.x * vw.scale + vw.position.x, y: p.y * vw.scale + vw.position.y })
    const onLoft = pointOnFloor(ground!, loft!, { x: 600, y: 300 })
    expect(screen(onLoft, v)).toEqual(screen({ x: 600, y: 300 }, view))
  })

  it('finds free numbers, the next main floor and re-aligns without moving anything', () => {
    expect(freeFloor([0, 1, 2], 1, 1)).toBe(3)
    expect(freeFloor([0, -1], -1, -1)).toBe(-2)
    expect(freeFloor([], 4, 1)).toBe(4)
    expect(nextMainFloor(mill.slice(0, 3), 'ground')?.id).toBe('loft')
    expect(nextMainFloor([f('a', -1, null), f('b', -2, 'a'), f('c', 2, 'a')], 'a')?.id).toBe('c')
    expect(nextMainFloor([f('a', 0, null), f('b', -1, 'a'), f('c', 2, 'a')], 'a')?.id).toBe('b')
    const aligns = rebaseAligns(mill.slice(0, 3), 'loft')
    expect(aligns.get('loft')).toBeNull()
    const rebased = mill.slice(0, 3).map((m) => ({ ...m, floorAlign: aligns.get(m.id) ?? null }))
    // A spot on the cellar lands on the same loft pixel before and after.
    const p = { x: 420, y: 260 }
    expect(pointOnFloor(rebased[2]!, rebased[1]!, p)).toEqual(pointOnFloor(mill[2]!, mill[1]!, p))
    expect(defaultAlign({ width: 1000, height: 800 }, { width: 1000, height: 800 })).toBeNull()
    expect(defaultAlign({ width: 1000, height: 800 }, { width: 500, height: 200 })).toEqual({ x: 0, y: 200, scale: 2 })
    expect(footprintForFloor({ x: 10, y: 20, width: 100, height: 80 }, { width: 1000, height: 800 }, mill[1]!)).toEqual({ x: 20, y: 25, width: 60, height: 45 })
  })
})

describe('floors in the world database', () => {
  let sqlite: Database.Database
  let db: WorldDb
  const insert = (name: string, parentMapId: string | null = null, extra: Partial<MapRecord> = {}) =>
    repo.insertMap(db, {
      name, parentMapId, kind: 'image', imagePath: `maps/${name}.png`, width: 1000, height: 800, gridType: 'square', gridVisible: false,
      gridSize: 70, gridOffsetX: 0, gridOffsetY: 0, gridColor: '#fff', gridOpacity: 0.25, distancePerCell: 5, distanceUnit: 'ft', vtt: null, ...extra
    })
  const get = (id: string) => repo.getMap(db, id)!

  beforeEach(() => {
    sqlite = new Database(':memory:')
    sqlite.pragma('foreign_keys = ON')
    runMigrations(sqlite)
    db = drizzle(sqlite, { schema })
    repo.ensureWorldRow(db, 'Valdorn')
  })
  afterEach(() => sqlite.close())

  it('upgrades a database from migration 0020: maps are plain maps', () => {
    const old = new Database(':memory:')
    old.pragma('foreign_keys = ON')
    const all = bundledMigrations()
    runMigrations(old, all.slice(0, 21))
    old.exec(`
      INSERT INTO worlds (id, name) VALUES ('w', 'W');
      INSERT INTO maps (id, world_id, name, kind, image_path, width, height) VALUES ('m', 'w', 'Mill', 'image', 'maps/a.png', 10, 10);
    `)
    expect(runMigrations(old, all)).toEqual(['0021_map_floors', '0022_map_media', '0023_wall_vision'])
    const odb = drizzle(old, { schema })
    expect(repo.getMap(odb, 'm')).toMatchObject({ floor: null, floorOf: null, floorName: '', floorAlign: null })
    old.close()
  })

  it('builds a building: floors take the main floor’s parent, layer and zoom step', () => {
    const town = insert('Hilltop', null, { layer: 'place' })
    const mill = insert('Old Mill', town.id)
    repo.updateMap(db, mill.id, { footprint: { x: 10, y: 20, width: 100, height: 80 } })
    const loft = insert('Loft', null, { width: 500, height: 200 })
    const changed = repo.changeFloor(db, loft.id, { op: 'join', mainId: mill.id, floor: 1 })
    expect(changed.map((m) => m.id).sort()).toEqual([loft.id, mill.id].sort())
    expect(get(mill.id)).toMatchObject({ floor: 0, floorOf: null, layer: 'site' })
    expect(get(loft.id)).toMatchObject({ floor: 1, floorOf: mill.id, parentMapId: town.id, layer: 'site', footprint: null, floorAlign: { x: 0, y: 200, scale: 2 } })

    // A taken number goes on in the same direction; joining through a floor finds the main one.
    const attic = insert('Attic')
    repo.changeFloor(db, attic.id, { op: 'join', mainId: loft.id, floor: 1 })
    expect(get(attic.id)).toMatchObject({ floor: 2, floorOf: mill.id, floorAlign: null })
    const cellar = insert('Cellar')
    repo.changeFloor(db, cellar.id, { op: 'join', mainId: mill.id, floor: -1 })
    expect(get(cellar.id).floor).toBe(-1)

    // Renumbering onto a taken number swaps; names are kept tidy.
    repo.changeFloor(db, attic.id, { op: 'edit', floor: 1 })
    expect([get(attic.id).floor, get(loft.id).floor]).toEqual([1, 2])
    repo.updateMap(db, cellar.id, { floorName: '  Wine cellar ' })
    expect(get(cellar.id).floorName).toBe('Wine cellar')
    repo.changeFloor(db, cellar.id, { op: 'edit', floorAlign: { x: 5, y: 5, scale: 1 } })
    expect(get(cellar.id).floorAlign).toEqual({ x: 5, y: 5, scale: 1 })
    // The main floor never has an alignment of its own.
    repo.changeFloor(db, mill.id, { op: 'edit', floorAlign: { x: 5, y: 5, scale: 1 } })
    expect(get(mill.id).floorAlign).toBeNull()

    // The building follows its main floor's layer and parent.
    repo.updateMap(db, mill.id, { layer: 'place' })
    expect(get(loft.id).layer).toBe('place')
    const other = insert('Saltreach')
    repo.updateMap(db, mill.id, { parentMapId: other.id })
    expect([get(loft.id).parentMapId, get(cellar.id).parentMapId]).toEqual([other.id, other.id])
    // A floor moved under another map leaves the building.
    repo.updateMap(db, cellar.id, { parentMapId: town.id })
    expect(get(cellar.id)).toMatchObject({ floor: null, floorOf: null, floorName: '', parentMapId: town.id })
  })

  it('making another floor main moves the box and keeps every floor where it was', () => {
    const town = insert('Hilltop')
    const mill = insert('Old Mill', town.id)
    repo.updateMap(db, mill.id, { footprint: { x: 10, y: 20, width: 100, height: 80 } })
    const loft = insert('Loft', null, { width: 500, height: 200 })
    const cellar = insert('Cellar')
    repo.changeFloor(db, loft.id, { op: 'join', mainId: mill.id, floor: 1 })
    repo.changeFloor(db, cellar.id, { op: 'join', mainId: mill.id, floor: -1 })
    repo.changeFloor(db, cellar.id, { op: 'edit', floorAlign: { x: 100, y: 0, scale: 1 } })
    const before = repo.listMaps(db)
    const spot = pointOnFloor(before.find((m) => m.id === cellar.id)!, before.find((m) => m.id === loft.id)!, { x: 300, y: 300 })

    repo.changeFloor(db, loft.id, { op: 'main' })
    expect(get(loft.id)).toMatchObject({ floorOf: null, floorAlign: null, footprint: { x: 10, y: 40, width: 100, height: 40 } })
    expect(get(mill.id)).toMatchObject({ floorOf: loft.id, footprint: null, floorAlign: { x: 0, y: -100, scale: 0.5 } })
    expect(get(cellar.id).floorOf).toBe(loft.id)
    const after = repo.listMaps(db)
    expect(pointOnFloor(after.find((m) => m.id === cellar.id)!, after.find((m) => m.id === loft.id)!, { x: 300, y: 300 })).toEqual(spot)
  })

  it('leaving or deleting the main floor hands the building on; one floor left is a plain map', () => {
    const town = insert('Hilltop')
    const mill = insert('Old Mill', town.id)
    repo.updateMap(db, mill.id, { footprint: { x: 10, y: 20, width: 100, height: 80 } })
    const loft = insert('Loft')
    const cellar = insert('Cellar')
    repo.changeFloor(db, loft.id, { op: 'join', mainId: mill.id, floor: 1 })
    repo.changeFloor(db, cellar.id, { op: 'join', mainId: mill.id, floor: -1 })

    repo.deleteMap(db, mill.id)
    expect(get(loft.id)).toMatchObject({ floor: 1, floorOf: null, footprint: { x: 10, y: 20, width: 100, height: 80 } })
    expect(get(cellar.id).floorOf).toBe(loft.id)

    repo.changeFloor(db, cellar.id, { op: 'leave' })
    expect(get(cellar.id)).toMatchObject({ floor: null, floorOf: null })
    // The loft is alone now: a plain map that keeps its box.
    expect(get(loft.id)).toMatchObject({ floor: null, floorOf: null, footprint: { x: 10, y: 20, width: 100, height: 80 } })
  })

  it('bundles lay a building out and a second import changes nothing', () => {
    const dir = makeTempDir()
    try {
      const svg = (w: number, h: number) => `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}"></svg>`
      const raw = {
        format: 'realmforge',
        version: 1,
        maps: [
          { name: 'Hilltop', layer: 'place', image: { svg: svg(4000, 3000) } },
          { name: 'Old Mill', parent: 'Hilltop', footprint: [100, 100, 200, 160], image: { svg: svg(1000, 800) }, floorName: 'Mill floor' },
          { name: 'Mill loft', building: 'Old Mill', storey: '1st floor', floorName: 'Loft', align: { x: 100, y: 0, scale: 0.8 }, image: { svg: svg(1000, 800) } },
          { name: 'Mill cellar', floorOf: 'Old Mill', floor: 'basement', image: { svg: svg(1000, 800) } },
          { name: 'Odd', floor: 'attic', image: { svg: svg(10, 10) } }
        ]
      }
      const { bundle, warnings } = normalizeBundle(raw)
      expect(warnings).toEqual(['Map "Odd": floor "attic" is not a floor number (0 = ground, 1 = up one, -1 = the first basement).'])
      expect(bundle.maps.map((m) => [m.floorOf ?? null, m.floor ?? null])).toEqual([[null, null], [null, null], ['Old Mill', 1], ['Old Mill', -1], [null, null]])
      const res = applyBundle(db, dir, null, bundle)
      expect(res.warnings).toEqual([])
      expect(res.counts.floors).toBe(2)
      const by = (n: string) => repo.listMaps(db).find((m) => m.name === n)!
      const town = by('Hilltop')
      expect(by('Old Mill')).toMatchObject({ floor: 0, floorOf: null, floorName: 'Mill floor', parentMapId: town.id, layer: 'site' })
      expect(by('Mill loft')).toMatchObject({ floor: 1, floorOf: by('Old Mill').id, floorName: 'Loft', parentMapId: town.id, layer: 'site', floorAlign: { x: 100, y: 0, scale: 0.8 } })
      expect(by('Mill cellar')).toMatchObject({ floor: -1, floorOf: by('Old Mill').id })

      // The same bundle without images updates the maps of those names: nothing moves or doubles.
      const again = normalizeBundle({ ...raw, maps: raw.maps.slice(1, 4).map(({ image: _image, ...m }) => m) }).bundle
      const res2 = applyBundle(db, dir, null, again)
      expect(res2.counts).toMatchObject({ maps: 0, mapUpdates: 3, floors: 0 })
      expect(repo.listMaps(db)).toHaveLength(5)
      expect(by('Mill cellar')).toMatchObject({ floor: -1, floorOf: by('Old Mill').id })

      // A main floor that isn't the ground floor keeps its number; the floor below it gets 0.
      const tower = normalizeBundle({
        format: 'realmforge',
        version: 1,
        maps: [
          { name: 'Watch tower', floor: 2, image: { svg: svg(500, 500) } },
          { name: 'Tower base', floorOf: 'Watch tower', floor: 0, image: { svg: svg(500, 500) } },
          { name: 'Tower stair', floorOf: 'Watch tower', floor: 1, image: { svg: svg(500, 500) } }
        ]
      }).bundle
      expect(applyBundle(db, dir, null, tower).warnings).toEqual([])
      expect(['Watch tower', 'Tower base', 'Tower stair'].map((n) => by(n).floor)).toEqual([2, 0, 1])

      // The same number twice: the first keeps it.
      const twice = normalizeBundle({
        format: 'realmforge',
        version: 1,
        maps: [
          { name: 'Gate house', image: { svg: svg(500, 500) } },
          { name: 'Gate east', floorOf: 'Gate house', floor: 1, image: { svg: svg(500, 500) } },
          { name: 'Gate west', floorOf: 'Gate house', floor: 1, image: { svg: svg(500, 500) } }
        ]
      }).bundle
      expect(applyBundle(db, dir, null, twice).warnings).toEqual(['Map "Gate west": floor 1 is "Gate east", so it is floor 2.'])
      expect(['Gate house', 'Gate east', 'Gate west'].map((n) => by(n).floor)).toEqual([0, 1, 2])
    } finally {
      removeDir(dir)
    }
  })

  it('reads floors nested in their building', () => {
    const { bundle, warnings } = normalizeBundle({
      format: 'realmforge',
      version: 1,
      maps: [{ name: 'Old Mill', floor: 0, floors: [{ floor: 1, floorName: 'Loft', pins: [{ x: 1, y: 2, title: 'Stairs down', link: 'Old Mill' }] }, { name: 'Mill cellar', floor: 'cellar', floors: [] }] }]
    })
    expect(warnings).toEqual(['Map "Old Mill": a floor can\'t have floors of its own, so its "floors" were left out.'])
    expect(bundle.maps.map((m) => [m.name, m.floorOf ?? null, m.floor ?? null, m.floorName ?? '', m.pins.length])).toEqual([
      ['Old Mill', null, 0, '', 0],
      ['Old Mill – Loft', 'Old Mill', 1, 'Loft', 1],
      ['Mill cellar', 'Old Mill', -1, '', 0]
    ])
  })

  it('refuses loops and buildings inside buildings', () => {
    const town = insert('Hilltop')
    const mill = insert('Old Mill', town.id)
    const loft = insert('Loft')
    repo.changeFloor(db, loft.id, { op: 'join', mainId: mill.id, floor: 1 })
    expect(() => repo.changeFloor(db, town.id, { op: 'join', mainId: mill.id, floor: 2 })).toThrow(/sits inside/)
    expect(() => repo.changeFloor(db, mill.id, { op: 'join', mainId: loft.id, floor: 2 })).toThrow(/already that building's main floor/)
    const tower = insert('Tower')
    const top = insert('Top')
    repo.changeFloor(db, top.id, { op: 'join', mainId: tower.id, floor: 1 })
    expect(() => repo.changeFloor(db, tower.id, { op: 'join', mainId: mill.id, floor: 2 })).toThrow(/floors of its own/)
    // A room map on the loft can't take the building inside it.
    const room = insert('Loft room', loft.id)
    expect(() => repo.updateMap(db, mill.id, { parentMapId: room.id })).toThrow(/own sub-maps/)
    expect(() => repo.changeFloor(db, town.id, { op: 'edit', floor: 2 })).toThrow(/not a floor/)
  })
})

describe('zooming into and out of a building', () => {
  const mapRec = (over: Partial<MapRecord> & { id: string }): MapRecord =>
    ({
      worldId: 'w', parentMapId: null, name: over.id, kind: 'image', imagePath: `maps/${over.id}.png`, width: 1000, height: 800,
      layer: null, footprint: null, layerZoom: 2, floor: null, floorOf: null, floorName: '', floorAlign: null, gridType: 'square',
      gridVisible: false, gridSize: 70, gridOffsetX: 0, gridOffsetY: 0, gridColor: '#fff', gridOpacity: 0.25, distancePerCell: 5,
      distanceUnit: 'ft', vtt: null, sortOrder: 0, createdAt: 0, updatedAt: 0, ...over
    }) as MapRecord
  const viewport = { width: 1000, height: 800 }
  const town = mapRec({ id: 'town', width: 4000, height: 3200 })
  const mill = mapRec({ id: 'mill', parentMapId: 'town', floor: 0, footprint: { x: 1000, y: 1000, width: 100, height: 80 } })
  const loft = mapRec({ id: 'loft', parentMapId: 'town', floor: 1, floorOf: 'mill', floorAlign: { x: 100, y: 0, scale: 0.5 } })
  const maps = [town, mill, loft]

  it('goes into the party’s floor and keeps the spot under the pointer', async () => {
    const { zoomInJump, childView } = await import('../src/renderer/lib/mapLayers')
    // Zoomed so the mill's 100 px box is 1000 px wide on screen: the mill would fill the view.
    const next = { scale: 10, position: { x: -10000 + 0, y: -10000 + 0 } }
    const pointer = { x: 500, y: 400 }
    const plain = zoomInJump(town, maps, [], next, pointer, viewport)
    expect(plain).toMatchObject({ mapId: 'mill', via: 'footprint' })
    const jump = zoomInJump(town, maps, [], next, pointer, viewport, (m) => (m.id === 'mill' ? loft : m))!
    expect(jump.mapId).toBe('loft')
    expect(jump.view).toEqual(viewOnFloor(mill, loft, childView(mill, next, pointer)))
  })

  it('leaves any floor through the main floor’s box', async () => {
    const { zoomOutJump, parentView } = await import('../src/renderer/lib/mapLayers')
    const next = { scale: 0.2, position: { x: 400, y: 300 } }
    const pointer = { x: 500, y: 400 }
    const jump = zoomOutJump(loft, maps, [], next, pointer, viewport)!
    expect(jump).toMatchObject({ mapId: 'town', via: 'footprint' })
    expect(jump.view).toEqual(parentView(mill, viewOnFloor(loft, mill, next), pointer))
  })
})

describe('the party’s floor', () => {
  it('is the floor holding the party token, the latest one when several do', async () => {
    const { partyFloorId, floorDirection } = await import('../src/shared/floors')
    const floors = [{ id: 'a' }, { id: 'b' }, { id: 'c' }]
    expect(partyFloorId(floors, {})).toBeNull()
    expect(partyFloorId(floors, { a: { partyX: null, partyY: null, updatedAt: 9 }, b: { partyX: 1, partyY: 2, updatedAt: 3 } })).toBe('b')
    expect(partyFloorId(floors, { b: { partyX: 1, partyY: 2, updatedAt: 3 }, c: { partyX: 1, partyY: 2, updatedAt: 5 } })).toBe('c')
    expect(floorDirection({ floor: 0 }, { floor: 1 })).toBe('up')
    expect(floorDirection({ floor: 0 }, { floor: -1 })).toBe('down')
  })
})

describe('floors on the Player View', () => {
  const base = { worldId: 'w', parentMapId: null, kind: 'image', width: 1000, height: 800, layer: null, footprint: null, layerZoom: 2, floorName: '', floorAlign: null, gridType: 'square', gridVisible: true, gridSize: 50, gridOffsetX: 0, gridOffsetY: 0, gridColor: '#fff', gridOpacity: 0.3, distancePerCell: 5, distanceUnit: 'ft' }
  const ground = { ...base, id: 'g', name: 'Old Mill', imagePath: 'maps/g.png', floor: 0, floorOf: null } as unknown as MapRecord
  const loft = { ...base, id: 'l', name: 'Mill loft', imagePath: 'maps/l.png', floor: 1, floorOf: 'g', floorName: 'Loft' } as unknown as MapRecord
  const st = (mapId: string, partyX: number | null, updatedAt = 1, fog = false) =>
    ({ mapId, campaignId: 'c', fogEnabled: fog, fog: [], partyX, partyY: partyX, doors: {}, lights: {}, updatedAt }) as MapStateRecord

  it('a view pinned to a building shows the party’s floor, named only when the DM asks', async () => {
    const { buildPlayerFrame, DEFAULT_PLAYER_SETTINGS } = await import('../src/renderer/lib/playerFrame')
    const inp = (over: object = {}, settings: object = {}) => ({
      settings: { ...DEFAULT_PLAYER_SETTINGS, mapId: 'g', ...settings }, activeMapId: 'g', maps: [ground, loft], pins: [],
      mapStates: { g: st('g', null), l: st('l', 40) }, dmViews: {}, handouts: [], encounters: [], party: [], campaign: null, ...over
    })
    const f = buildPlayerFrame(inp())
    expect(f.scene).toMatchObject({ kind: 'map', mapId: 'l', imagePath: 'maps/l.png', party: { x: 40, y: 40 }, floor: null })
    expect(buildPlayerFrame(inp({}, { showFloorName: true })).scene).toMatchObject({ mapId: 'l', floor: 'Loft' })
    // Following the DM's map shows the DM's floor; no party in the building keeps the chosen floor.
    expect(buildPlayerFrame(inp({}, { mapId: null })).scene).toMatchObject({ mapId: 'g' })
    expect(buildPlayerFrame(inp({ mapStates: {} })).scene).toMatchObject({ mapId: 'g' })
    // The other floors' names never go out.
    expect(JSON.stringify(buildPlayerFrame(inp({}, { showFloorName: true })))).not.toContain('Old Mill')
  })

  it('following turns goes to the active token’s floor only when players can see it there', async () => {
    const { buildPlayerFrame, DEFAULT_PLAYER_SETTINGS } = await import('../src/renderer/lib/playerFrame')
    const { blankCombatant } = await import('../src/renderer/lib/encounter')
    const ghoul = { ...blankCombatant({ name: 'Ghoul', kind: 'creature' }), id: 'b', initiative: 12, token: { mapId: 'l', x: 500, y: 500 } }
    const enc = (turnId: string, hidden = false) =>
      ({ id: 'e', name: 'Fight', status: 'running', round: 1, turnId, combatants: [{ ...ghoul, hidden }] }) as unknown as EncounterRecord
    const inp = (e: EncounterRecord, fog = false) => ({
      settings: { ...DEFAULT_PLAYER_SETTINGS, followTurn: true }, activeMapId: 'g', maps: [ground, loft], pins: [],
      mapStates: { g: st('g', 10), l: st('l', null, 1, fog) }, dmViews: {}, handouts: [], encounters: [e], party: [], creatures: [], campaign: null
    })
    expect(buildPlayerFrame(inp(enc('b'))).scene).toMatchObject({ mapId: 'l' })
    // Under the loft's fog, or hidden, the ghoul's floor stays unknown.
    expect(buildPlayerFrame(inp(enc('b'), true)).scene).toMatchObject({ mapId: 'g' })
    expect(buildPlayerFrame(inp(enc('b', true))).scene).toMatchObject({ mapId: 'g' })
  })
})

describe('floor words', () => {
  it('reads numbers and the usual names', async () => {
    const { readFloor } = await import('../src/shared/floors')
    const cases: [unknown, number | null][] = [
      [2, 2], ['-1', -1], ['Ground', 0], ['G', 0], ['ground floor', 0], ['Basement', -1], ['basement 2', -2], ['B1', -1], ['b-3', -3],
      ['Cellar', -1], ['Floor 3', 3], ['level_-1', -1], ['L2', 2], ['2nd floor', 2], ['Attic', null], ['', null], [null, null]
    ]
    for (const [v, n] of cases) expect([v, readFloor(v)]).toEqual([v, n])
  })
})
