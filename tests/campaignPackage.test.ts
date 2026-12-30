import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import Database from 'better-sqlite3'
import { drizzle } from 'drizzle-orm/better-sqlite3'
import { eq } from 'drizzle-orm'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import type { WorldDb } from '../src/main/db/client'
import { bundledMigrations, runMigrations } from '../src/main/db/migrate'
import * as repo from '../src/main/db/repo'
import * as schema from '../src/main/db/schema'
import * as timeline from '../src/main/db/timeline'
import {
  buildCampaignPackage,
  duplicateCampaign,
  importCampaignPackage,
  readCampaignFile,
  remapIds,
  writeCampaignFile
} from '../src/main/services/campaignPackage'
import { listZipEntries, readZipEntry, writeZip } from '../src/main/services/zip'
import type { RichDoc } from '../src/shared/richtext'

interface World {
  dir: string
  sqlite: Database.Database
  db: WorldDb
}

const worlds: World[] = []
function makeWorld(name: string): World {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'rf-pkg-'))
  for (const f of ['maps', 'tokens', 'handouts']) fs.mkdirSync(path.join(dir, f))
  const sqlite = new Database(':memory:')
  sqlite.pragma('foreign_keys = ON')
  runMigrations(sqlite)
  const db = drizzle(sqlite, { schema })
  repo.ensureWorldRow(db, name)
  const w = { dir, sqlite, db }
  worlds.push(w)
  return w
}

const linkTo = (kind: string, id: string, label: string): RichDoc =>
  ({ type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'wikiLink', attrs: { kind, id, label } }] }] }) as RichDoc

let src: World
let campaignId: string
let ids: { [k in "map" | "parentMap" | "lonely" | "region" | "shop" | "lore" | "giver" | "villain" | "hero" | "quest" | "sword" | "save"]: string }

