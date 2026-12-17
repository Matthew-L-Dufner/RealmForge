import Database from 'better-sqlite3'
import fs from 'node:fs'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { connection } from '../src/main/db/client'
import { bundledMigrations, runMigrations } from '../src/main/db/migrate'
import * as repo from '../src/main/db/repo'
import { importMapFiles } from '../src/main/services/mapImporter'
import { sanitizeFolderName, WorldManager } from '../src/main/services/worldManager'
import { fakePng, makeTempDir, removeDir } from './helpers'

let root: string
let manager: WorldManager

beforeEach(() => {
  root = makeTempDir()
  manager = new WorldManager(path.join(root, 'state'))
})
afterEach(() => {
  manager.close()
  removeDir(root)
})

const map = {
  parentMapId: null,
  kind: 'image' as const,
  imagePath: 'maps/x.png',
  width: 1,
  height: 1,
  gridType: 'square' as const,
  gridVisible: true,
  gridSize: 70,
  gridOffsetX: 0,
  gridOffsetY: 0,
  gridColor: '#fff',
  gridOpacity: 0.2,
  distancePerCell: 5,
  distanceUnit: 'ft',
  vtt: null
}

describe('sanitizeFolderName', () => {
  it('strips illegal Windows characters and reserved names', () => {
    expect(sanitizeFolderName('Curse of Strahd: Part 1?')).toBe('Curse of Strahd Part 1')
    expect(sanitizeFolderName('  trailing dots... ')).toBe('trailing dots')
    expect(sanitizeFolderName('CON')).toBe('World')
    expect(sanitizeFolderName('***')).toBe('World')
  })
})

