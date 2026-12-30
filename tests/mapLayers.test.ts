import Database from 'better-sqlite3'
import { drizzle } from 'drizzle-orm/better-sqlite3'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import type { WorldDb } from '../src/main/db/client'
import { bundledMigrations, runMigrations } from '../src/main/db/migrate'
import * as repo from '../src/main/db/repo'
import * as schema from '../src/main/db/schema'
import { applyBundle } from '../src/main/services/bundleImporter'
import type { MapLayer, MapRecord, PinRecord } from '../src/shared/domain'
import { normalizeBundle } from '../src/shared/importBundle'
import { layerAfter, normalizeFootprint, normalizeLayerZoom, readMapLayer } from '../src/shared/mapLayers'
import {
  childAt,
  childView,
  defaultFootprint,
  enterScale,
  layerLadder,
  levelGap,
  mapLevel,
  moveTargets,
  newPinLayer,
  parentView,
  pinShownAt,
  pinsLeadingIn,
  viewForLayer,
  viewLayer,
  zoomCeiling,
  zoomInJump,
  zoomOutJump,
  type View
} from '../src/renderer/lib/mapLayers'
import { MAX_ZOOM, fitToView, screenToWorld, zoomAt } from '../src/renderer/lib/mapMath'
import { buildPlayerFrame, DEFAULT_PLAYER_SETTINGS, type FrameInputs } from '../src/renderer/lib/playerFrame'
import { makeTempDir, removeDir } from './helpers'

const VIEWPORT = { width: 1000, height: 800 }

const mapRec = (over: Partial<MapRecord> & { id: string }): MapRecord =>
  ({
    worldId: 'w',
    parentMapId: null,
    name: over.id,
    kind: 'image',
    imagePath: `maps/${over.id}.png`,
    width: 4000,
    height: 3000,
    layer: null,
    footprint: null,
    layerZoom: 2,
    gridType: 'square',
    gridVisible: false,
    gridSize: 70,
    gridOffsetX: 0,
    gridOffsetY: 0,
    gridColor: '#fff',
    gridOpacity: 0.25,
    distancePerCell: 5,
    distanceUnit: 'ft',
    vtt: null,
    sortOrder: 0,
    createdAt: 0,
    updatedAt: 0,
    ...over
  }) as MapRecord

const pinRec = (over: Partial<PinRecord> & { id: string; mapId: string }): PinRecord => ({
  x: 0,
  y: 0,
  category: 'location',
  title: over.id,
  description: '',
  playerVisible: true,
  linkedMapId: null,
  layer: null,
  campaignId: null,
  entityKind: null,
  entityId: null,
  baseId: null,
  validFrom: null,
  validUntil: null,
  eraId: null,
  removed: false,
  createdAt: 0,
  updatedAt: 0,
  ...over
})

// A world map with a region placed on it, a city placed in the region, and an inn reached by a pin only.
const world = mapRec({ id: 'world', layer: 'world' })
const region = mapRec({ id: 'region', parentMapId: 'world', layer: 'region', width: 2000, height: 1500, footprint: { x: 1000, y: 1000, width: 800, height: 600 } })
const city = mapRec({ id: 'city', parentMapId: 'region', width: 1600, height: 1200, footprint: { x: 500, y: 400, width: 200, height: 150 } })
const inn = mapRec({ id: 'inn', parentMapId: 'city', width: 1000, height: 800 })
const MAPS = [world, region, city, inn]

describe('layer values', () => {
  it('reads layers from ids, words and numbers', () => {
    expect(readMapLayer('region')).toBe('region')
    expect(readMapLayer('City')).toBe('place')
    expect(readMapLayer('dungeon')).toBe('site')
    expect(readMapLayer('World scale')).toBe('world')
    expect(readMapLayer('local layer')).toBe('local')
    expect(readMapLayer(3)).toBe('place')
    expect(readMapLayer(9)).toBeNull()
    expect(readMapLayer('banana')).toBeNull()
    expect(readMapLayer(null)).toBeNull()
    expect(layerAfter('world')).toBe('region')
    expect(layerAfter('place', 3)).toBe('site')
  })

  it('cleans footprints and the zoom per layer', () => {
    expect(normalizeFootprint({ x: 1, y: 2, width: 30, height: 40 })).toEqual({ x: 1, y: 2, width: 30, height: 40 })
    expect(normalizeFootprint({ x: '1', y: 2, w: 30, h: 40 })).toEqual({ x: 1, y: 2, width: 30, height: 40 })
    expect(normalizeFootprint([5, 6, 7, 8])).toEqual({ x: 5, y: 6, width: 7, height: 8 })
    expect(normalizeFootprint({ x: 1, y: 2, width: 0, height: 40 })).toBeNull()
    expect(normalizeFootprint({ x: 1, y: 2 })).toBeNull()
    expect(normalizeLayerZoom(3)).toBe(3)
    expect(normalizeLayerZoom('×4')).toBe(4)
    expect(normalizeLayerZoom(100)).toBe(16)
    expect(normalizeLayerZoom(1)).toBe(1.25)
    expect(normalizeLayerZoom(undefined)).toBe(2)
  })
})