beforeEach(() => {
  src = makeWorld('Faerûn')
  const { db, dir } = src
  campaignId = repo.createCampaign(db, { name: 'Lost Mine' }).id
  repo.updateCampaign(db, campaignId, { gameTime: 1000, rules: '5e', stashCoins: { pp: 0, gp: 42, ep: 0, sp: 0, cp: 0 } })
  fs.writeFileSync(path.join(dir, 'maps', 'm.png'), 'MAPDATA')
  fs.writeFileSync(path.join(dir, 'maps', 'unused.png'), 'UNUSED')
  fs.writeFileSync(path.join(dir, 'tokens', 'hero.png'), 'HERO')
  const parentMap = repo.insertMap(db, {
    name: 'Sword Coast', parentMapId: null, kind: 'image', imagePath: 'maps/unused.png', width: 100, height: 100, gridType: 'square',
    gridVisible: true, gridSize: 50, gridOffsetX: 0, gridOffsetY: 0, gridColor: '#fff', gridOpacity: 0.2, distancePerCell: 5, distanceUnit: 'ft', vtt: null
  })
  const map = repo.insertMap(db, {
    name: 'Phandalin', parentMapId: parentMap.id, kind: 'image', imagePath: 'maps/m.png', width: 100, height: 100, gridType: 'square',
    gridVisible: true, gridSize: 50, gridOffsetX: 0, gridOffsetY: 0, gridColor: '#fff', gridOpacity: 0.2, distancePerCell: 5, distanceUnit: 'ft', vtt: null
  })
  const lonely = repo.insertMap(db, {
    name: 'Underdark', parentMapId: null, kind: 'image', imagePath: 'maps/unused.png', width: 100, height: 100, gridType: 'square',
    gridVisible: true, gridSize: 50, gridOffsetX: 0, gridOffsetY: 0, gridColor: '#fff', gridOpacity: 0.2, distancePerCell: 5, distanceUnit: 'ft', vtt: null
  })
  const region = repo.createWikiPage(db, { type: 'location', title: 'Phandalin' })
  const shop = repo.createWikiPage(db, { type: 'shop', title: "Barthen's Provisions", parentId: region.id })
  const lore = repo.createWikiPage(db, { type: 'lore', title: 'Unrelated lore' })
  const giver = repo.createCreature(db, { kind: 'npc', name: 'Gundren' })
  const villain = repo.createCreature(db, { kind: 'npc', name: 'Black Spider' })
  repo.updateCreature(db, giver.id, { notes: linkTo('creature', villain.id, 'Black Spider') })
  repo.createCreature(db, { kind: 'monster', name: 'Unused owlbear' })

  const hero = repo.createCharacter(db, campaignId, { name: 'Sildar' })
  db.update(schema.characters).set({ portraitPath: 'tokens/hero.png' }).where(eq(schema.characters.id, hero.id)).run()
  const quest = repo.createQuest(db, campaignId, { title: 'Find Cragmaw', giverId: giver.id, notes: linkTo('character', hero.id, 'Sildar') })
  const sword = repo.createLootItem(db, campaignId, { name: 'Sword', ownerId: hero.id })
  repo.getShopState(db, campaignId, shop.id)
  repo.updateShopState(db, campaignId, shop.id, { attitudePct: 120 }, 1000)
  repo.createPin(db, { mapId: map.id, x: 1, y: 1, category: 'quest', title: 'Camp', campaignId, entityKind: 'quest', entityId: quest.id } as never)
  repo.createPin(db, { mapId: map.id, x: 2, y: 2, category: 'shop', title: 'Shop', campaignId: null, entityKind: 'wiki', entityId: shop.id } as never)
  repo.createPin(db, { mapId: lonely.id, x: 2, y: 2, category: 'location', title: 'Elsewhere', campaignId: null })
  repo.updateMapState(db, campaignId, map.id, { partyX: 5, partyY: 5 })
  const session = repo.createSession(db, campaignId, { title: 'Session 1' })
  repo.addSessionLog(db, { sessionId: session.id, kind: 'note', text: 'Goblin ambush' })
  const save = timeline.saveCampaign(db, campaignId, 'Before the cave')
  timeline.recordCheckpoint(db, campaignId, 900)
  ids = { map: map.id, parentMap: parentMap.id, lonely: lonely.id, region: region.id, shop: shop.id, lore: lore.id, giver: giver.id, villain: villain.id, hero: hero.id, quest: quest.id, sword: sword.id, save: save.id }
})

afterEach(() => {
  for (const w of worlds.splice(0)) {
    w.sqlite.close()
    fs.rmSync(w.dir, { recursive: true, force: true })
  }
})

describe('zip', () => {
  it('round-trips stored and deflated entries', () => {
    const file = path.join(src.dir, 'a.zip')
    writeZip(file, [
      { name: 'a.json', data: Buffer.from('{"hello":"wörld"}') },
      { name: 'files/maps/m.png', file: path.join(src.dir, 'maps', 'm.png'), store: true }
    ])
    const buf = fs.readFileSync(file)
    expect(listZipEntries(buf)).toEqual(['a.json', 'files/maps/m.png'])
    expect(readZipEntry(buf, 'a.json')!.toString()).toBe('{"hello":"wörld"}')
    expect(readZipEntry(buf, 'files/maps/m.png')!.toString()).toBe('MAPDATA')
    expect(readZipEntry(buf, 'nope')).toBeNull()
  })
})

describe('remapIds', () => {
  it('replaces exact matches anywhere, leaving keys and partial matches alone', () => {
    const m = new Map([['a', 'b']])
    expect(remapIds({ a: 'a', list: ['a', 'ab', { id: 'a' }], n: 1 }, m)).toEqual({ a: 'b', list: ['b', 'ab', { id: 'b' }], n: 1 })
  })
})

