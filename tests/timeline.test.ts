import Database from 'better-sqlite3'
import { drizzle } from 'drizzle-orm/better-sqlite3'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import type { WorldDb } from '../src/main/db/client'
import { bundledMigrations, runMigrations } from '../src/main/db/migrate'
import * as repo from '../src/main/db/repo'
import * as schema from '../src/main/db/schema'
import * as timeline from '../src/main/db/timeline'
import { DEFAULT_ROUTINE } from '../src/shared/tracker'
import { rulesEdition } from '../src/shared/domain'

let sqlite: Database.Database
let db: WorldDb
let c1: string
let c2: string

const insertMap = () =>
  repo.insertMap(db, {
    name: 'Town', parentMapId: null, kind: 'image', imagePath: 'maps/m.png', width: 4000, height: 4000, gridType: 'square', gridVisible: true,
    gridSize: 50, gridOffsetX: 0, gridOffsetY: 0, gridColor: '#fff', gridOpacity: 0.2, distancePerCell: 5, distanceUnit: 'ft', vtt: null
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

/** Moves the clock like the renderer does: checkpoint the time being left, then set the new time. */
const advance = (from: number, to: number) => {
  timeline.recordCheckpoint(db, c1, from)
  repo.tickTrackers(db, c1, from, to)
  repo.updateCampaign(db, c1, { gameTime: to })
}

describe('timeline migration', () => {
  it('upgrades a Phase 6 database and defaults campaigns to 5.5e rules', () => {
    const old = new Database(':memory:')
    old.pragma('foreign_keys = ON')
    const all = bundledMigrations()
    runMigrations(old, all.slice(0, 7))
    old.prepare(`INSERT INTO worlds (id, name) VALUES ('w', 'W')`).run()
    old.prepare(`INSERT INTO campaigns (id, world_id, name) VALUES ('c', 'w', 'Old')`).run()
    expect(runMigrations(old, all)).toEqual(['0007_timeline_saves', '0008_saves_portability', '0009_phase9_spellcasting', '0010_phase10_party_knowledge', '0011_phase12_xp_shares', '0012_phase14_lore_reactions', '0013_phase15_house_rules', '0014_phase16_variant_rules', '0015_phase17_species_overlays', '0016_phase18_gathering', '0017_phase19_world_calendar', '0018_phase20_crafting', '0019_map_layers', '0020_marker_versions', '0021_map_floors', '0022_map_media', '0023_wall_vision'])
    expect(old.prepare(`SELECT rules FROM campaigns WHERE id = 'c'`).get()).toEqual({ rules: '5.5e' })
    old.close()
  })
})

describe('game rules', () => {
  it('validates the setting and picks the encounter rules for new encounters', () => {
    expect(() => repo.updateCampaign(db, c1, { rules: '4e' as never })).toThrow(/Unknown game rules/)
    expect(repo.createEncounter(db, c1, { name: 'A' }).rules).toBe('2024')
    repo.updateCampaign(db, c1, { rules: '5e' })
    expect(repo.createEncounter(db, c1, { name: 'B' }).rules).toBe('2014')
    // Since Phase 12, 3.5e campaigns get 3.5e encounters (encounter levels) instead of the 2014 rules.
    repo.updateCampaign(db, c1, { rules: '3.5e' })
    expect(repo.createEncounter(db, c1, { name: 'C' }).rules).toBe('3.5e')
    expect(rulesEdition('5.5e')).toBe('2024')
  })
})

describe('checkpoints and the past view', () => {
  it('records the state being left and shows it for earlier times', () => {
    const q = repo.createQuest(db, c1, { title: 'Find Cragmaw' })
    repo.updateCampaign(db, c1, { gameTime: 100, stashCoins: { pp: 0, gp: 10, ep: 0, sp: 0, cp: 0 } })
    advance(100, 200)
    repo.updateQuest(db, q.id, { status: 'completed' })
    repo.createQuest(db, c1, { title: 'Wave Echo Cave' })
    repo.updateCampaign(db, c1, { stashCoins: { pp: 0, gp: 500, ep: 0, sp: 0, cp: 0 } })
    advance(200, 300)

    expect(timeline.listCheckpointTimes(db, c1)).toEqual([100, 200])
    const at150 = timeline.snapshotAt(db, c1, 150)!
    expect(at150).toMatchObject({ recordedAt: 100, clamped: false })
    expect(at150.snapshot.gameTime).toBe(150)
    expect(at150.snapshot.quests.map((x) => [x.title, x.status])).toEqual([['Find Cragmaw', 'active']])
    expect(at150.snapshot.stashCoins.gp).toBe(10)
    const at250 = timeline.snapshotAt(db, c1, 250)!
    expect(at250.snapshot.quests).toHaveLength(2)
    expect(at250.snapshot.stashCoins.gp).toBe(500)

    // Before the first record: the earliest state, clamped to its time.
    expect(timeline.snapshotAt(db, c1, 10)).toMatchObject({ recordedAt: 100, clamped: true, snapshot: { gameTime: 100 } })
    // Nothing recorded for the other campaign; the present is untouched.
    expect(timeline.snapshotAt(db, c2, 10)).toBeNull()
    expect(repo.listQuests(db, c1)).toHaveLength(2)
    expect(repo.getCampaign(db, c1)?.gameTime).toBe(300)
  })

  it('skips identical consecutive checkpoints and drops an abandoned future', () => {
    repo.createQuest(db, c1, { title: 'Q' })
    expect(timeline.recordCheckpoint(db, c1, 10)).toBe(true)
    expect(timeline.recordCheckpoint(db, c1, 20)).toBe(false)
    repo.createQuest(db, c1, { title: 'R' })
    expect(timeline.recordCheckpoint(db, c1, 30)).toBe(true)
    expect(timeline.listCheckpointTimes(db, c1)).toEqual([10, 30])
    // Recording at an earlier time replaces everything after it.
    expect(timeline.recordCheckpoint(db, c1, 15)).toBe(true)
    expect(timeline.listCheckpointTimes(db, c1)).toEqual([10, 15])
  })

  it('keeps at most MAX_CHECKPOINTS per campaign', () => {
    for (let i = 0; i <= timeline.MAX_CHECKPOINTS + 2; i++) {
      repo.updateCampaign(db, c1, { stashCoins: { pp: 0, gp: i, ep: 0, sp: 0, cp: 0 } })
      timeline.recordCheckpoint(db, c1, i * 10)
    }
    const times = timeline.listCheckpointTimes(db, c1)
    expect(times).toHaveLength(timeline.MAX_CHECKPOINTS)
    expect(times[0]).toBe(30)
  })

  it('moves trackers and fires operation steps up to the viewed time', () => {
    const m = insertMap()
    const t = repo.createTracker(db, c1, {
      mapId: m.id,
      x: 0,
      y: 0,
      mode: 'patrol',
      speed: 10,
      routine: { ...DEFAULT_ROUTINE, path: [{ x: 0, y: 0 }, { x: 4000, y: 0 }], loop: false }
    })
    repo.createOperation(db, c1, {
      name: 'Raid',
      steps: [{ id: 's1', title: 'Burn the mill', dueAt: 5, done: false, firedAt: null, notes: '' }]
    } as never)
    advance(0, 10)
    const view = timeline.snapshotAt(db, c1, 3)!
    // 10 ft/min × 3 min × 10 px/ft.
    expect(Math.round(view.snapshot.trackers.find((x) => x.id === t.id)!.x)).toBe(300)
    expect(view.snapshot.operations[0]!.steps[0]!.firedAt).toBeNull()
    const later = timeline.snapshotAt(db, c1, 8)!
    expect(Math.round(later.snapshot.trackers[0]!.x)).toBe(800)
    expect(later.snapshot.operations[0]).toMatchObject({ status: 'active', steps: [expect.objectContaining({ firedAt: 5 })] })
  })
})

describe('revert and saves', () => {
  it('reverts to the viewed time, optionally saving the present first', () => {
    const m = insertMap()
    const hero = repo.createCharacter(db, c1, { name: 'Sildar' })
    const pin = repo.createPin(db, { mapId: m.id, x: 1, y: 1, category: 'quest', title: 'Camp', campaignId: c1 })
    repo.updateMapState(db, c1, m.id, { partyX: 5, partyY: 5, fogEnabled: true })
    repo.updateCampaign(db, c1, { gameTime: 1000 })
    advance(1000, 2000)

    // Things change after the checkpoint.
    const sword = repo.createLootItem(db, c1, { name: 'Sword', ownerId: hero.id })
    repo.updateCharacter(db, hero.id, { name: 'Sildar Hallwinter' })
    repo.deletePin(db, pin.id)
    repo.updateMapState(db, c1, m.id, { partyX: 900, partyY: 900 })
    repo.createQuest(db, c2, { title: 'Other campaign' })

    const reverted = timeline.revertCampaign(db, c1, 1500, 'Before revert')
    expect(reverted.gameTime).toBe(1500)
    expect(repo.listCharacters(db, c1).map((c) => c.name)).toEqual(['Sildar'])
    expect(repo.listLootItems(db, c1)).toEqual([])
    expect(repo.listPins(db, m.id, c1).map((p) => p.id)).toEqual([pin.id])
    expect(repo.getMapState(db, c1, m.id)).toMatchObject({ partyX: 5, partyY: 5, fogEnabled: true })
    expect(repo.listQuests(db, c2)).toHaveLength(1)
    expect(timeline.listCheckpointTimes(db, c1)).toEqual([1000])

    // The save holds the state from before the revert; restoring it brings the sword back.
    const [save] = timeline.listSaves(db, c1)
    expect(save).toMatchObject({ name: 'Before revert', gameTime: 2000 })
    const restored = timeline.restoreSave(db, c1, save!.id, null)
    expect(restored.gameTime).toBe(2000)
    expect(repo.listLootItems(db, c1).map((l) => [l.id, l.ownerId])).toEqual([[sword.id, hero.id]])
    expect(repo.listCharacters(db, c1)[0]!.name).toBe('Sildar Hallwinter')
    // Restoring without saving first keeps the replaced state as an autosave.
    expect(timeline.listSaves(db, c1).map((s) => [s.name, s.kind])).toEqual([
      ['Before restoring “Before revert”', 'auto'],
      ['Before revert', 'manual']
    ])
  })

  it('reverts without saving and drops references to world content deleted since', () => {
    const m = insertMap()
    const goblin = repo.createCreature(db, { kind: 'monster', name: 'Goblin' })
    repo.createQuest(db, c1, { title: 'Hunt', giverId: goblin.id })
    repo.createTracker(db, c1, { mapId: m.id, x: 0, y: 0, creatureId: goblin.id })
    advance(0, 50)
    repo.deleteCreature(db, goblin.id)
    repo.deleteMap(db, m.id)
    timeline.revertCampaign(db, c1, 10, null)
    expect(timeline.listSaves(db, c1).map((s) => [s.name, s.kind])).toEqual([['Before revert', 'auto']])
    expect(repo.listQuests(db, c1)).toEqual([expect.objectContaining({ title: 'Hunt', giverId: null })])
    expect(repo.listTrackers(db, c1)).toEqual([])
  })

  it('refuses to revert when nothing is recorded and manages saves per campaign', () => {
    expect(() => timeline.revertCampaign(db, c1, 0, null)).toThrow(/Nothing is recorded/)
    const s = timeline.saveCampaign(db, c1, '  Session 3 end ')
    expect(s.name).toBe('Session 3 end')
    timeline.renameSave(db, c1, s.id, 'Session 3')
    expect(() => timeline.restoreSave(db, c2, s.id, null)).toThrow(/no longer exists/)
    expect(timeline.timelineInfo(db, c1).saves.map((x) => x.name)).toEqual(['Session 3'])
    timeline.deleteSave(db, c2, s.id)
    expect(timeline.listSaves(db, c1)).toHaveLength(1)
    timeline.deleteSave(db, c1, s.id)
    expect(timeline.listSaves(db, c1)).toEqual([])
    repo.deleteCampaign(db, c1)
    expect(timeline.listCheckpointTimes(db, c1)).toEqual([])
  })
})