describe('layers by zoom', () => {
  const fit = fitToView(world.width, world.height, VIEWPORT.width, VIEWPORT.height).scale

  it('a map without a layer has none; with one, each doubling of the zoom goes one layer closer in', () => {
    expect(viewLayer({ ...world, layer: null }, fit * 8, VIEWPORT)).toBeNull()
    expect(viewLayer(world, fit, VIEWPORT)).toBe('world')
    expect(viewLayer(world, fit * 0.5, VIEWPORT)).toBe('world')
    expect(viewLayer(world, fit * 1.99, VIEWPORT)).toBe('world')
    expect(viewLayer(world, fit * 2, VIEWPORT)).toBe('region')
    expect(viewLayer(world, fit * 4.1, VIEWPORT)).toBe('local')
    expect(viewLayer(world, fit * 9, VIEWPORT)).toBe('place')
    expect(viewLayer(world, fit * 1000, VIEWPORT)).toBe('site')
    expect(viewLayer({ ...world, layerZoom: 3 }, fit * 2.5, VIEWPORT)).toBe('world')
    expect(layerLadder(region)).toEqual([
      { layer: 'region', zoom: 1 },
      { layer: 'local', zoom: 2 },
      { layer: 'place', zoom: 4 },
      { layer: 'site', zoom: 8 }
    ])
    const v = viewForLayer(world, 'local', fitToView(world.width, world.height, 1000, 800), VIEWPORT)
    expect(viewLayer(world, v.scale, VIEWPORT)).toBe('local')
    // Centred on the same point as before.
    expect(screenToWorld({ x: 500, y: 400 }, v.scale, v.position).x).toBeCloseTo(2000)
  })

  it('markers show only at their own layer; those without one, or on maps without layers, always', () => {
    const at = (layer: MapLayer | null, l: MapLayer | null, m: MapRecord = world) => pinShownAt({ layer }, m, l)
    expect(at('world', 'world')).toBe(true)
    expect(at('world', 'region')).toBe(false)
    expect(at('region', 'world')).toBe(false)
    expect(at('region', 'region')).toBe(true)
    expect(at(null, 'local')).toBe(true)
    expect(at('region', 'local', { ...world, layer: null })).toBe(true)
    // A marker set broader than its map shows at the map's own layer.
    expect(at('world', 'region', region)).toBe(true)
    expect(newPinLayer(world, 'local')).toBe('local')
    expect(newPinLayer({ layer: null }, 'local')).toBeNull()
  })

  it('works out how deep maps without a layer are', () => {
    expect(mapLevel(world, MAPS)).toBe(0)
    expect(mapLevel(city, MAPS)).toBe(2)
    expect(mapLevel(inn, MAPS)).toBe(3)
    expect(mapLevel(mapRec({ id: 'loose' }), MAPS)).toBe(0)
    expect(levelGap(world, city, MAPS)).toBe(2)
    expect(levelGap(city, world, MAPS)).toBe(1)
    // A loop in the parents doesn't hang.
    const a = mapRec({ id: 'a', parentMapId: 'b' })
    const b = mapRec({ id: 'b', parentMapId: 'a' })
    expect(mapLevel(a, [a, b])).toBe(1)
  })
})

