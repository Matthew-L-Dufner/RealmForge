import Database from 'better-sqlite3'
import { drizzle } from 'drizzle-orm/better-sqlite3'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import type { WorldDb } from '../src/main/db/client'
import { bundledMigrations, runMigrations } from '../src/main/db/migrate'
import * as repo from '../src/main/db/repo'
import * as schema from '../src/main/db/schema'
import * as timeline from '../src/main/db/timeline'
import { applyBundle } from '../src/main/services/bundleImporter'
import { buildCampaignPackage, importCampaignPackage, readCampaignFile, writeCampaignFile } from '../src/main/services/campaignPackage'
import { clampPanel, parsePanelState } from '../src/renderer/lib/panelPos'
import { buildPlayerFrame, DEFAULT_BOARD, DEFAULT_PLAYER_SETTINGS, type FrameInputs, type PlayerViewSettings } from '../src/renderer/lib/playerFrame'
import type { CharacterRecord, CreatureRecord, HandoutRecord, KnowledgeRecord, QuestRecord, WikiPageRecord } from '../src/shared/domain'
import { normalizeBundle } from '../src/shared/importBundle'
import { emptySpellcasting } from '../src/shared/spellcasting'
import { harptos } from '../src/shared/calendar'
import { isPlayerFrame, type PlayerBoardScene, type PlayerHandoutScene } from '../src/shared/playerView'

interface World {
  dir: string
  sqlite: Database.Database
  db: WorldDb
}

const opened: World[] = []
function makeWorld(name: string): World {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'rf-phase10-'))
  for (const f of ['maps', 'tokens', 'handouts']) fs.mkdirSync(path.join(dir, f))
  const sqlite = new Database(':memory:')
  sqlite.pragma('foreign_keys = ON')
  runMigrations(sqlite)
  const db = drizzle(sqlite, { schema })
  repo.ensureWorldRow(db, name)
  const w = { dir, sqlite, db }
  opened.push(w)
  return w
}
afterEach(() => {
  for (const w of opened.splice(0)) {
    w.sqlite.close()
    fs.rmSync(w.dir, { recursive: true, force: true })
  }
})

/* ------------------------------- repo -------------------------------- */

