import fs from 'node:fs'
import path from 'node:path'
import Database from 'better-sqlite3'
import { drizzle } from 'drizzle-orm/better-sqlite3'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import type { WorldDb } from '../src/main/db/client'
import { runMigrations } from '../src/main/db/migrate'
import * as repo from '../src/main/db/repo'
import * as schema from '../src/main/db/schema'
import { applyBundle } from '../src/main/services/bundleImporter'
import { readImportFile } from '../src/main/services/importFiles'
import { importMapFiles, pairScenesWithPictures } from '../src/main/services/mapImporter'
import { parseVttFor } from '../src/main/services/vttParser'
import { foundrySceneBundle, isFoundryScene, readFoundryScene } from '../src/shared/foundryScene'
import { normalizeBundle } from '../src/shared/importBundle'
import { fakePng, makeTempDir, removeDir } from './helpers'

/**
 * A synthetic scene as Foundry VTT (v10–v12) exports it: 1000×800 with a 25 % padding on a 100-px
 * grid, so the picture's corner sits at canvas (300, 200).
 */
const scene = (over: Record<string, unknown> = {}) => ({
  name: 'Old Mill',
  width: 1000,
  height: 800,
  padding: 0.25,
  background: { src: 'worlds/valdorn/maps/Old%20Mill.webp', offsetX: 0, offsetY: 0 },
  grid: { type: 1, size: 100, distance: 5, units: 'ft' },
  tokenVision: true,
  environment: { globalLight: { enabled: false } },
  walls: [
    { c: [300, 200, 800, 200], sight: 20, door: 0, ds: 0 },
    { c: [800, 200, 800, 700], sight: 10, door: 0, ds: 0 },
    // An invisible wall only stops movement.
    { c: [300, 300, 400, 300], sight: 0, door: 0, ds: 0 },
    { c: [500, 700, 600, 700], sight: 20, door: 1, ds: 1 },
    { c: [600, 700, 700, 700], sight: 20, door: 2, ds: 2 }
  ],
  lights: [
    { x: 500, y: 400, config: { dim: 20, bright: 10, color: '#ff9900', alpha: 0.5 }, walls: true, hidden: false },
    { x: 550, y: 450, config: { dim: 30, bright: 0 }, hidden: true }
  ],
  ...over
})