describe('zooming between layers', () => {
  const fit = (m: MapRecord) => fitToView(m.width, m.height, VIEWPORT.width, VIEWPORT.height)

  it('finds the smallest placed sub-map under a point', () => {
    expect(childAt(world, MAPS, { x: 1200, y: 1200 })?.id).toBe('region')
    expect(childAt(world, MAPS, { x: 100, y: 100 })).toBeNull()
    const town = mapRec({ id: 'town', parentMapId: 'world', footprint: { x: 1100, y: 1100, width: 100, height: 75 } })
    expect(childAt(world, [...MAPS, town], { x: 1150, y: 1120 })?.id).toBe('town')
  })

  it('scrolling in on a placed region carries on into it with the same spot under the pointer', () => {
    const pointer = { x: 520, y: 380 }
    let view: View = fit(world)
    // Put the region's middle under the pointer.
    view = { scale: view.scale, position: { x: pointer.x - 1400 * view.scale, y: pointer.y - 1300 * view.scale } }
    let jump = null
    for (let i = 0; i < 60 && !jump; i++) {
      const next = zoomAt(view.scale, view.position, pointer, 1.12, 0.05, zoomCeiling(world, MAPS, screenToWorld(pointer, view.scale, view.position), VIEWPORT))
      jump = zoomInJump(world, MAPS, [], next, pointer, VIEWPORT)
      if (!jump) view = next
    }
    expect(jump).toMatchObject({ mapId: 'region', via: 'footprint' })
    // The region fills the window about as it would fitted, and shows the same spot under the pointer.
    expect(jump!.view.scale).toBeGreaterThanOrEqual(fit(region).scale)
    expect(jump!.view.scale).toBeLessThan(fit(region).scale * 1.13)
    const c = screenToWorld(pointer, jump!.view.scale, jump!.view.position)
    expect(c.x).toBeCloseTo(1000, 0)
    expect(c.y).toBeCloseTo(750, 0)
  })

  it('a small box needs more zoom than the usual ceiling, so the ceiling rises inside it', () => {
    const tiny = mapRec({ id: 'tiny', parentMapId: 'world', width: 2000, height: 1500, footprint: { x: 100, y: 100, width: 40, height: 30 } })
    expect(enterScale(tiny, VIEWPORT)).toBeGreaterThan(MAX_ZOOM)
    expect(zoomCeiling(world, [world, tiny], { x: 110, y: 110 }, VIEWPORT)).toBeGreaterThan(enterScale(tiny, VIEWPORT))
    expect(zoomCeiling(world, [world, tiny], { x: 900, y: 900 }, VIEWPORT)).toBe(MAX_ZOOM)
  })

  it('not far enough in stays on the map', () => {
    const v = fit(world)
    const pointer = { x: 500, y: 400 }
    const next = { scale: v.scale * 1.12, position: { x: pointer.x - 1400 * v.scale * 1.12, y: pointer.y - 1300 * v.scale * 1.12 } }
    expect(zoomInJump(world, MAPS, [], next, pointer, VIEWPORT)).toBeNull()
  })

  it('going in and back out keeps the same spot under the pointer', () => {
    const pointer = { x: 300, y: 600 }
    const pv: View = { scale: 2.1, position: { x: -2000, y: -1800 } }
    const cv = childView(region, pv, pointer)
    const back = parentView(region, cv, pointer)
    expect(back.scale).toBeCloseTo(pv.scale)
    expect(back.position.x).toBeCloseTo(pv.position.x)
    expect(back.position.y).toBeCloseTo(pv.position.y)
  })

  it('scrolling out past the whole region lands on the world at the region box', () => {
    const v = fit(region)
    const pointer = { x: 500, y: 400 }
    expect(zoomOutJump(region, MAPS, [], v, pointer, VIEWPORT)).toBeNull()
    const next = zoomAt(v.scale, v.position, pointer, 1 / 1.12)
    const jump = zoomOutJump(region, MAPS, [], next, pointer, VIEWPORT)
    expect(jump).toMatchObject({ mapId: 'world', via: 'footprint' })
    const w = screenToWorld(pointer, jump!.view.scale, jump!.view.position)
    // The region's middle is the box's middle on the world.
    expect(w.x).toBeCloseTo(1400, 0)
    expect(w.y).toBeCloseTo(1300, 0)
    // Just short of going back in.
    expect(jump!.view.scale).toBeLessThan(enterScale(region, VIEWPORT))
    expect(zoomInJump(world, MAPS, [], jump!.view, pointer, VIEWPORT)).toBeNull()
  })

  it('a pin that opens a map leads in once the zoom reaches that map’s layer, and back out to the pin', () => {
    const door = pinRec({ id: 'door', mapId: 'city', x: 800, y: 600, linkedMapId: 'inn', layer: 'place' })
    const cityL = { ...city, layer: 'place' as const }
    const maps = [world, region, cityL, inn]
    const f = fit(cityL)
    const pointer = { x: 500, y: 400 }
    const at = (rel: number): View => ({ scale: f.scale * rel, position: { x: pointer.x - 800 * f.scale * rel, y: pointer.y - 600 * f.scale * rel } })
    expect(zoomInJump(cityL, maps, [door], at(1.5), pointer, VIEWPORT)).toBeNull()
    expect(zoomInJump(cityL, maps, [door], at(2), pointer, VIEWPORT)).toMatchObject({ mapId: 'inn', via: 'pin' })
    // Off the pin: nothing.
    expect(zoomInJump(cityL, maps, [door], at(2), { x: 700, y: 400 }, VIEWPORT)).toBeNull()
    // Out of the inn: onto the city, the pin under the pointer, short of going back in.
    const innFit = fit(inn)
    const out = zoomOutJump(inn, maps, [door], zoomAt(innFit.scale, innFit.position, pointer, 1 / 1.12), pointer, VIEWPORT)
    expect(out).toMatchObject({ mapId: 'city', via: 'pin' })
    const w = screenToWorld(pointer, out!.view.scale, out!.view.position)
    expect(w.x).toBeCloseTo(800)
    expect(w.y).toBeCloseTo(600)
    expect(zoomInJump(cityL, maps, [door], out!.view, pointer, VIEWPORT)).toBeNull()
  })

  it('a map with a parent but no box or pin opens the whole parent; a top map stays', () => {
    const loose = mapRec({ id: 'loose', parentMapId: 'world' })
    const f = fit(loose)
    const out = zoomOutJump(loose, [world, loose], [], { scale: f.scale / 1.2, position: f.position }, { x: 1, y: 1 }, VIEWPORT)
    expect(out).toMatchObject({ mapId: 'world', via: 'parent' })
    const wf = fit(world)
    expect(zoomOutJump(world, MAPS, [], { scale: wf.scale / 1.2, position: wf.position }, { x: 1, y: 1 }, VIEWPORT)).toBeNull()
  })

  it('only markers showing (or broader than the zoom) lead in', () => {
    const a = pinRec({ id: 'a', mapId: 'world', linkedMapId: 'region', layer: 'world' })
    const b = pinRec({ id: 'b', mapId: 'world', linkedMapId: 'city', layer: 'local' })
    const c = pinRec({ id: 'c', mapId: 'world', layer: 'world' })
    expect(pinsLeadingIn([a, b, c], world, 'region').map((p) => p.id)).toEqual(['a'])
    expect(pinsLeadingIn([a, b, c], world, 'local').map((p) => p.id)).toEqual(['a', 'b'])
  })

  it('a map moves under any map but itself and its own sub-maps', () => {
    expect(moveTargets(MAPS, 'region').map((m) => m.id)).toEqual(['world'])
    expect(moveTargets(MAPS, 'inn').map((m) => m.id)).toEqual(['world', 'region', 'city'])
  })

  it('a first box keeps the sub-map’s shape inside the parent', () => {
    const box = defaultFootprint({ width: 2000, height: 1000 }, { width: 4000, height: 3000 })
    expect(box).toEqual({ x: 1500, y: 1250, width: 1000, height: 500 })
    const tall = defaultFootprint({ width: 500, height: 2000 }, { width: 4000, height: 3000 })
    expect(tall.height).toBe(1500)
    expect(tall.width).toBe(375)
  })
})