describe('party knowledge', () => {
  let w: World
  let campaignId: string
  let town: WikiPageRecord
  let innkeeper: CreatureRecord

  beforeEach(() => {
    w = makeWorld('World')
    campaignId = repo.createCampaign(w.db, { name: 'C' }).id
    repo.updateCampaign(w.db, campaignId, { gameTime: 5000 })
    town = repo.createWikiPage(w.db, { type: 'location', title: 'Phandalin' })
    innkeeper = repo.createCreature(w.db, { kind: 'npc', name: 'Toblen' })
  })

  it('marks wiki pages and NPCs as known, once per campaign, discovered at the campaign clock', () => {
    const k = repo.createKnowledge(w.db, campaignId, { entityKind: 'wiki', entityId: town.id })
    expect(k).toMatchObject({ campaignId, entityKind: 'wiki', entityId: town.id, note: '', discoveredAt: 5000 })
    // Knowing it again returns the same entry (with the new note).
    const again = repo.createKnowledge(w.db, campaignId, { entityKind: 'wiki', entityId: town.id, note: 'A frontier town' })
    expect(again.id).toBe(k.id)
    expect(again.note).toBe('A frontier town')
    repo.createKnowledge(w.db, campaignId, { entityKind: 'creature', entityId: innkeeper.id, discoveredAt: null })
    expect(repo.listKnowledge(w.db, campaignId).map((x) => x.entityKind)).toEqual(['wiki', 'creature'])

    const other = repo.createCampaign(w.db, { name: 'Other' }).id
    expect(repo.listKnowledge(w.db, other)).toEqual([])

    expect(() => repo.createKnowledge(w.db, campaignId, { entityKind: 'quest' as never, entityId: 'x' })).toThrow(/wiki pages and NPCs/)
    expect(() => repo.createKnowledge(w.db, campaignId, { entityKind: 'wiki', entityId: 'missing' })).toThrow(/no longer exists/)

    expect(repo.updateKnowledge(w.db, k.id, { note: 'Home of the Stonehill Inn' }).note).toBe('Home of the Stonehill Inn')
    repo.deleteKnowledge(w.db, k.id)
    expect(repo.listKnowledge(w.db, campaignId)).toHaveLength(1)
  })

  it('forgets entries and unlinks handouts when the page or NPC is deleted', () => {
    const other = repo.createCampaign(w.db, { name: 'Other' }).id
    repo.createKnowledge(w.db, campaignId, { entityKind: 'wiki', entityId: town.id })
    repo.createKnowledge(w.db, other, { entityKind: 'wiki', entityId: town.id })
    repo.createKnowledge(w.db, campaignId, { entityKind: 'creature', entityId: innkeeper.id })
    const h = repo.createHandout(w.db, { title: 'Phandalin', kind: 'text', text: 'Welcome', campaignId, entityKind: 'wiki', entityId: town.id })
    expect(h).toMatchObject({ entityKind: 'wiki', entityId: town.id })

    repo.deleteWikiPage(w.db, town.id)
    expect(repo.listKnowledge(w.db, campaignId).map((k) => k.entityKind)).toEqual(['creature'])
    expect(repo.listKnowledge(w.db, other)).toEqual([])
    expect(repo.getHandout(w.db, h.id)).toMatchObject({ entityKind: null, entityId: null, text: 'Welcome' })

    repo.deleteCreature(w.db, innkeeper.id)
    expect(repo.listKnowledge(w.db, campaignId)).toEqual([])

    // Deleting the campaign removes its knowledge too.
    const page = repo.createWikiPage(w.db, { type: 'lore', title: 'The Spellforge' })
    repo.createKnowledge(w.db, other, { entityKind: 'wiki', entityId: page.id })
    repo.deleteCampaign(w.db, other)
    expect(w.sqlite.prepare('SELECT count(*) AS n FROM party_knowledge').get()).toEqual({ n: 0 })
  })

  it('stores whether players know about a quest', () => {
    const q = repo.createQuest(w.db, campaignId, { title: 'Find Cragmaw' })
    expect(q.playerVisible).toBe(false)
    expect(repo.updateQuest(w.db, q.id, { playerVisible: true }).playerVisible).toBe(true)
    expect(repo.createQuest(w.db, campaignId, { title: 'Known', playerVisible: true }).playerVisible).toBe(true)
  })

  it('is part of the campaign timeline: checkpoints, revert and restore', () => {
    repo.createKnowledge(w.db, campaignId, { entityKind: 'wiki', entityId: town.id })
    expect(timeline.captureSnapshot(w.db, campaignId).knowledge).toHaveLength(1)
    timeline.recordCheckpoint(w.db, campaignId, 5000)
    repo.updateCampaign(w.db, campaignId, { gameTime: 6000 })
    repo.createKnowledge(w.db, campaignId, { entityKind: 'creature', entityId: innkeeper.id })
    const save = timeline.saveCampaign(w.db, campaignId, 'Met Toblen')

    // The past shows what the party knew then; reverting brings it back.
    expect(timeline.snapshotAt(w.db, campaignId, 5000)!.snapshot.knowledge.map((k) => k.entityKind)).toEqual(['wiki'])
    timeline.revertCampaign(w.db, campaignId, 5000, null)
    expect(repo.listKnowledge(w.db, campaignId).map((k) => k.entityKind)).toEqual(['wiki'])

    // Restoring a save drops entries whose page or NPC was deleted since.
    repo.deleteWikiPage(w.db, town.id)
    timeline.restoreSave(w.db, campaignId, save.id, null)
    expect(repo.listKnowledge(w.db, campaignId).map((k) => k.entityId)).toEqual([innkeeper.id])
  })

  it('fills in knowledge for snapshots made before Phase 10', () => {
    const snap = timeline.captureSnapshot(w.db, campaignId)
    const { knowledge: _knowledge, ...old } = snap
    expect(timeline.fillSnapshot(old).knowledge).toEqual([])
    expect(timeline.fillSnapshot(old).quests).toEqual([])
  })
})

/* --------------------------- campaign files --------------------------- */