describe('Foundry VTT scenes', () => {
  it('reads walls, doors and lights into the picture’s pixels', () => {
    expect(isFoundryScene(scene())).toBe(true)
    expect(isFoundryScene({ name: 'Goblin', type: 'npc' })).toBe(false)
    const s = readFoundryScene(scene())!
    expect(s).toMatchObject({ name: 'Old Mill', imageFile: 'Old Mill.webp', width: 1000, height: 800, lighting: 'dark', wallsBlockSight: true })
    expect(s.grid).toEqual({ type: 'square', size: 100, distancePerCell: 5, unit: 'ft', offsetX: 0, offsetY: 0 })
    // The two walls that meet become one line; the invisible one is left out.
    expect(s.walls.walls).toEqual([{ points: [0, 0, 500, 0, 500, 500] }])
    expect(s.walls.portals.map((d) => [d.bounds, d.closed])).toEqual([
      [[{ x: 200, y: 500 }, { x: 300, y: 500 }], false],
      [[{ x: 300, y: 500 }, { x: 400, y: 500 }], true]
    ])
    // 20 ft of dim light on a 5-ft, 100-px grid; the hidden light is left out.
    expect(s.walls.lights).toEqual([expect.objectContaining({ position: { x: 200, y: 200 }, range: 400, color: '#ff9900', shadows: true })])
    expect(s.warnings.join(' ')).toMatch(/1 wall that don’t block sight.*1 light/s)
  })

  it('reads older files (img, numeric grid, shift, sense) and global light as daylight', () => {
    const old = {
      name: 'Crypt',
      width: 500,
      height: 500,
      padding: 0,
      img: 'maps/crypt.png',
      grid: 50,
      gridDistance: 10,
      gridUnits: 'ft',
      shiftX: 10,
      shiftY: -5,
      globalLight: true,
      walls: [{ c: [0, 0, 100, 0], sense: 1, door: 0 }],
      lights: []
    }
    const s = readFoundryScene(old)!
    expect(s).toMatchObject({ imageFile: 'crypt.png', lighting: null })
    expect(s.grid).toMatchObject({ size: 50, distancePerCell: 10, offsetX: 10, offsetY: 45 })
    expect(s.walls.walls).toEqual([{ points: [10, -5, 110, -5] }])
    // Without token vision the party sees everything, as in Foundry.
    expect(readFoundryScene({ ...old, tokenVision: false })).toMatchObject({ wallsBlockSight: false, lighting: null })
  })

  it('as a bundle: the walls and grid are drawn for the scene’s size', () => {
    const { bundle, warnings } = normalizeBundle(foundrySceneBundle(readFoundryScene(scene())!))
    expect(warnings).toEqual([])
    expect(bundle.maps[0]).toMatchObject({
      name: 'Old Mill',
      image: { file: 'Old Mill.webp' },
      sceneSize: { width: 1000, height: 800 },
      lighting: 'dark',
      wallsBlockSight: true,
      grid: { type: 'square', size: 100, offsetX: 0, offsetY: 0 }
    })
    expect(bundle.maps[0]!.walls?.portals).toHaveLength(2)
    // Hand-written bundles may give walls as plain lines.
    const plain = normalizeBundle({ maps: [{ name: 'Hut', image: { file: 'hut.png' }, walls: [[0, 0, 10, 0]], lighting: 'night' }] })
    expect(plain.bundle.maps[0]).toMatchObject({ walls: { walls: [{ points: [0, 0, 10, 0] }] }, lighting: 'dark' })
  })
})

describe('Universal VTT light', () => {
  it('a dark ambient light makes the map dark; a bright one is daylight', () => {
    const vtt = (ambient: string) =>
      JSON.stringify({ format: 0.3, resolution: { pixels_per_grid: 50, map_size: { x: 10, y: 10 } }, line_of_sight: [], environment: { baked_lighting: true, ambient_light: ambient } })
    expect(parseVttFor(vtt('ff1a1a2e'), { width: 500, height: 500 }).lighting).toBe('dark')
    expect(parseVttFor(vtt('ffffffff'), { width: 500, height: 500 }).lighting).toBeNull()
  })
})

