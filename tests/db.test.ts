import Database from 'better-sqlite3'
import { drizzle } from 'drizzle-orm/better-sqlite3'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import type { CampaignDb } from '../src/main/db/client'
import { bundledMigrations, runMigrations } from '../src/main/db/migrate'
import * as repo from '../src/main/db/repo'
import * as schema from '../src/main/db/schema'

let sqlite: Database.Database
let db: CampaignDb

const baseMap = {
  name: 'Phandalin',
  parentMapId: null,
  kind: 'image' as const,
  imagePath: 'maps/phandalin.png',
  width: 2000,
  height: 1500,
  gridType: 'square' as const,
  gridVisible: true,
  gridSize: 70,
  gridOffsetX: 0,
  gridOffsetY: 0,
  gridColor: '#ffffff',
  gridOpacity: 0.25,
  distancePerCell: 5,
  distanceUnit: 'ft',
  vtt: null
}

beforeEach(() => {
  sqlite = new Database(':memory:')
  sqlite.pragma('foreign_keys = ON')
  runMigrations(sqlite)
  db = drizzle(sqlite, { schema })
  repo.ensureCampaignRow(db, 'Lost Mine')
})
afterEach(() => sqlite.close())

describe('migrations', () => {
  it('bundles drizzle migrations and is idempotent', () => {
    expect(bundledMigrations().map((m) => m.name)[0]).toBe('0000_init')
    expect(runMigrations(sqlite)).toEqual([])
    const tables = (sqlite.prepare("SELECT name FROM sqlite_master WHERE type='table'").all() as { name: string }[]).map(
      (t) => t.name
    )
    expect(tables).toEqual(expect.arrayContaining(['campaigns', 'maps', 'map_pins', 'map_zones']))
  })
})

describe('repo', () => {
  it('keeps a single campaign row', () => {
    const a = repo.ensureCampaignRow(db, 'Other')
    expect(a.name).toBe('Lost Mine')
    expect(repo.updateCampaignRow(db, { description: 'Starter set' }).description).toBe('Starter set')
  })

  it('CRUDs maps with JSON VTT data', () => {
    const vtt = { format: 1, walls: [{ points: [0, 0, 10, 10] }], objectWalls: [], portals: [], lights: [] }
    const m = repo.insertMap(db, { ...baseMap, kind: 'vtt', vtt })
    expect(m.vtt).toEqual(vtt)
    expect(m.gridVisible).toBe(true)
    const m2 = repo.insertMap(db, { ...baseMap, name: 'Cragmaw' })
    expect(m2.sortOrder).toBe(1)
    expect(repo.listMaps(db).map((x) => x.name)).toEqual(['Phandalin', 'Cragmaw'])
    const updated = repo.updateMap(db, m.id, { gridSize: 64, gridType: 'hex', gridVisible: false })
    expect(updated).toMatchObject({ gridSize: 64, gridType: 'hex', gridVisible: false })
  })

  it('CRUDs pins and cascades on map delete', () => {
    const m = repo.insertMap(db, baseMap)
    const child = repo.insertMap(db, { ...baseMap, name: 'Tresendar Manor', parentMapId: m.id })
    const pin = repo.createPin(db, { mapId: m.id, x: 10, y: 20, category: 'npc', linkedMapId: child.id })
    expect(pin).toMatchObject({ title: 'New Pin', playerVisible: false, category: 'npc' })

    const moved = repo.updatePin(db, pin.id, { x: 50, y: 60, playerVisible: true, title: 'Toblen' })
    expect(moved).toMatchObject({ x: 50, y: 60, playerVisible: true, title: 'Toblen' })

    // Deleting the linked child map nulls the pin link
    repo.deleteMap(db, child.id)
    expect(repo.getPin(db, pin.id)!.linkedMapId).toBeNull()

    repo.createZone(db, { mapId: m.id, points: [0, 0, 10, 0, 10, 10] })
    repo.deleteMap(db, m.id)
    expect(repo.listPins(db, m.id)).toEqual([])
    expect(repo.listZones(db, m.id)).toEqual([])
  })

  it('re-parents sub-maps when a parent map is deleted', () => {
    const world = repo.insertMap(db, { ...baseMap, name: 'World' })
    const region = repo.insertMap(db, { ...baseMap, name: 'Region', parentMapId: world.id })
    const town = repo.insertMap(db, { ...baseMap, name: 'Town', parentMapId: region.id })
    repo.deleteMap(db, region.id)
    expect(repo.getMap(db, town.id)!.parentMapId).toBe(world.id)
  })

  it('CRUDs zones with polygon points', () => {
    const m = repo.insertMap(db, baseMap)
    const z = repo.createZone(db, { mapId: m.id, points: [0, 0, 100, 0, 100, 100], name: 'Goblin Woods' })
    expect(z.points).toEqual([0, 0, 100, 0, 100, 100])
    expect(repo.updateZone(db, z.id, { playerVisible: true }).playerVisible).toBe(true)
    repo.deleteZone(db, z.id)
    expect(repo.listZones(db, m.id)).toEqual([])
  })
})