describe('campaign files with party knowledge', () => {
  it('exports known entries and handout sources, and remaps knowledge ids on import', () => {
    const src = makeWorld('Faerûn')
    const campaignId = repo.createCampaign(src.db, { name: 'Lost Mine' }).id
    const keep = repo.createWikiPage(src.db, { type: 'location', title: 'Wave Echo Cave' })
    const parent = repo.createWikiPage(src.db, { type: 'location', title: 'Sword Mountains' })
    repo.updateWikiPage(src.db, keep.id, { parentId: parent.id })
    const npc = repo.createCreature(src.db, { kind: 'npc', name: 'Sildar' })
    const letter = repo.createWikiPage(src.db, { type: 'lore', title: 'Gundren’s letter' })
    repo.createWikiPage(src.db, { type: 'lore', title: 'Unused' })
    const known = repo.createKnowledge(src.db, campaignId, { entityKind: 'wiki', entityId: keep.id, note: 'A lost mine' })
    repo.createKnowledge(src.db, campaignId, { entityKind: 'creature', entityId: npc.id })
    repo.createHandout(src.db, { title: 'Letter', kind: 'text', text: 'Come quickly', campaignId, entityKind: 'wiki', entityId: letter.id })

    const pkg = buildCampaignPackage(src.db, src.dir, campaignId)
    expect(pkg.world.wiki.map((p) => p.title).sort()).toEqual(['Gundren’s letter', 'Sword Mountains', 'Wave Echo Cave'])
    expect(pkg.world.creatures.map((c) => c.name)).toEqual(['Sildar'])

    // A file from before Phase 10 has no knowledge in its snapshots.
    const file = path.join(src.dir, 'lost-mine.rfcampaign')
    writeCampaignFile(pkg, file, src.dir)
    const { knowledge: _knowledge, ...oldSnapshot } = pkg.content.snapshot
    const old = { ...pkg, content: { ...pkg.content, snapshot: oldSnapshot as typeof pkg.content.snapshot } }
    const oldFile = path.join(src.dir, 'old.rfcampaign')
    writeCampaignFile(old, oldFile, src.dir)

    const dest = makeWorld('Eberron')
    const imported = importCampaignPackage(dest.db, dest.dir, readCampaignFile(file))
    const list = repo.listKnowledge(dest.db, imported.id)
    expect(list.map((k) => k.note)).toEqual(['A lost mine', ''])
    expect(list[0]!.id).not.toBe(known.id)
    expect(list[0]!.entityId).toBe(keep.id)
    expect(repo.listHandouts(dest.db, imported.id).find((h) => h.title === 'Letter')).toMatchObject({ entityKind: 'wiki', entityId: letter.id })

    const fromOld = importCampaignPackage(dest.db, dest.dir, readCampaignFile(oldFile))
    expect(repo.listKnowledge(dest.db, fromOld.id)).toEqual([])
  })
})

/* ----------------------------- Player View ----------------------------- */

const now = 1_700_000_000_000
const pc = (p: Partial<CharacterRecord>): CharacterRecord =>
  ({
    id: 'pc', campaignId: 'c', name: 'Mira', player: 'Sam', species: '', classes: 'Wizard 5', level: 5, ac: 12, hpMax: 27, hpCurrent: 27,
    hpTemp: 0, speed: 30, initiativeBonus: 2, passivePerception: 12, passiveInsight: 11, passiveInvestigation: 14, spellSaveDc: 15,
    senses: '', abilities: { str: 8, dex: 14, con: 12, int: 18, wis: 12, cha: 10 }, xp: 0, coins: { pp: 0, gp: 0, ep: 0, sp: 0, cp: 0 },
    inspiration: false, exhaustion: 0, conditions: [], notes: null, portraitPath: null, spellcasting: emptySpellcasting(), sortOrder: 0,
    createdAt: now, updatedAt: now, ...p
  }) as CharacterRecord
const quest = (p: Partial<QuestRecord>): QuestRecord =>
  ({ id: 'q', campaignId: 'c', title: 'Quest', status: 'active', summary: '', giverId: null, stages: [], rewards: '', xp: null, notes: null,
     playerVisible: true, sortOrder: 0, createdAt: now, updatedAt: now, ...p }) as QuestRecord
