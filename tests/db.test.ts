import Database from 'better-sqlite3'
import { drizzle } from 'drizzle-orm/better-sqlite3'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import type { WorldDb } from '../src/main/db/client'
import { bundledMigrations, runMigrations } from '../src/main/db/migrate'
import * as repo from '../src/main/db/repo'
import * as schema from '../src/main/db/schema'

let sqlite: Database.Database
let db: WorldDb
let campaignId: string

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
  repo.ensureWorldRow(db, 'Forgotten Realms')
  campaignId = repo.createCampaign(db, { name: 'Lost Mine' }).id
})
afterEach(() => sqlite.close())

describe('migrations', () => {
  it('bundles drizzle migrations and is idempotent', () => {
    expect(bundledMigrations().map((m) => m.name)).toEqual(['0000_init', '0001_worlds', '0002_phase2_codex', '0003_phase3_combat_loot', '0004_phase4_table', '0005_phase5_shops', '0006_phase6_tracker', '0007_timeline_saves', '0008_saves_portability', '0009_phase9_spellcasting', '0010_phase10_party_knowledge', '0011_phase12_xp_shares', '0012_phase14_lore_reactions', '0013_phase15_house_rules', '0014_phase16_variant_rules', '0015_phase17_species_overlays', '0016_phase18_gathering', '0017_phase19_world_calendar', '0018_phase20_crafting', '0019_map_layers', '0020_marker_versions', '0021_map_floors', '0022_map_media', '0023_wall_vision'])
    expect(runMigrations(sqlite)).toEqual([])
    const tables = (sqlite.prepare("SELECT name FROM sqlite_master WHERE type='table'").all() as { name: string }[]).map(
      (t) => t.name
    )
    expect(tables).toEqual(expect.arrayContaining(['worlds', 'campaigns', 'maps', 'map_pins', 'map_zones']))
  })

  it('upgrades a Phase 1 database: its campaign becomes the world and first campaign', () => {
    const legacy = new Database(':memory:')
    legacy.pragma('foreign_keys = ON')
    const [init, ...rest] = bundledMigrations()
    runMigrations(legacy, [init!])
    legacy.exec(`
      INSERT INTO campaigns (id, name, description, created_at, updated_at) VALUES ('c1', 'Old Campaign', 'desc', 1, 2);
      INSERT INTO maps (id, campaign_id, name, kind, image_path, width, height) VALUES ('m1', 'c1', 'Map', 'image', 'maps/a.png', 10, 10);
      INSERT INTO map_pins (id, map_id, x, y, linked_map_id) VALUES ('p1', 'm1', 1, 2, NULL);
    `)
    expect(runMigrations(legacy, rest)).toEqual(['0001_worlds', '0002_phase2_codex', '0003_phase3_combat_loot', '0004_phase4_table', '0005_phase5_shops', '0006_phase6_tracker', '0007_timeline_saves', '0008_saves_portability', '0009_phase9_spellcasting', '0010_phase10_party_knowledge', '0011_phase12_xp_shares', '0012_phase14_lore_reactions', '0013_phase15_house_rules', '0014_phase16_variant_rules', '0015_phase17_species_overlays', '0016_phase18_gathering', '0017_phase19_world_calendar', '0018_phase20_crafting', '0019_map_layers', '0020_marker_versions', '0021_map_floors', '0022_map_media', '0023_wall_vision'])
    expect(legacy.pragma('foreign_keys', { simple: true })).toBe(1)

    const ldb = drizzle(legacy, { schema })
    expect(repo.getWorldRow(ldb)).toMatchObject({ id: 'c1', name: 'Old Campaign', description: 'desc' })
    expect(repo.listCampaigns(ldb)).toMatchObject([{ id: 'c1', worldId: 'c1', name: 'Old Campaign' }])
    expect(repo.getMap(ldb, 'm1')).toMatchObject({ worldId: 'c1', name: 'Map' })
    // Existing pins become world pins, visible in every campaign
    expect(repo.listPins(ldb, 'm1', 'c1')).toMatchObject([{ id: 'p1', campaignId: null }])
    // Cascades still work after the table rebuilds
    legacy.exec("DELETE FROM maps WHERE id = 'm1'")
    expect(repo.listPins(ldb, 'm1', null)).toEqual([])
    legacy.close()
  })
})

describe('repo', () => {
  it('keeps a single world row', () => {
    const a = repo.ensureWorldRow(db, 'Other')
    expect(a.name).toBe('Forgotten Realms')
    expect(repo.updateWorldRow(db, { description: 'Sword Coast' }).description).toBe('Sword Coast')
  })

  it('CRUDs campaigns, most recently played first', () => {
    const second = repo.createCampaign(db, { name: 'Dragon Heist', description: 'Waterdeep' })
    expect(second.worldId).toBe(repo.getWorldRow(db)!.id)
    expect(() => repo.createCampaign(db, { name: '  ' })).toThrow(/required/)
    repo.touchCampaign(db, campaignId)
    expect(repo.listCampaigns(db).map((c) => c.name)).toEqual(['Lost Mine', 'Dragon Heist'])
    expect(repo.updateCampaign(db, second.id, { name: 'Dragon Heist II' }).name).toBe('Dragon Heist II')
    repo.deleteCampaign(db, second.id)
    expect(repo.listCampaigns(db).map((c) => c.id)).toEqual([campaignId])
  })

  it('scopes pins to the world or a single campaign', () => {
    const other = repo.createCampaign(db, { name: 'Other' }).id
    const m = repo.insertMap(db, baseMap)
    const worldPin = repo.createPin(db, { mapId: m.id, x: 1, y: 1, title: 'Neverwinter' })
    const minePin = repo.createPin(db, { mapId: m.id, x: 2, y: 2, title: 'Quest', campaignId })
    repo.createPin(db, { mapId: m.id, x: 3, y: 3, title: 'Not mine', campaignId: other })
    expect(repo.listPins(db, m.id, campaignId).map((p) => p.id)).toEqual([worldPin.id, minePin.id])
    expect(repo.listPins(db, m.id, null).map((p) => p.id)).toEqual([worldPin.id])
    // Deleting a campaign removes its own pins only
    repo.deleteCampaign(db, other)
    expect(repo.listPins(db, m.id, other).map((p) => p.id)).toEqual([worldPin.id])
    // Promote a campaign pin to the world
    repo.updatePin(db, minePin.id, { campaignId: null })
    expect(repo.listPins(db, m.id, null)).toHaveLength(2)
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
    expect(repo.listPins(db, m.id, campaignId)).toEqual([])
    expect(repo.listZones(db, m.id, campaignId)).toEqual([])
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
    expect(repo.listZones(db, m.id, campaignId)).toEqual([])
  })
})