describe('duplicate and branch', () => {
  it('duplicates a campaign with new ids everywhere, sharing world content', () => {
    const copy = duplicateCampaign(src.db, src.dir, campaignId, { name: 'Lost Mine' })
    expect(copy.name).toBe('Lost Mine (2)')
    expect(copy).toMatchObject({ gameTime: 1000, rules: '5e', stashCoins: { gp: 42 } })
    const [q] = repo.listQuests(src.db, copy.id)
    const [c] = repo.listCharacters(src.db, copy.id)
    expect(q!.id).not.toBe(ids.quest)
    expect(c!.id).not.toBe(ids.hero)
    expect(q!.giverId).toBe(ids.giver)
    // Rich-text links and owners point at the copy's own rows.
    expect(JSON.stringify(q!.notes)).toContain(c!.id)
    expect(repo.listLootItems(src.db, copy.id)[0]!.ownerId).toBe(c!.id)
    expect(repo.listBacklinks(src.db, { kind: 'character', id: c!.id }, copy.id).length).toBe(1)
    // The portrait is a separate file, so deleting one campaign's character keeps the other's.
    expect(c!.portraitPath).not.toBe('tokens/hero.png')
    expect(fs.readFileSync(path.join(src.dir, ...c!.portraitPath!.split('/')), 'utf8')).toBe('HERO')
    expect(repo.listPins(src.db, ids.map, copy.id).filter((p) => p.campaignId === copy.id)[0]!.entityId).toBe(q!.id)
    expect(repo.getShopState(src.db, copy.id, ids.shop).attitudePct).toBe(120)
    expect(repo.listSessions(src.db, copy.id)).toHaveLength(1)
    expect(timeline.listSaves(src.db, copy.id).map((s) => s.name)).toEqual(['Before the cave'])
    expect(timeline.listCheckpointTimes(src.db, copy.id)).toEqual([900])
    // No world rows were duplicated and the original is untouched.
    expect(repo.listMaps(src.db)).toHaveLength(3)
    expect(repo.listCreatures(src.db)).toHaveLength(3)
    repo.deleteCampaign(src.db, copy.id)
    expect(repo.listQuests(src.db, campaignId)).toHaveLength(1)
    expect(repo.listLootItems(src.db, campaignId)[0]!.ownerId).toBe(ids.hero)
  })

  it('branches from a saved state without its history', () => {
    repo.createQuest(src.db, campaignId, { title: 'Later quest' })
    repo.updateCampaign(src.db, campaignId, { gameTime: 5000 })
    const branch = duplicateCampaign(src.db, src.dir, campaignId, { name: 'What if', fromSaveId: ids.save })
    expect(branch.gameTime).toBe(1000)
    expect(repo.listQuests(src.db, branch.id).map((q) => q.title)).toEqual(['Find Cragmaw'])
    expect(timeline.listSaves(src.db, branch.id)).toEqual([])
    expect(timeline.listCheckpointTimes(src.db, branch.id)).toEqual([])
    expect(() => duplicateCampaign(src.db, src.dir, campaignId, { name: 'x', fromSaveId: 'nope' })).toThrow(/no longer exists/)
  })
})