const page = (p: Partial<WikiPageRecord>): WikiPageRecord =>
  ({ id: 'w', worldId: 'w', type: 'location', title: 'Page', parentId: null, content: null, data: { fields: {} }, tags: [], createdAt: now, updatedAt: now, ...p }) as WikiPageRecord
const creature = (p: Partial<CreatureRecord>): CreatureRecord => ({ id: 'n', kind: 'npc', name: 'NPC', portraitPath: null, ...p }) as CreatureRecord
const knows = (kind: 'wiki' | 'creature', entityId: string, note = ''): KnowledgeRecord => ({
  id: `k-${entityId}`, campaignId: 'c', entityKind: kind, entityId, note, discoveredAt: null, sortOrder: 0, createdAt: now, updatedAt: now
})
const inputs = (settings: Partial<PlayerViewSettings>, rest: Partial<FrameInputs> = {}): FrameInputs => ({
  settings: { ...DEFAULT_PLAYER_SETTINGS, ...settings },
  activeMapId: null,
  maps: [],
  pins: [],
  mapStates: {},
  dmViews: {},
  handouts: [],
  encounters: [],
  party: [],
  campaign: null,
  ...rest
})

describe('party bar', () => {
  it('shows each PC’s exact HP, conditions, exhaustion and concentration', () => {
    const frame = buildPlayerFrame(
      inputs({ mode: 'blank' }, {
        party: [
          pc({ id: 'a', name: 'Mira', hpCurrent: 10, hpTemp: 5, conditions: ['Poisoned'], exhaustion: 2, portraitPath: 'tokens/mira.png',
               spellcasting: { ...emptySpellcasting(), concentration: { name: 'Bless', ref: null, since: null } }, notes: { type: 'doc', content: [] } }),
          pc({ id: 'b', name: 'Bruno', hpCurrent: 0, hpMax: 30 })
        ]
      })
    )
    expect(frame.party).toEqual([
      { id: 'a', name: 'Mira', portraitPath: 'tokens/mira.png', hp: { current: 10, max: 27, temp: 5 }, health: 'bloodied',
        conditions: ['Poisoned', 'Exhaustion 2'], concentration: 'Bless', deathSaves: null },
      { id: 'b', name: 'Bruno', portraitPath: null, hp: { current: 0, max: 30, temp: 0 }, health: 'down', conditions: [], concentration: null, deathSaves: null }
    ])
    // Nothing else about the character (player name, notes, coins…) goes to the players.
    expect(Object.keys(frame.party![0]!).sort()).toEqual(['concentration', 'conditions', 'deathSaves', 'health', 'hp', 'id', 'name', 'portraitPath'])
    expect(buildPlayerFrame(inputs({ showParty: false }, { party: [pc({})] })).party).toBeNull()
    expect(buildPlayerFrame(inputs({}, { party: [] })).party).toBeNull()
  })
})

