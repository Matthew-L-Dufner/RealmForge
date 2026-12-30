import Database from 'better-sqlite3'
import { drizzle } from 'drizzle-orm/better-sqlite3'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import type { WorldDb } from '../src/main/db/client'
import { bundledMigrations, runMigrations } from '../src/main/db/migrate'
import * as repo from '../src/main/db/repo'
import * as schema from '../src/main/db/schema'
import { emptyCoins } from '../src/shared/domain'
import { blankCombatant } from '../src/renderer/lib/encounter'

let sqlite: Database.Database
let db: WorldDb
let c1: string
let c2: string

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

describe('phase 3 migration', () => {
  it('upgrades a Phase 2 database: campaigns and characters get XP and coin defaults', () => {
    const old = new Database(':memory:')
    old.pragma('foreign_keys = ON')
    const all = bundledMigrations()
    runMigrations(old, all.slice(0, 3))
    old.exec(`
      INSERT INTO worlds (id, name) VALUES ('w', 'World');
      INSERT INTO campaigns (id, world_id, name) VALUES ('c', 'w', 'Camp');
      INSERT INTO characters (id, campaign_id, name, abilities, conditions) VALUES ('pc', 'c', 'Lia', '{}', '[]');
    `)
    expect(runMigrations(old, all)).toEqual(['0003_phase3_combat_loot', '0004_phase4_table', '0005_phase5_shops', '0006_phase6_tracker', '0007_timeline_saves', '0008_saves_portability', '0009_phase9_spellcasting', '0010_phase10_party_knowledge', '0011_phase12_xp_shares', '0012_phase14_lore_reactions', '0013_phase15_house_rules', '0014_phase16_variant_rules', '0015_phase17_species_overlays', '0016_phase18_gathering', '0017_phase19_world_calendar', '0018_phase20_crafting', '0019_map_layers', '0020_marker_versions', '0021_map_floors', '0022_map_media', '0023_wall_vision'])
    const odb = drizzle(old, { schema })
    expect(repo.getCampaign(odb, 'c')).toMatchObject({ xpMode: 'xp', stashCoins: emptyCoins() })
    expect(repo.getCharacter(odb, 'pc')).toMatchObject({ xp: 0, coins: emptyCoins() })
    old.close()
  })
})

describe('encounters', () => {
  it('are campaign content, index creature links and cascade with the campaign', () => {
    const goblin = repo.createCreature(db, { kind: 'monster', name: 'Goblin' })
    const e = repo.createEncounter(db, c1, {
      name: ' Cragmaw ambush ',
      combatants: [blankCombatant({ name: 'Goblin 1', kind: 'creature', refId: goblin.id })]
    })
    expect(e).toMatchObject({ name: 'Cragmaw ambush', status: 'planned', rules: '2024', round: 0, xpAwarded: false })
    expect(repo.listEncounters(db, c2)).toEqual([])
    expect(repo.listBacklinks(db, { kind: 'creature', id: goblin.id }, c1)).toEqual([{ kind: 'encounter', id: e.id }])
    expect(repo.listBacklinks(db, { kind: 'creature', id: goblin.id }, c2)).toEqual([])

    const u = repo.updateEncounter(db, e.id, { status: 'running', round: 2, combatants: [] })
    expect(u).toMatchObject({ status: 'running', round: 2, combatants: [] })
    expect(repo.listBacklinks(db, { kind: 'creature', id: goblin.id }, c1)).toEqual([])

    const m = repo.insertMap(db, {
      name: 'M', parentMapId: null, kind: 'image', imagePath: 'maps/m.png', width: 1, height: 1, gridType: 'square', gridVisible: true,
      gridSize: 70, gridOffsetX: 0, gridOffsetY: 0, gridColor: '#fff', gridOpacity: 0.2, distancePerCell: 5, distanceUnit: 'ft', vtt: null
    })
    const pin = repo.createPin(db, { mapId: m.id, x: 0, y: 0, entityKind: 'encounter', entityId: e.id })
    repo.deleteCampaign(db, c1)
    expect(repo.getEncounter(db, e.id)).toBeUndefined()
    expect(repo.listPins(db, m.id, null).find((p) => p.id === pin.id)).toMatchObject({ entityKind: null, entityId: null })
  })
})