describe('campaign files', () => {
  it('exports what the campaign uses and imports it into another world', () => {
    const file = path.join(src.dir, 'lost-mine.rfcampaign')
    const pkg = buildCampaignPackage(src.db, src.dir, campaignId)
    expect(pkg.world.maps.map((m) => m.name).sort()).toEqual(['Phandalin', 'Sword Coast'])
    expect(pkg.world.wiki.map((w) => w.title).sort()).toEqual(["Barthen's Provisions", 'Phandalin'])
    // The villain comes along through the quest giver's notes.
    expect(pkg.world.creatures.map((c) => c.name).sort()).toEqual(['Black Spider', 'Gundren'])
    writeCampaignFile(pkg, file, src.dir)

    const dest = makeWorld('Eberron')
    const read = readCampaignFile(file)
    expect(read.manifest).toMatchObject({ format: 'realmforge-campaign', campaign: { name: 'Lost Mine' }, checkpoints: [900] })
    const imported = importCampaignPackage(dest.db, dest.dir, read)
    expect(imported).toMatchObject({ name: 'Lost Mine', gameTime: 1000, rules: '5e', worldId: repo.getWorldRow(dest.db)!.id })
    expect(repo.listMaps(dest.db).map((m) => m.name).sort()).toEqual(['Phandalin', 'Sword Coast'])
    expect(fs.readFileSync(path.join(dest.dir, 'maps', 'm.png'), 'utf8')).toBe('MAPDATA')
    expect(repo.listPins(dest.db, ids.map, imported.id).map((p) => p.title).sort()).toEqual(['Camp', 'Shop'])
    expect(repo.listQuests(dest.db, imported.id)[0]!.giverId).toBe(ids.giver)
    expect(repo.getMapState(dest.db, imported.id, ids.map)).toMatchObject({ partyX: 5, partyY: 5 })
    expect(repo.listBacklinks(dest.db, { kind: 'creature', id: ids.villain }, null)).toHaveLength(1)
    expect(timeline.listSaves(dest.db, imported.id)).toHaveLength(1)
    expect(repo.listSessionLog(dest.db, repo.listSessions(dest.db, imported.id)[0]!.id)[0]!.text).toBe('Goblin ambush')
    // Restoring the imported save works in the new world.
    const save = timeline.listSaves(dest.db, imported.id)[0]!
    expect(timeline.restoreSave(dest.db, imported.id, save.id, null).gameTime).toBe(1000)

    // Importing twice gives two campaigns; world rows aren't duplicated.
    const again = importCampaignPackage(dest.db, dest.dir, read)
    expect(again.name).toBe('Lost Mine (2)')
    expect(repo.listMaps(dest.db)).toHaveLength(2)
    expect(repo.listQuests(dest.db, again.id)[0]!.id).not.toBe(repo.listQuests(dest.db, imported.id)[0]!.id)
  })

  it('counts maps whose shared pins point at the campaign as used', () => {
    repo.createPin(src.db, { mapId: ids.lonely, x: 5, y: 5, category: 'quest', title: 'Hideout', campaignId: null, entityKind: 'quest', entityId: ids.quest })
    const pkg = buildCampaignPackage(src.db, src.dir, campaignId)
    expect(pkg.world.maps.map((m) => m.name).sort()).toEqual(['Phandalin', 'Sword Coast', 'Underdark'])
    const dest = makeWorld('Eberron')
    const imported = importCampaignPackage(dest.db, dest.dir, pkg)
    // The shared pin now points at the imported quest.
    const pin = repo.listPins(dest.db, ids.lonely, null).find((p) => p.title === 'Hideout')!
    expect(pin.entityId).toBe(repo.listQuests(dest.db, imported.id)[0]!.id)
  })

  it('carries a whole building when the campaign uses one of its floors', () => {
    const cellar = repo.insertMap(src.db, {
      name: 'Underdark cellar', parentMapId: null, kind: 'image', imagePath: 'maps/cellar.png', width: 10, height: 10, gridType: 'square',
      gridVisible: true, gridSize: 70, gridOffsetX: 0, gridOffsetY: 0, gridColor: '#fff', gridOpacity: 0.25, distancePerCell: 5, distanceUnit: 'ft', vtt: null
    })
    fs.writeFileSync(path.join(src.dir, 'maps', 'cellar.png'), 'IMG')
    // The lonely map's floor below is the used map's building: the lonely map comes along too.
    repo.changeFloor(src.db, ids.lonely, { op: 'join', mainId: cellar.id, floor: 1 })
    repo.changeFloor(src.db, ids.map, { op: 'join', mainId: cellar.id, floor: 2 })
    const pkg = buildCampaignPackage(src.db, src.dir, campaignId)
    // Phandalin now sits where the building does (no parent), so Sword Coast is no longer needed.
    expect(pkg.world.maps.map((m) => m.name).sort()).toEqual(['Phandalin', 'Underdark', 'Underdark cellar'])
    const dest = makeWorld('Eberron')
    importCampaignPackage(dest.db, dest.dir, pkg)
    expect(repo.getMap(dest.db, ids.map)).toMatchObject({ floor: 2, floorOf: cellar.id })
  })

  it('can include the whole world', () => {
    const pkg = buildCampaignPackage(src.db, src.dir, campaignId, { wholeWorld: true })
    expect(pkg.world.maps).toHaveLength(3)
    expect(pkg.world.wiki).toHaveLength(3)
    expect(pkg.world.creatures).toHaveLength(3)
    expect(pkg.manifest.wholeWorld).toBe(true)
  })

  it('rejects files that are not campaign files or come from a newer version', () => {
    const bad = path.join(src.dir, 'bad.rfcampaign')
    writeZip(bad, [{ name: 'manifest.json', data: Buffer.from('{"format":"other"}') }])
    expect(() => readCampaignFile(bad)).toThrow(/Not a RealmForge campaign file/)
    writeZip(bad, [{ name: 'manifest.json', data: Buffer.from('{"format":"realmforge-campaign","version":99}') }])
    expect(() => readCampaignFile(bad)).toThrow(/newer version/)
    fs.writeFileSync(bad, 'not a zip')
    expect(() => readCampaignFile(bad)).toThrow(/Not a valid/)
  })
})