describe('quest board', () => {
  const villain = creature({ id: 'villain', name: 'Glasstaff (secretly Iarno)' })
  const sildar = creature({ id: 'sildar', name: 'Sildar', portraitPath: 'tokens/sildar.png' })
  const region = page({ id: 'region', title: 'Secret Valley', content: { type: 'doc', content: [{ type: 'text', text: 'DM-ONLY CONTENT' }] } as never })
  const town = page({ id: 'town', title: 'Phandalin', parentId: 'region' })
  const inn = page({ id: 'inn', type: 'shop', title: 'Stonehill Inn', parentId: 'town' })
  const lore = page({ id: 'lore', type: 'faction', title: 'Zhentarim' })
  const rest: Partial<FrameInputs> = {
    quests: [
      quest({ id: 'q1', title: 'Hidden quest', playerVisible: false, notes: { type: 'doc', content: [] } }),
      quest({ id: 'q2', title: 'Redbrands', status: 'rumor', summary: 'Thugs in town', giverId: 'villain', rewards: 'SECRET-REWARD', xp: 400,
              stages: [{ id: 's1', text: 'Find the hideout', done: true, hidden: false }, { id: 's2', text: 'SECRET-STAGE', done: false, hidden: true }] }),
      quest({ id: 'q3', title: 'Escort Sildar', status: 'active', giverId: 'sildar' }),
      quest({ id: 'q4', title: 'Old job', status: 'completed' })
    ],
    wiki: [region, town, inn, lore],
    creatures: [villain, sildar],
    knowledge: [knows('wiki', 'town', 'Frontier town'), knows('wiki', 'inn'), knows('creature', 'sildar', 'Knight of the Lords’ Alliance'), knows('wiki', 'lore'), knows('wiki', 'deleted')]
  }

  it('shows only shared quests, without DM notes, rewards or hidden stages', () => {
    const frame = buildPlayerFrame(inputs({ mode: 'board' }, rest))
    expect(isPlayerFrame(frame)).toBe(true)
    const scene = frame.scene as PlayerBoardScene
    expect(scene.kind).toBe('board')
    // Active first, finished quests left out by default.
    expect(scene.quests.map((q) => q.title)).toEqual(['Escort Sildar', 'Redbrands'])
    expect(scene.quests[1]).toEqual({ id: 'q2', title: 'Redbrands', status: 'rumor', summary: 'Thugs in town', giver: null, stages: [{ text: 'Find the hideout', done: true }] })
    // The giver is named once the party knows that NPC.
    expect(scene.quests[0]!.giver).toBe('Sildar')
    const json = JSON.stringify(frame)
    for (const secret of ['SECRET-REWARD', 'SECRET-STAGE', 'Glasstaff', 'Hidden quest', 'DM-ONLY CONTENT', 'Secret Valley', '400']) expect(json).not.toContain(secret)

    const withFinished = buildPlayerFrame(inputs({ mode: 'board', board: { ...DEFAULT_BOARD, finished: true } }, rest)).scene as PlayerBoardScene
    expect(withFinished.quests.map((q) => q.title)).toEqual(['Escort Sildar', 'Redbrands', 'Old job'])
  })

  it('lists known places, people and lore with the players’ notes', () => {
    const scene = buildPlayerFrame(inputs({ mode: 'board' }, rest)).scene as PlayerBoardScene
    // The town's parent isn't known, so it isn't named; the inn is in the (known) town.
    expect(scene.places).toEqual([
      { id: 'k-town', title: 'Phandalin', type: 'Location', parent: null, note: 'Frontier town', portraitPath: null },
      { id: 'k-inn', title: 'Stonehill Inn', type: 'Shop', parent: 'Phandalin', note: '', portraitPath: null }
    ])
    expect(scene.people).toEqual([{ id: 'k-sildar', title: 'Sildar', type: 'NPC', parent: null, note: 'Knight of the Lords’ Alliance', portraitPath: 'tokens/sildar.png' }])
    expect(scene.lore.map((e) => [e.title, e.type])).toEqual([['Zhentarim', 'Faction']])

    const some = buildPlayerFrame(inputs({ mode: 'board', board: { ...DEFAULT_BOARD, quests: false, people: false } }, rest)).scene as PlayerBoardScene
    expect(some.quests).toEqual([])
    expect(some.people).toEqual([])
    expect(some.places).toHaveLength(2)
  })

  it('puts captions under image handouts', () => {
    const handout = { id: 'h', worldId: 'w', campaignId: null, title: 'Wanted', kind: 'image', imagePath: 'handouts/h.png', text: 'Reward: 50 gp', notes: 'DM-NOTE',
      entityKind: null, entityId: null, sortOrder: 0, createdAt: now, updatedAt: now } satisfies HandoutRecord
    const frame = buildPlayerFrame(inputs({ mode: 'handout', handoutId: 'h' }, { handouts: [handout] }))
    expect(frame.scene as PlayerHandoutScene).toEqual({ kind: 'handout', id: 'h', title: 'Wanted', imagePath: 'handouts/h.png', videoPath: null, text: 'Reward: 50 gp' })
    expect(JSON.stringify(frame)).not.toContain('DM-NOTE')
  })
})

/* ---------------------------- import bundles ---------------------------- */

