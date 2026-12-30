import Database from 'better-sqlite3'
import { drizzle } from 'drizzle-orm/better-sqlite3'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import type { WorldDb } from '../src/main/db/client'
import { bundledMigrations, runMigrations } from '../src/main/db/migrate'
import * as repo from '../src/main/db/repo'
import * as schema from '../src/main/db/schema'
import type { RichDoc } from '../src/shared/richtext'
import { emptyStatBlock } from '../src/shared/statblock'

let sqlite: Database.Database
let db: WorldDb
let c1: string
let c2: string

const link = (kind: string, id: string, label = 'x'): RichDoc => ({
  type: 'doc',
  content: [{ type: 'paragraph', content: [{ type: 'text', text: 'See ' }, { type: 'wikiLink', attrs: { kind, id, label } }] }]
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

describe('wiki pages', () => {
  it('creates, updates and lists pages with type data', () => {
    const p = repo.createWikiPage(db, { type: 'location', title: '  Phandalin ', data: { fields: { kind: 'Town' } } })
    expect(p).toMatchObject({ title: 'Phandalin', type: 'location', parentId: null, tags: [], content: null })
    const u = repo.updateWikiPage(db, p.id, { data: { fields: { kind: 'Town', region: 'Sword Coast' } }, tags: ['town'] })
    expect(u.data.fields.region).toBe('Sword Coast')
    expect(u.tags).toEqual(['town'])
    expect(repo.listWikiPages(db).map((x) => x.title)).toEqual(['Phandalin'])
  })

  it('nests pages, prevents cycles and re-parents children on delete', () => {
    const city = repo.createWikiPage(db, { type: 'location', title: 'Neverwinter' })
    const district = repo.createWikiPage(db, { type: 'location', title: 'Blacklake', parentId: city.id })
    const inn = repo.createWikiPage(db, { type: 'location', title: 'Inn', parentId: district.id })
    expect(() => repo.updateWikiPage(db, city.id, { parentId: inn.id })).toThrow(/inside itself/)
    repo.deleteWikiPage(db, district.id)
    expect(repo.getWikiPage(db, inn.id)?.parentId).toBe(city.id)
  })
})

describe('links & backlinks', () => {
  it('indexes [[links]] on save and reports backlinks', () => {
    const town = repo.createWikiPage(db, { type: 'location', title: 'Phandalin' })
    const lore = repo.createWikiPage(db, { type: 'lore', title: 'History', content: link('wiki', town.id) })
    expect(repo.listBacklinks(db, { kind: 'wiki', id: town.id }, c1)).toEqual([{ kind: 'wiki', id: lore.id }])

    repo.updateWikiPage(db, lore.id, { content: null })
    expect(repo.listBacklinks(db, { kind: 'wiki', id: town.id }, c1)).toEqual([])
  })

  it('scopes backlinks from campaign content to that campaign', () => {
    const town = repo.createWikiPage(db, { type: 'location', title: 'Phandalin' })
    const q = repo.createQuest(db, c1, { title: 'Find Gundren', notes: link('wiki', town.id) })
    expect(repo.listBacklinks(db, { kind: 'wiki', id: town.id }, c1)).toEqual([{ kind: 'quest', id: q.id }])
    expect(repo.listBacklinks(db, { kind: 'wiki', id: town.id }, c2)).toEqual([])
  })

  it('ignores self links and duplicates', () => {
    const p = repo.createWikiPage(db, { type: 'lore', title: 'Loop' })
    const one = link('wiki', p.id)?.content ?? []
    const doc: RichDoc = { type: 'doc', content: [...one, ...one] }
    repo.updateWikiPage(db, p.id, { content: doc })
    expect(repo.listBacklinks(db, { kind: 'wiki', id: p.id }, null)).toEqual([])
  })

  it('treats a quest giver as a link to the NPC', () => {
    const npc = repo.createCreature(db, { kind: 'npc', name: 'Sildar' })
    const q = repo.createQuest(db, c1, { title: 'Escort', giverId: npc.id })
    expect(repo.listBacklinks(db, { kind: 'creature', id: npc.id }, c1)).toEqual([{ kind: 'quest', id: q.id }])
    repo.deleteCreature(db, npc.id)
    expect(repo.getQuest(db, q.id)?.giverId).toBeNull()
  })

  it('links pins to entities and unlinks them when the entity is deleted', () => {
    const world = repo.getWorldRow(db)!
    const map = repo.insertMap(db, {
      name: 'Region',
      parentMapId: null,
      kind: 'image',
      imagePath: 'maps/r.png',
      width: 10,
      height: 10,
      gridType: 'none',
      gridVisible: false,
      gridSize: 70,
      gridOffsetX: 0,
      gridOffsetY: 0,
      gridColor: '#fff',
      gridOpacity: 0.2,
      distancePerCell: 5,
      distanceUnit: 'ft',
      vtt: null
    })
    expect(map.worldId).toBe(world.id)
    const town = repo.createWikiPage(db, { type: 'location', title: 'Phandalin' })
    const pin = repo.createPin(db, { mapId: map.id, x: 1, y: 2, entityKind: 'wiki', entityId: town.id })
    const hidden = repo.createPin(db, { mapId: map.id, x: 3, y: 4, entityKind: 'wiki', entityId: town.id, campaignId: c2 })
    const found = repo.listPinsForEntity(db, { kind: 'wiki', id: town.id }, c1)
    expect(found.map((f) => [f.pin.id, f.mapName])).toEqual([[pin.id, 'Region']])
    expect(repo.listPinsForEntity(db, { kind: 'wiki', id: town.id }, c2)).toHaveLength(2)
    repo.deleteWikiPage(db, town.id)
    expect(repo.getPin(db, pin.id)).toMatchObject({ entityKind: null, entityId: null })
    expect(repo.getPin(db, hidden.id)?.entityId).toBeNull()
  })

  it('unlinks shared pins from quests of a deleted campaign', () => {
    const map = repo.insertMap(db, {
      name: 'M',
      parentMapId: null,
      kind: 'image',
      imagePath: 'maps/m.png',
      width: 1,
      height: 1,
      gridType: 'none',
      gridVisible: false,
      gridSize: 70,
      gridOffsetX: 0,
      gridOffsetY: 0,
      gridColor: '#fff',
      gridOpacity: 0.2,
      distancePerCell: 5,
      distanceUnit: 'ft',
      vtt: null
    })
    const q = repo.createQuest(db, c2, { title: 'Doomed' })
    const pin = repo.createPin(db, { mapId: map.id, x: 0, y: 0, entityKind: 'quest', entityId: q.id })
    repo.deleteCampaign(db, c2)
    expect(repo.getQuest(db, q.id)).toBeUndefined()
    expect(repo.getPin(db, pin.id)?.entityId).toBeNull()
  })
})

describe('creatures', () => {
  it('creates NPCs with default roleplay and duplicates monsters', () => {
    const npc = repo.createCreature(db, { kind: 'npc', name: 'Toblen', roleplay: { role: 'Innkeeper' } as never })
    expect(npc.roleplay).toMatchObject({ role: 'Innkeeper', status: 'alive', secrets: '' })
    expect(npc.stats).toBeNull()

    const stats = { ...emptyStatBlock(), cr: '1/4', hp: 7 }
    const gob = repo.createCreature(db, { kind: 'monster', name: 'Goblin', source: 'SRD 5.1', stats })
    const copy = repo.duplicateCreature(db, gob.id)
    expect(copy).toMatchObject({ name: 'Goblin (copy)', source: 'SRD 5.1', kind: 'monster' })
    expect(copy.stats).toEqual(stats)
    expect(copy.id).not.toBe(gob.id)

    repo.updateCreature(db, copy.id, { stats: { ...stats, hp: 12 } })
    expect(repo.getCreature(db, gob.id)?.stats?.hp).toBe(7)
    expect(repo.listCreatures(db).map((c) => c.name)).toEqual(['Goblin', 'Goblin (copy)', 'Toblen'])
  })
})

describe('quests & characters are campaign content', () => {
  it('lists only the given campaign and cascades on campaign delete', () => {
    repo.createQuest(db, c1, { title: 'A' })
    const b = repo.createQuest(db, c1, { title: 'B', status: 'rumor', stages: [{ id: 's', text: 'x', done: false, hidden: true }] })
    repo.createQuest(db, c2, { title: 'C' })
    expect(repo.listQuests(db, c1).map((q) => [q.title, q.sortOrder])).toEqual([
      ['A', 0],
      ['B', 1]
    ])
    expect(b.stages[0]).toMatchObject({ hidden: true })
    const u = repo.updateQuest(db, b.id, { status: 'completed', xp: 300 })
    expect(u).toMatchObject({ status: 'completed', xp: 300 })

    const pc = repo.createCharacter(db, c1, { name: 'Lia', hpMax: 27 })
    expect(pc).toMatchObject({ hpMax: 27, hpCurrent: 27, exhaustion: 0, inspiration: false, conditions: [] })
    expect(pc.abilities.dex).toBe(10)
    repo.updateCharacter(db, pc.id, { hpCurrent: 5, conditions: ['Prone'], inspiration: true })
    expect(repo.getCharacter(db, pc.id)).toMatchObject({ hpCurrent: 5, conditions: ['Prone'], inspiration: true })
    expect(repo.listCharacters(db, c2)).toEqual([])

    repo.deleteCampaign(db, c1)
    expect(repo.listQuests(db, c1)).toEqual([])
    expect(repo.listCharacters(db, c1)).toEqual([])
    expect(repo.listQuests(db, c2)).toHaveLength(1)
  })
})

describe('migration 0002', () => {
  it('upgrades a 0001 world database, keeping its pins', () => {
    const old = new Database(':memory:')
    old.pragma('foreign_keys = ON')
    const all = bundledMigrations()
    runMigrations(old, all.slice(0, 2))
    old.exec(`
      INSERT INTO worlds (id, name) VALUES ('w', 'W');
      INSERT INTO campaigns (id, world_id, name) VALUES ('c', 'w', 'C');
      INSERT INTO maps (id, world_id, name, kind, image_path, width, height) VALUES ('m', 'w', 'Map', 'image', 'maps/a.png', 1, 1);
      INSERT INTO map_pins (id, map_id, x, y, title) VALUES ('p', 'm', 1, 2, 'Old pin');
    `)
    expect(runMigrations(old, all)).toEqual(['0002_phase2_codex', '0003_phase3_combat_loot', '0004_phase4_table', '0005_phase5_shops', '0006_phase6_tracker', '0007_timeline_saves', '0008_saves_portability', '0009_phase9_spellcasting', '0010_phase10_party_knowledge', '0011_phase12_xp_shares', '0012_phase14_lore_reactions', '0013_phase15_house_rules', '0014_phase16_variant_rules', '0015_phase17_species_overlays', '0016_phase18_gathering', '0017_phase19_world_calendar', '0018_phase20_crafting', '0019_map_layers', '0020_marker_versions', '0021_map_floors', '0022_map_media', '0023_wall_vision'])
    const odb = drizzle(old, { schema })
    expect(repo.getPin(odb, 'p')).toMatchObject({ title: 'Old pin', entityKind: null, entityId: null })
    expect(repo.listWikiPages(odb)).toEqual([])
    old.close()
  })
})