describe('WorldManager', () => {
  it('creates a self-contained world folder and opens the hub', () => {
    const s = manager.createWorld(root, 'Forgotten Realms')
    const dir = path.join(root, 'Forgotten Realms')
    expect(s.world).toMatchObject({ dir, name: 'Forgotten Realms' })
    expect(s.campaigns).toEqual([])
    expect(s.activeCampaignId).toBeNull()
    for (const f of ['world.db', 'maps', 'tokens', 'handouts']) expect(fs.existsSync(path.join(dir, f))).toBe(true)
    expect(manager.listRecent()[0]).toMatchObject({ dir, name: 'Forgotten Realms', lastCampaignId: null })
    expect(() => manager.createWorld(root, 'Forgotten Realms')).toThrow(/already exists/)
  })

  it('quick-starts a campaign inside a new world of the same name', () => {
    const s = manager.quickStartCampaign(root, 'Lost Mine')
    expect(s.world.name).toBe('Lost Mine')
    expect(s.campaigns).toHaveLength(1)
    expect(s.activeCampaignId).toBe(s.campaigns[0]!.id)
    expect(s.campaigns[0]!.lastOpenedAt).not.toBeNull()
    expect(manager.listRecent()[0]).toMatchObject({ lastCampaignName: 'Lost Mine' })
  })

  it('holds multiple campaigns in one world and shares world maps', () => {
    const s = manager.createWorld(root, 'Eberron')
    const a = manager.createCampaign({ name: 'Rising from the Last War' })
    const b = manager.createCampaign({ name: 'Forge of War' })
    const m = repo.insertMap(connection.db, { ...map, name: 'Khorvaire' })

    manager.openCampaign(a.id)
    repo.createPin(connection.db, { mapId: m.id, x: 0, y: 0, campaignId: a.id, title: 'A only' })
    repo.createPin(connection.db, { mapId: m.id, x: 0, y: 0, title: 'Sharn' })
    expect(repo.listPins(connection.db, m.id, manager.activeCampaignId).map((p) => p.title)).toEqual(['A only', 'Sharn'])

    const sb = manager.openCampaign(b.id)
    expect(sb.activeCampaignId).toBe(b.id)
    expect(sb.campaigns[0]!.id).toBe(b.id) // most recently opened first
    expect(repo.listMaps(connection.db).map((x) => x.name)).toEqual(['Khorvaire'])
    expect(repo.listPins(connection.db, m.id, manager.activeCampaignId).map((p) => p.title)).toEqual(['Sharn'])

    expect(manager.leaveCampaign().activeCampaignId).toBeNull()
    expect(manager.listRecent()[0]).toMatchObject({ dir: s.world.dir, lastCampaignId: b.id })

    const after = manager.deleteCampaign(b.id)
    expect(after.campaigns.map((c) => c.id)).toEqual([a.id])
    expect(manager.listRecent()[0]!.lastCampaignId).toBeNull()
  })

  it('switches worlds cleanly (closes previous connection)', () => {
    const a = manager.createWorld(root, 'Alpha')
    const m = repo.insertMap(connection.db, { ...map, name: 'A-map' })
    manager.createWorld(root, 'Beta')
    expect(repo.listMaps(connection.db)).toEqual([])
    const reopened = manager.open(a.world.dir)
    expect(reopened.world.id).toBe(a.world.id)
    expect(reopened.activeCampaignId).toBeNull()
    expect(repo.listMaps(connection.db).map((x) => x.id)).toEqual([m.id])
    expect(manager.listRecent().map((r) => r.name)).toEqual(['Alpha', 'Beta'])
  })

  it('updates the world and backs up the database', async () => {
    manager.createWorld(root, 'Gamma')
    expect(manager.updateWorld({ name: 'Gamma Prime' }).name).toBe('Gamma Prime')
    expect(() => manager.updateWorld({ name: ' ' })).toThrow(/required/)
    expect(fs.existsSync((await manager.backup()).file)).toBe(true)
  })

  it('refuses folders without a world database', () => {
    expect(() => manager.open(root)).toThrow(/world\.db/)
  })

  it('opens Phase 1 campaign folders as worlds', () => {
    const dir = path.join(root, 'Old')
    fs.mkdirSync(dir)
    const legacy = new Database(path.join(dir, 'campaign.db'))
    runMigrations(legacy, bundledMigrations().slice(0, 1))
    legacy.exec("INSERT INTO campaigns (id, name, description, created_at, updated_at) VALUES ('c1', 'Old Campaign', '', 1, 1)")
    legacy.close()
    fs.mkdirSync(path.join(root, 'state'), { recursive: true })
    fs.writeFileSync(
      path.join(root, 'state', 'recent-campaigns.json'),
      JSON.stringify([{ name: 'Old Campaign', dir, lastOpenedAt: 5 }])
    )
    expect(manager.listRecent()).toMatchObject([{ name: 'Old Campaign', dir, lastCampaignId: null }])

    const s = manager.open(dir)
    expect(fs.existsSync(path.join(dir, 'world.db'))).toBe(true)
    expect(fs.existsSync(path.join(dir, 'campaign.db'))).toBe(false)
    expect(s.world.name).toBe('Old Campaign')
    expect(s.campaigns.map((c) => c.name)).toEqual(['Old Campaign'])
  })

  it('imports image and VTT maps into the world', () => {
    const { world } = manager.createWorld(root, 'Delta')
    const png = path.join(root, 'Town Square.png')
    fs.writeFileSync(png, fakePng(1200, 800))
    const vtt = path.join(root, 'Dungeon.dd2vtt')
    fs.writeFileSync(
      vtt,
      JSON.stringify({
        format: 0.3,
        resolution: { map_origin: { x: 0, y: 0 }, map_size: { x: 4, y: 3 }, pixels_per_grid: 256 },
        line_of_sight: [[{ x: 0, y: 0 }, { x: 4, y: 0 }]],
        portals: [],
        lights: [],
        image: fakePng(1024, 768).toString('base64')
      })
    )
    const bad = path.join(root, 'notes.txt')
    fs.writeFileSync(bad, 'hello')

    const res = importMapFiles(world.dir, connection.db, [png, vtt, bad])
    expect(res.errors).toEqual([{ file: 'notes.txt', message: 'Unsupported file type ".txt"' }])
    expect(res.imported.map((m) => [m.name, m.kind, m.width, m.height, m.gridSize, m.worldId])).toEqual([
      ['Town Square', 'image', 1200, 800, 70, world.id],
      ['Dungeon', 'vtt', 1024, 768, 256, world.id]
    ])
    expect(res.imported[1]!.vtt!.walls).toEqual([{ points: [0, 0, 1024, 0] }])
    for (const m of res.imported) expect(fs.existsSync(path.join(world.dir, ...m.imagePath.split('/')))).toBe(true)
  })
})