describe('bundle quests', () => {
  it('reads playerVisible (or known) and applies it', () => {
    const { bundle } = normalizeBundle({ quests: [{ title: 'Known', playerVisible: true }, { title: 'Also', known: true }, { title: 'Secret' }] })
    expect(bundle.quests.map((q) => q.playerVisible)).toEqual([true, true, false])
    const w = makeWorld('W')
    const campaignId = repo.createCampaign(w.db, { name: 'C' }).id
    applyBundle(w.db, w.dir, campaignId, bundle)
    expect(repo.listQuests(w.db, campaignId).map((q) => [q.title, q.playerVisible])).toEqual([
      ['Known', true],
      ['Also', true],
      ['Secret', false]
    ])
  })
})

/* ----------------------------- fog panel ----------------------------- */

describe('floating panels', () => {
  it('stay inside the map area', () => {
    const panel = { width: 288, height: 300 }
    const area = { width: 1000, height: 700 }
    const pos = { x: 100, y: 50 }
    expect(clampPanel(pos, panel, area)).toBe(pos)
    expect(clampPanel({ x: -40, y: 900 }, panel, area)).toEqual({ x: 8, y: 392 })
    expect(clampPanel({ x: 5000, y: 10.6 }, panel, area)).toEqual({ x: 704, y: 11 })
    // Bigger than the map: pinned to the top-left so the header stays reachable.
    expect(clampPanel({ x: 50, y: 50 }, panel, { width: 200, height: 200 })).toEqual({ x: 8, y: 8 })
    expect(clampPanel({ x: Number.NaN, y: 20 }, panel, area)).toEqual({ x: 8, y: 20 })
  })

  it('read their saved position safely', () => {
    expect(parsePanelState('{"x":10,"y":20,"collapsed":true}')).toEqual({ pos: { x: 10, y: 20 }, collapsed: true })
    expect(parsePanelState('{"x":"10"}')).toEqual({ pos: null, collapsed: false })
    expect(parsePanelState('not json')).toEqual({ pos: null, collapsed: false })
    expect(parsePanelState(null)).toEqual({ pos: null, collapsed: false })
  })
})

/* ------------------------------ migration ------------------------------ */

describe('migration 0010', () => {
  it('adds party knowledge, quest sharing and handout sources to a Phase 9 database', () => {
    const old = new Database(':memory:')
    old.pragma('foreign_keys = ON')
    const all = bundledMigrations()
    runMigrations(old, all.slice(0, 10))
    old.prepare(`INSERT INTO worlds (id, name) VALUES ('w', 'W')`).run()
    old.prepare(`INSERT INTO campaigns (id, world_id, name) VALUES ('c', 'w', 'Old')`).run()
    old.prepare(`INSERT INTO quests (id, campaign_id, title, stages) VALUES ('q', 'c', 'Old quest', '[]')`).run()
    old.prepare(`INSERT INTO handouts (id, world_id, title) VALUES ('h', 'w', 'Old handout')`).run()
    expect(runMigrations(old, all)).toEqual(['0010_phase10_party_knowledge', '0011_phase12_xp_shares', '0012_phase14_lore_reactions', '0013_phase15_house_rules', '0014_phase16_variant_rules', '0015_phase17_species_overlays', '0016_phase18_gathering', '0017_phase19_world_calendar', '0018_phase20_crafting', '0019_map_layers', '0020_marker_versions', '0021_map_floors', '0022_map_media', '0023_wall_vision'])
    expect(old.prepare(`SELECT player_visible FROM quests`).get()).toEqual({ player_visible: 0 })
    expect(old.prepare(`SELECT entity_kind, entity_id FROM handouts`).get()).toEqual({ entity_kind: null, entity_id: null })
    const db = drizzle(old, { schema })
    expect(repo.listQuests(db, 'c')[0]!.playerVisible).toBe(false)
    old.prepare(`INSERT INTO wiki_pages (id, world_id, type, title, data, tags) VALUES ('p', 'w', 'location', 'Town', '{"fields":{}}', '[]')`).run()
    // A clock that was never set reads as the calendar's start, as the DM's clock shows it.
    expect(repo.createKnowledge(db, 'c', { entityKind: 'wiki', entityId: 'p' }).discoveredAt).toBe(harptos().start)
    old.close()
  })
})