describe('Player View markers by layer', () => {
  const pins = [
    pinRec({ id: 'capital', mapId: 'world', layer: 'world' }),
    pinRec({ id: 'keep', mapId: 'world', layer: 'region' }),
    pinRec({ id: 'always', mapId: 'world' })
  ]
  const inputs = (over: Partial<FrameInputs> = {}): FrameInputs => ({
    settings: DEFAULT_PLAYER_SETTINGS,
    activeMapId: 'world',
    maps: [world],
    pins,
    mapStates: {},
    dmViews: { world: { x: 0, y: 0, width: 1000, height: 800, layer: 'region' } },
    handouts: [],
    encounters: [],
    party: [],
    campaign: null,
    ...over
  })
  const ids = (f: ReturnType<typeof buildPlayerFrame>) => (f.scene.kind === 'map' ? f.scene.pins.map((p) => p.id) : [])

  it('the whole map shows its own layer; following the DM shows the DM’s', () => {
    expect(ids(buildPlayerFrame(inputs()))).toEqual(['capital', 'always'])
    const follow = buildPlayerFrame(inputs({ settings: { ...DEFAULT_PLAYER_SETTINGS, followView: true } }))
    expect(ids(follow)).toEqual(['keep', 'always'])
    // The layer itself isn't sent to the players.
    expect(follow.scene.kind === 'map' && follow.scene.view).toEqual({ x: 0, y: 0, width: 1000, height: 800 })
    expect(ids(buildPlayerFrame(inputs({ maps: [{ ...world, layer: null }] })))).toEqual(['capital', 'keep', 'always'])
  })
})