describe('importing Foundry scenes', () => {
  let sqlite: Database.Database
  let db: WorldDb
  let world: string
  let src: string

  beforeEach(() => {
    sqlite = new Database(':memory:')
    sqlite.pragma('foreign_keys = ON')
    runMigrations(sqlite)
    db = drizzle(sqlite, { schema })
    repo.ensureWorldRow(db, 'Valdorn')
    world = makeTempDir()
    src = makeTempDir()
  })
  afterEach(() => {
    sqlite.close()
    removeDir(world)
    removeDir(src)
  })

  const write = (name: string, data: string | Buffer) => {
    const file = path.join(src, name)
    fs.writeFileSync(file, data)
    return file
  }

  it('on the Maps page: the scene takes the picture it names, fitted to the picture’s size', () => {
    const json = write('fvtt-Scene-old-mill-AbC123.json', JSON.stringify(scene()))
    // The picture is half the scene's size: everything is scaled by ½.
    const pic = write('Old Mill.webp', fakePng(500, 400))
    const other = write('Docks.png', fakePng(64, 64))
    const res = importMapFiles(world, db, [json, pic, other])
    expect(res.errors).toEqual([])
    const [mill, docks] = res.imported
    expect(mill).toMatchObject({ name: 'Old Mill', kind: 'vtt', width: 500, height: 400, gridSize: 50, gridVisible: true, lighting: 'dark', wallsBlockSight: true })
    expect(mill!.vtt?.walls).toEqual([{ points: [0, 0, 250, 0, 250, 250] }])
    expect(mill!.vtt?.lights[0]).toMatchObject({ position: { x: 100, y: 100 }, range: 200 })
    expect(mill!.vtt?.portals.map((d) => d.id)).toEqual(['d1', 'd2'])
    expect(docks).toMatchObject({ name: 'Docks', kind: 'image' })
  })

  it('on the Maps page: a scene without its picture, or a JSON file that isn’t a scene, says what to do', () => {
    const json = write('crypt.json', JSON.stringify(scene({ name: 'Crypt', background: { src: 'crypt.webp' } })))
    const bundle = write('notes.json', JSON.stringify({ wiki: [] }))
    const res = importMapFiles(world, db, [json, bundle])
    expect(res.imported).toEqual([])
    expect(res.errors.map((e) => e.message)).toEqual([expect.stringMatching(/Not a Foundry VTT scene/), expect.stringMatching(/picture \(crypt\.webp\)/)])
  })

  it('pairs by the named file, then by name, then the only picture', () => {
    const scenes = new Map([
      ['/a/one.json', readFoundryScene(scene({ name: 'Loft', background: { src: 'x/loft-final.png' } }))!],
      ['/a/Cellar.json', readFoundryScene(scene({ name: 'Cellar', background: { src: 'gone.png' } }))!]
    ])
    expect([...pairScenesWithPictures(['/a/one.json', '/a/Cellar.json', '/a/LOFT-final.png', '/a/cellar.jpg'], scenes)]).toEqual([
      ['/a/one.json', '/a/LOFT-final.png'],
      ['/a/Cellar.json', '/a/cellar.jpg']
    ])
    const single = new Map([['/b/s.json', readFoundryScene(scene({ background: { src: 'nothing.png' } }))!]])
    expect([...pairScenesWithPictures(['/b/s.json', '/b/whatever.png'], single)]).toEqual([['/b/s.json', '/b/whatever.png']])
  })

  it('in an import: read as a bundle with its picture, and again into a world that has the map adds walls only where it has none', () => {
    const json = write('fvtt-Scene-old-mill.json', JSON.stringify(scene()))
    write('Old Mill.webp', fakePng(500, 400))
    const file = readImportFile(json)
    if (file.kind !== 'bundle') throw new Error('bundle expected')
    expect(file.warnings[0]).toBe('Read as a Foundry VTT scene.')
    expect(file.files).toEqual(['Old Mill.webp'])
    const first = applyBundle(db, world, null, file.bundle)
    expect(first.counts.maps).toBe(1)
    const map = repo.listMaps(db)[0]!
    expect(map).toMatchObject({ width: 500, gridSize: 50, lighting: 'dark', kind: 'vtt' })
    expect(map.vtt?.walls).toEqual([{ points: [0, 0, 250, 0, 250, 250] }])

    // The same scene without its picture updates the world's map of that name: it keeps its own walls.
    fs.rmSync(path.join(src, 'Old Mill.webp'))
    const again = readImportFile(json)
    if (again.kind !== 'bundle') throw new Error('bundle expected')
    expect(again.bundle.maps[0]!.image).toBeNull()
    expect(again.warnings.join(' ')).toMatch(/Add the scene’s picture \(Old Mill\.webp\)/)
    const second = applyBundle(db, world, null, again.bundle)
    expect(second.counts.mapUpdates).toBe(1)
    expect(second.warnings.join(' ')).toMatch(/keeps its own walls/)
    // A map with no walls yet takes them, fitted to its picture.
    repo.setMapVtt(db, map.id, null)
    applyBundle(db, world, null, again.bundle)
    expect(repo.getMap(db, map.id)!.vtt?.walls).toEqual([{ points: [0, 0, 250, 0, 250, 250] }])
  })
})