describe('random tables', () => {
  it('are world content; deleting one unlinks encounter zones', () => {
    const t = repo.createRandomTable(db, { name: 'Forest encounters', folder: 'Encounters', entries: [{ id: 'a', weight: 2, text: 'Wolves' }] })
    expect(t).toMatchObject({ name: 'Forest encounters', dice: '', folder: 'Encounters' })
    expect(repo.updateRandomTable(db, t.id, { dice: '1d6' }).dice).toBe('1d6')
    const m = repo.insertMap(db, {
      name: 'M', parentMapId: null, kind: 'image', imagePath: 'maps/m.png', width: 1, height: 1, gridType: 'square', gridVisible: true,
      gridSize: 70, gridOffsetX: 0, gridOffsetY: 0, gridColor: '#fff', gridOpacity: 0.2, distancePerCell: 5, distanceUnit: 'ft', vtt: null
    })
    const z = repo.createZone(db, { mapId: m.id, points: [0, 0, 1, 0, 1, 1], randomTableId: t.id })
    repo.deleteRandomTable(db, t.id)
    expect(repo.listRandomTables(db)).toEqual([])
    expect(repo.listZones(db, m.id, null).find((x) => x.id === z.id)?.randomTableId).toBeNull()
  })
})

describe('loot & XP', () => {
  it('moves items between the stash and characters; deleting a PC returns its items to the stash', () => {
    const pc = repo.createCharacter(db, c1, { name: 'Lia' })
    const item = repo.createLootItem(db, c1, { name: 'Ring of Protection', valueGp: 3500, requiresAttunement: true })
    expect(item).toMatchObject({ qty: 1, ownerId: null, attuned: false })
    repo.updateLootItem(db, item.id, { ownerId: pc.id, attuned: true })
    expect(repo.listLootItems(db, c2)).toEqual([])
    repo.deleteCharacter(db, pc.id)
    expect(repo.getLootItem(db, item.id)).toMatchObject({ ownerId: null })
    repo.deleteLootItem(db, item.id)
    expect(repo.listLootItems(db, c1)).toEqual([])
  })

  it('stores campaign coins and XP mode', () => {
    const coins = { ...emptyCoins(), gp: 120, sp: 3 }
    expect(repo.updateCampaign(db, c1, { xpMode: 'milestone', stashCoins: coins })).toMatchObject({ xpMode: 'milestone', stashCoins: coins })
    expect(repo.updateCharacter(db, repo.createCharacter(db, c1, { name: 'A' }).id, { coins }).coins).toEqual(coins)
  })

  it('splits awards between recipients and can undo them', () => {
    const a = repo.createCharacter(db, c1, { name: 'A' })
    const b = repo.createCharacter(db, c1, { name: 'B', xp: 100 })
    const other = repo.createCharacter(db, c2, { name: 'Elsewhere' })
    const enc = repo.createEncounter(db, c1, { name: 'Fight' })
    const res = repo.awardXp(db, c1, { amount: 301, reason: ' Goblins ', recipientIds: [a.id, b.id, other.id, a.id], encounterId: enc.id })
    expect(res.award).toMatchObject({ amount: 301, each: 150, reason: 'Goblins', recipientIds: [a.id, b.id] })
    expect(res.characters.map((c) => c.xp)).toEqual([150, 250])
    expect(repo.getEncounter(db, enc.id)!.xpAwarded).toBe(true)
    expect(repo.listXpAwards(db, c1)).toHaveLength(1)
    expect(() => repo.awardXp(db, c1, { amount: 10, reason: '', recipientIds: [other.id] })).toThrow(/at least one/)

    const back = repo.undoXpAward(db, res.award.id)
    expect(back.map((c) => c.xp)).toEqual([0, 100])
    expect(repo.listXpAwards(db, c1)).toEqual([])
    expect(repo.getEncounter(db, enc.id)!.xpAwarded).toBe(false)
  })
})