describe('map layers in the world database', () => {
  let sqlite: Database.Database
  let db: WorldDb
  const insert = (name: string, parentMapId: string | null = null, extra: Partial<MapRecord> = {}) =>
    repo.insertMap(db, {
      name, parentMapId, kind: 'image', imagePath: `maps/${name}.png`, width: 1000, height: 800, gridType: 'square', gridVisible: false,
      gridSize: 70, gridOffsetX: 0, gridOffsetY: 0, gridColor: '#fff', gridOpacity: 0.25, distancePerCell: 5, distanceUnit: 'ft', vtt: null, ...extra
    })

  beforeEach(() => {
    sqlite = new Database(':memory:')
    sqlite.pragma('foreign_keys = ON')
    runMigrations(sqlite)
    db = drizzle(sqlite, { schema })
    repo.ensureWorldRow(db, 'Valdorn')
  })
  afterEach(() => sqlite.close())

  it('a sub-map starts one layer closer in than its parent', () => {
    const top = insert('Top')
    expect(top).toMatchObject({ layer: null, footprint: null, layerZoom: 2 })
    const w = insert('World', null, { layer: 'world' })
    const r = insert('Region', w.id)
    expect(r.layer).toBe('region')
    expect(insert('Loose', top.id).layer).toBeNull()
  })

  it('moving a map under another refuses loops and forgets where it sat', () => {
    const w = insert('World', null, { layer: 'world' })
    const r = insert('Region', w.id)
    const c = insert('City', r.id)
    repo.updateMap(db, c.id, { footprint: { x: 1, y: 2, width: 30, height: 20 } })
    expect(repo.getMap(db, c.id)!.footprint).toEqual({ x: 1, y: 2, width: 30, height: 20 })
    expect(() => repo.updateMap(db, w.id, { parentMapId: c.id })).toThrow(/own sub-maps/)
    expect(() => repo.updateMap(db, w.id, { parentMapId: w.id })).toThrow(/itself/)
    const moved = repo.updateMap(db, c.id, { parentMapId: w.id })
    expect(moved).toMatchObject({ parentMapId: w.id, footprint: null })
    expect(repo.updateMap(db, c.id, { parentMapId: null }).parentMapId).toBeNull()
    // Bad values are cleaned.
    expect(repo.updateMap(db, c.id, { layer: 'nope' as MapLayer, layerZoom: 99 })).toMatchObject({ layer: null, layerZoom: 16 })
    expect(repo.updateMap(db, c.id, { footprint: { x: 0, y: 0, width: -1, height: 2 } }).footprint).toBeNull()
    // A map with no layer takes the next one down from its new parent; one with a layer keeps it.
    const loose = insert('Loose')
    expect(repo.updateMap(db, loose.id, { parentMapId: r.id }).layer).toBe('local')
    expect(repo.updateMap(db, loose.id, { parentMapId: w.id }).layer).toBe('local')
  })

  it('deleting a map lifts its sub-maps out of their boxes', () => {
    const w = insert('World')
    const r = insert('Region', w.id)
    const c = insert('City', r.id)
    repo.updateMap(db, c.id, { footprint: { x: 1, y: 2, width: 30, height: 20 } })
    repo.deleteMap(db, r.id)
    expect(repo.getMap(db, c.id)).toMatchObject({ parentMapId: w.id, footprint: null })
  })

  it('pins keep a layer and the pins leading into a map are listed by scope', () => {
    const w = insert('World', null, { layer: 'world' })
    const r = insert('Region', w.id)
    const camp = repo.createCampaign(db, { name: 'One' }).id
    const other = repo.createCampaign(db, { name: 'Two' }).id
    const shared = repo.createPin(db, { mapId: w.id, x: 5, y: 5, linkedMapId: r.id, layer: 'world' })
    repo.createPin(db, { mapId: w.id, x: 6, y: 6, linkedMapId: r.id, campaignId: other })
    expect(shared.layer).toBe('world')
    expect(repo.updatePin(db, shared.id, { layer: 'bogus' as MapLayer }).layer).toBeNull()
    expect(repo.listPinsLinkingTo(db, r.id, camp).map((p) => p.id)).toEqual([shared.id])
    expect(repo.listPinsLinkingTo(db, r.id, other)).toHaveLength(2)
  })

  it('bundles carry layers and where a map sits on its parent', () => {
    const dir = makeTempDir()
    try {
      const svg = (w: number, h: number) => `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}"></svg>`
      const { bundle, warnings } = normalizeBundle({
        format: 'realmforge',
        version: 1,
        maps: [
          { name: 'Valdorn', layer: 'World scale', image: { svg: svg(4000, 3000) }, pins: [{ x: 10, y: 10, title: 'Brindle', link: 'Brindle Vale', layer: 'world' }] },
          { name: 'Brindle Vale', parent: 'Valdorn', footprint: [1000, 1000, 800, 600], image: { svg: svg(2000, 1500) }, pins: [{ x: 5, y: 5, title: 'Mill', layer: 'local' }] },
          { name: 'Hilltop', scale: 'town', zoomPerLayer: 3, image: { svg: svg(800, 600) } },
          { name: 'Odd', footprint: { x: 1, y: 1, width: 5, height: 5 }, image: { svg: svg(100, 100) } }
        ]
      })
      expect(warnings).toEqual([])
      expect(bundle.maps.map((m) => [m.layer, m.footprint?.width ?? null, m.layerZoom ?? null])).toEqual([
        ['world', null, null],
        [null, 800, null],
        ['place', null, 3],
        [null, 5, null]
      ])
      const res = applyBundle(db, dir, null, bundle)
      expect(res.warnings).toEqual(['Map "Odd": its footprint was skipped because it has no parent map.'])
      const maps = repo.listMaps(db)
      const by = (n: string) => maps.find((m) => m.name === n)!
      expect(by('Brindle Vale')).toMatchObject({ parentMapId: by('Valdorn').id, layer: 'region', footprint: { x: 1000, y: 1000, width: 800, height: 600 } })
      expect(by('Hilltop')).toMatchObject({ layer: 'place', layerZoom: 3 })
      const worldPins = repo.listPins(db, by('Valdorn').id, null)
      expect(worldPins[0]).toMatchObject({ layer: 'world', linkedMapId: by('Brindle Vale').id })
      expect(repo.listPins(db, by('Brindle Vale').id, null)[0]!.layer).toBe('local')
    } finally {
      removeDir(dir)
    }
  })

  it('a loop of parents in a bundle is reported, not saved', () => {
    const dir = makeTempDir()
    try {
      const svg = '<svg xmlns="http://www.w3.org/2000/svg" width="100" height="100"></svg>'
      const { bundle } = normalizeBundle({
        format: 'realmforge',
        version: 1,
        maps: [
          { name: 'A', parent: 'B', image: { svg } },
          { name: 'B', parent: 'A', image: { svg } }
        ]
      })
      const res = applyBundle(db, dir, null, bundle)
      expect(res.warnings.join(' ')).toMatch(/Map "B": A map cannot sit inside one of its own sub-maps/)
      const maps = repo.listMaps(db)
      expect(maps.find((m) => m.name === 'A')!.parentMapId).toBe(maps.find((m) => m.name === 'B')!.id)
      expect(maps.find((m) => m.name === 'B')!.parentMapId).toBeNull()
    } finally {
      removeDir(dir)
    }
  })
})

describe('migration 0019', () => {
  it('adds map layers to an existing world without changing its maps', () => {
    const old = new Database(':memory:')
    old.pragma('foreign_keys = ON')
    const all = bundledMigrations()
    runMigrations(old, all.slice(0, 19))
    old.prepare(`INSERT INTO worlds (id, name) VALUES ('w', 'W')`).run()
    old.prepare(
      `INSERT INTO maps (id, world_id, name, kind, image_path, width, height) VALUES ('m', 'w', 'Old map', 'image', 'maps/m.png', 100, 80)`
    ).run()
    old.prepare(`INSERT INTO map_pins (id, map_id, x, y) VALUES ('p', 'm', 1, 2)`).run()
    expect(runMigrations(old, all)).toEqual(['0019_map_layers', '0020_marker_versions', '0021_map_floors', '0022_map_media', '0023_wall_vision'])
    const db = drizzle(old, { schema })
    expect(repo.getMap(db, 'm')).toMatchObject({ layer: null, footprint: null, layerZoom: 2 })
    expect(repo.getPin(db, 'p')).toMatchObject({ layer: null })
    old.close()
  })
})