describe('autosaves', () => {
  it('keeps the newest MAX_AUTOSAVES and never prunes manual saves', () => {
    for (let i = 0; i < timeline.MAX_AUTOSAVES + 3; i++) timeline.autoSave(src.db, campaignId, `Auto ${i}`)
    const saves = timeline.listSaves(src.db, campaignId)
    expect(saves.filter((s) => s.kind === 'auto')).toHaveLength(timeline.MAX_AUTOSAVES)
    expect(saves.filter((s) => s.kind === 'manual').map((s) => s.name)).toEqual(['Before the cave'])
    // Naming an autosave keeps it.
    const kept = saves.find((s) => s.kind === 'auto')!
    timeline.renameSave(src.db, campaignId, kept.id, 'Keep this')
    timeline.autoSave(src.db, campaignId, 'One more')
    expect(timeline.listSaves(src.db, campaignId).find((s) => s.id === kept.id)).toMatchObject({ kind: 'manual', name: 'Keep this' })
  })

  it('reverting without saving still leaves an autosave', () => {
    timeline.recordCheckpoint(src.db, campaignId, 1000)
    repo.updateCampaign(src.db, campaignId, { gameTime: 2000 })
    timeline.revertCampaign(src.db, campaignId, 1000, null)
    expect(timeline.listSaves(src.db, campaignId).find((s) => s.kind === 'auto')).toMatchObject({ name: 'Before revert', gameTime: 2000 })
  })
})

describe('migration 0008', () => {
  it('adds the save kind with manual as the default', () => {
    const old = new Database(':memory:')
    old.pragma('foreign_keys = ON')
    const all = bundledMigrations()
    runMigrations(old, all.slice(0, 8))
    old.prepare(`INSERT INTO worlds (id, name) VALUES ('w', 'W')`).run()
    old.prepare(`INSERT INTO campaigns (id, world_id, name) VALUES ('c', 'w', 'Old')`).run()
    old.prepare(`INSERT INTO campaign_saves (id, campaign_id, name, data, size) VALUES ('s', 'c', 'Old save', x'00', 1)`).run()
    expect(runMigrations(old, all)).toEqual(['0008_saves_portability', '0009_phase9_spellcasting', '0010_phase10_party_knowledge', '0011_phase12_xp_shares', '0012_phase14_lore_reactions', '0013_phase15_house_rules', '0014_phase16_variant_rules', '0015_phase17_species_overlays', '0016_phase18_gathering', '0017_phase19_world_calendar', '0018_phase20_crafting', '0019_map_layers', '0020_marker_versions', '0021_map_floors', '0022_map_media', '0023_wall_vision'])
    expect(old.prepare(`SELECT kind FROM campaign_saves`).get()).toEqual({ kind: 'manual' })
    old.close()
  })
})
