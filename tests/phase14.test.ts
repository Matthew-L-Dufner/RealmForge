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
import { buildCampaignPackage, duplicateCampaign, importCampaignPackage, readCampaignFile, writeCampaignFile } from '../src/main/services/campaignPackage'
import compendium35 from '../src/renderer/data/compendium-3.5.json'
import compendium51 from '../src/renderer/data/compendium-5.1.json'
import compendium52 from '../src/renderer/data/compendium-5.2.json'
import {
  castMatches,
  dedupeScope,
  describeReaction,
  freshMatches,
  meetMatches,
  mentions,
  nearbySources,
  seenFromAlerts,
  shopSources,
  spellTags
} from '../src/renderer/lib/lore'
import type { Compendium, SrdSpell } from '../src/shared/compendium'
import { emptyRoleplay } from '../src/shared/domain'
import type { CharacterRecord, CreatureRecord, LoreReactionRecord, LootItemRecord, QuestRecord, WikiPageRecord } from '../src/shared/domain'
import { markdownToDoc } from '../src/shared/markdown'
import { emptyBundle, mergeBundles, normalizeBundle, parseReactionLine, reactionsInMarkdown } from '../src/shared/importBundle'
import { applyBundle } from '../src/main/services/bundleImporter'
import { fromReview, reviewSummary, toReview, type ExistingNames } from '../src/renderer/lib/importReview'
import { notesToBundle } from '../src/renderer/lib/notesImport'

interface World {
  dir: string
  sqlite: Database.Database
  db: WorldDb
}

const opened: World[] = []
function makeWorld(name: string): World {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'rf-phase14-'))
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

describe('lore reactions', () => {
  let w: World
  let campaignId: string
  let temple: WikiPageRecord
  let symbol: WikiPageRecord
  let priest: CreatureRecord
  let quest: QuestRecord
  let mira: CharacterRecord

  beforeEach(() => {
    w = makeWorld('World')
    campaignId = repo.createCampaign(w.db, { name: 'C' }).id
    temple = repo.createWikiPage(w.db, { type: 'location', title: 'Temple of Lathander' })
    symbol = repo.createWikiPage(w.db, { type: 'item', title: 'Holy symbol of Bane' })
    priest = repo.createCreature(w.db, { kind: 'npc', name: 'Sister Garaele' })
    quest = repo.createQuest(w.db, campaignId, { title: 'The Banshee' })
    mira = repo.createCharacter(w.db, campaignId, { name: 'Mira', classes: 'Cleric 3' })
  })

  it('scopes reactions: world for wiki pages and NPCs, the campaign for quests and PCs', () => {
    const toItem = repo.createReaction(w.db, {
      sourceKind: 'creature',
      sourceId: priest.id,
      trigger: 'item',
      target: 'Holy symbol of Bane',
      targetRef: symbol.id,
      attitude: 'hostile',
      reaction: 'Refuses to heal the bearer.',
      check: 'DC 15 Persuasion'
    })
    expect(toItem).toMatchObject({ campaignId: null, attitude: 'hostile', muted: false, check: 'DC 15 Persuasion' })
    const onQuest = repo.createReaction(w.db, { sourceKind: 'quest', sourceId: quest.id, trigger: 'school', target: 'Necromancy' })
    expect(onQuest.campaignId).toBe(campaignId)
    expect(onQuest.attitude).toBe('other')
    const toPc = repo.createReaction(w.db, { sourceKind: 'wiki', sourceId: temple.id, trigger: 'character', target: '', targetRef: mira.id })
    expect(toPc.campaignId).toBe(campaignId)

    const other = repo.createCampaign(w.db, { name: 'Other' }).id
    expect(repo.listReactions(w.db, campaignId).map((r) => r.id)).toEqual([toItem.id, onQuest.id, toPc.id])
    expect(repo.listReactions(w.db, other).map((r) => r.id)).toEqual([toItem.id])
    expect(repo.listReactions(w.db, null).map((r) => r.id)).toEqual([toItem.id])

    // Changing the trigger moves it between world and campaign.
    expect(repo.updateReaction(w.db, toPc.id, { trigger: 'class', target: 'Cleric', targetRef: null }).campaignId).toBeNull()
    expect(repo.updateReaction(w.db, toPc.id, { muted: true, attitude: 'nope' as never }).muted).toBe(true)
    expect(repo.getReaction(w.db, toPc.id)!.attitude).toBe('other')
  })

  it('refuses reactions without a source, a target or a character', () => {
    expect(() => repo.createReaction(w.db, { sourceKind: 'wiki', sourceId: 'missing', trigger: 'spell', target: 'Fireball' })).toThrow(/no longer exists/)
    expect(() => repo.createReaction(w.db, { sourceKind: 'quest', sourceId: 'missing', trigger: 'spell', target: 'Fireball' })).toThrow(/no longer exists/)
    expect(() => repo.createReaction(w.db, { sourceKind: 'wiki', sourceId: temple.id, trigger: 'spell', target: '  ' })).toThrow(/what the reaction is to/)
    expect(() => repo.createReaction(w.db, { sourceKind: 'wiki', sourceId: temple.id, trigger: 'character', target: '' })).toThrow(/player character/)
    expect(() => repo.createReaction(w.db, { sourceKind: 'wiki', sourceId: temple.id, trigger: 'smell' as never, target: 'x' })).toThrow(/Unknown reaction trigger/)
    expect(() => repo.createReaction(w.db, { sourceKind: 'map' as never, sourceId: temple.id, trigger: 'spell', target: 'x' })).toThrow(/Unknown reaction source/)
    // A quest and a PC from different campaigns don't mix.
    const other = repo.createCampaign(w.db, { name: 'Other' }).id
    const stranger = repo.createCharacter(w.db, other, { name: 'Stranger' })
    expect(() => repo.createReaction(w.db, { sourceKind: 'quest', sourceId: quest.id, trigger: 'character', target: '', targetRef: stranger.id })).toThrow(
      /another campaign/
    )
  })

  it('deleting an entry drops its reactions; deleting the item page or the PC cleans up references', () => {
    const r1 = repo.createReaction(w.db, { sourceKind: 'creature', sourceId: priest.id, trigger: 'item', target: 'Holy symbol of Bane', targetRef: symbol.id })
    const r2 = repo.createReaction(w.db, { sourceKind: 'wiki', sourceId: temple.id, trigger: 'character', target: '', targetRef: mira.id })
    const r3 = repo.createReaction(w.db, { sourceKind: 'quest', sourceId: quest.id, trigger: 'spell', target: 'Speak with Dead' })
    const r4 = repo.createReaction(w.db, { sourceKind: 'wiki', sourceId: temple.id, trigger: 'school', target: 'Necromancy' })
    repo.addLoreAlerts(w.db, campaignId, [{ reactionId: r4.id, characterId: mira.id, context: 'cast', detail: 'Mira cast Chill Touch' }])

    repo.deleteWikiPage(w.db, symbol.id)
    expect(repo.getReaction(w.db, r1.id)!.targetRef).toBeNull()
    repo.deleteCharacter(w.db, mira.id)
    expect(repo.getReaction(w.db, r2.id)).toBeUndefined()
    expect(repo.listLoreAlerts(w.db, campaignId)[0]!.characterId).toBeNull()
    repo.deleteQuest(w.db, quest.id)
    expect(repo.getReaction(w.db, r3.id)).toBeUndefined()
    repo.deleteCreature(w.db, priest.id)
    expect(repo.getReaction(w.db, r1.id)).toBeUndefined()
    // Alerts go with their reaction.
    repo.deleteWikiPage(w.db, temple.id)
    expect(repo.listReactions(w.db, campaignId)).toEqual([])
    expect(repo.listLoreAlerts(w.db, campaignId)).toEqual([])
  })

  it('records alerts with the live session and the clock, and dismisses them', () => {
    const r = repo.createReaction(w.db, { sourceKind: 'creature', sourceId: priest.id, trigger: 'class', target: 'Cleric', attitude: 'friendly' })
    repo.updateCampaign(w.db, campaignId, { gameTime: 9000 })
    const s = repo.createSession(w.db, campaignId, {})
    repo.updateSession(w.db, s.id, { status: 'live' })
    const other = repo.createCampaign(w.db, { name: 'Other' }).id
    const theirs = repo.createCharacter(w.db, other, { name: 'Other PC' })
    const elsewhere = repo.createReaction(w.db, { sourceKind: 'wiki', sourceId: temple.id, trigger: 'character', target: '', targetRef: theirs.id })

    const added = repo.addLoreAlerts(w.db, campaignId, [
      { reactionId: r.id, characterId: mira.id, context: 'combat', detail: 'x'.repeat(400) },
      { reactionId: elsewhere.id, characterId: null, context: 'combat', detail: 'Not this campaign’s' },
      { reactionId: r.id, characterId: null, context: 'teleport' as never, detail: 'Bad context' }
    ])
    expect(added).toHaveLength(1)
    expect(added[0]).toMatchObject({ reactionId: r.id, characterId: mira.id, sessionId: s.id, gameTime: 9000, dismissed: false })
    expect(added[0]!.detail).toHaveLength(300)

    repo.addLoreAlerts(w.db, campaignId, [{ reactionId: r.id, characterId: null, context: 'map', detail: 'Second' }])
    const list = repo.listLoreAlerts(w.db, campaignId)
    expect(list.map((a) => a.detail)).toEqual(['Second', 'x'.repeat(300)])
    expect(repo.listLoreAlerts(w.db, other)).toEqual([])

    repo.dismissLoreAlerts(w.db, other, [list[0]!.id])
    expect(repo.listLoreAlerts(w.db, campaignId)[0]!.dismissed).toBe(false)
    repo.dismissLoreAlerts(w.db, campaignId, [list[0]!.id])
    expect(repo.listLoreAlerts(w.db, campaignId).map((a) => a.dismissed)).toEqual([true, false])
    repo.dismissLoreAlerts(w.db, campaignId, null)
    expect(repo.listLoreAlerts(w.db, campaignId).every((a) => a.dismissed)).toBe(true)
  })

  it('reverting drops reactions on quests and PCs the old state does not have', () => {
    repo.updateCampaign(w.db, campaignId, { gameTime: 100 })
    timeline.recordCheckpoint(w.db, campaignId, 100)
    const later = repo.createQuest(w.db, campaignId, { title: 'Later quest' })
    const newPc = repo.createCharacter(w.db, campaignId, { name: 'Newcomer' })
    const onLater = repo.createReaction(w.db, { sourceKind: 'quest', sourceId: later.id, trigger: 'spell', target: 'Bless' })
    const toNew = repo.createReaction(w.db, { sourceKind: 'creature', sourceId: priest.id, trigger: 'character', target: '', targetRef: newPc.id })
    const kept = repo.createReaction(w.db, { sourceKind: 'quest', sourceId: quest.id, trigger: 'spell', target: 'Bless' })
    repo.addLoreAlerts(w.db, campaignId, [{ reactionId: kept.id, characterId: newPc.id, context: 'cast', detail: 'Bless' }])
    repo.updateCampaign(w.db, campaignId, { gameTime: 500 })

    timeline.revertCampaign(w.db, campaignId, 100, null)
    expect(repo.getReaction(w.db, onLater.id)).toBeUndefined()
    expect(repo.getReaction(w.db, toNew.id)).toBeUndefined()
    expect(repo.getReaction(w.db, kept.id)).toBeDefined()
    expect(repo.listLoreAlerts(w.db, campaignId)[0]!.characterId).toBeNull()
  })
})

/* --------------------------- campaign files --------------------------- */

describe('campaign files with lore reactions', () => {
  it('exports reactions and alerts and the entries they use, with fresh ids for campaign rows', () => {
    const src = makeWorld('Faerûn')
    const campaignId = repo.createCampaign(src.db, { name: 'Lost Mine' }).id
    const temple = repo.createWikiPage(src.db, { type: 'location', title: 'Shrine of Luck' })
    const symbol = repo.createWikiPage(src.db, { type: 'item', title: 'Moonblade' })
    const priest = repo.createCreature(src.db, { kind: 'npc', name: 'Sister Garaele' })
    const elf = repo.createCreature(src.db, { kind: 'npc', name: 'Elf elder' })
    repo.createCreature(src.db, { kind: 'npc', name: 'Unused' })
    const quest = repo.createQuest(src.db, campaignId, { title: 'Banshee' })
    const mira = repo.createCharacter(src.db, campaignId, { name: 'Mira' })

    // An NPC used only through a reaction on the campaign's quest; an item only through a world reaction.
    const world = repo.createReaction(src.db, { sourceKind: 'creature', sourceId: elf.id, trigger: 'item', target: 'Moonblade', targetRef: symbol.id })
    const toPc = repo.createReaction(src.db, { sourceKind: 'creature', sourceId: priest.id, trigger: 'character', target: '', targetRef: mira.id, reaction: 'Trusts Mira' })
    const onQuest = repo.createReaction(src.db, { sourceKind: 'quest', sourceId: quest.id, trigger: 'spell', target: 'Speak with Dead' })
    repo.createReaction(src.db, { sourceKind: 'wiki', sourceId: temple.id, trigger: 'class', target: 'Paladin' })
    repo.addLoreAlerts(src.db, campaignId, [
      { reactionId: toPc.id, characterId: mira.id, context: 'map', detail: 'Mira met Sister Garaele' },
      { reactionId: world.id, characterId: null, context: 'shop', detail: 'The party met the Elf elder' }
    ])

    const pkg = buildCampaignPackage(src.db, src.dir, campaignId)
    expect(pkg.content.reactions.map((r) => r.id).sort()).toEqual([toPc.id, onQuest.id].sort())
    expect(pkg.content.loreAlerts).toHaveLength(2)
    expect(pkg.world.creatures.map((c) => c.name).sort()).toEqual(['Elf elder', 'Sister Garaele'])
    expect(pkg.world.wiki.map((p) => p.title)).toEqual(['Moonblade'])
    expect(pkg.world.reactions.map((r) => r.id)).toEqual([world.id])

    const file = path.join(src.dir, 'lost-mine.rfcampaign')
    writeCampaignFile(pkg, file, src.dir)
    const dest = makeWorld('Eberron')
    const imported = importCampaignPackage(dest.db, dest.dir, readCampaignFile(file))
    const list = repo.listReactions(dest.db, imported.id)
    expect(list).toHaveLength(3)
    const pcReaction = list.find((r) => r.trigger === 'character')!
    expect(pcReaction.id).not.toBe(toPc.id)
    expect(pcReaction.campaignId).toBe(imported.id)
    const destPc = repo.listCharacters(dest.db, imported.id)[0]!
    expect(pcReaction.targetRef).toBe(destPc.id)
    expect(list.find((r) => r.trigger === 'spell')!.sourceId).toBe(repo.listQuests(dest.db, imported.id)[0]!.id)
    expect(list.find((r) => r.trigger === 'item')).toMatchObject({ id: world.id, campaignId: null, targetRef: symbol.id })
    const alerts = repo.listLoreAlerts(dest.db, imported.id)
    expect(alerts.map((a) => a.characterId).sort()).toEqual([destPc.id, null].sort())
    expect(new Set(alerts.map((a) => a.reactionId))).toEqual(new Set([pcReaction.id, world.id]))

    // Importing again adds the campaign's reactions again, the world's once.
    const again = importCampaignPackage(dest.db, dest.dir, readCampaignFile(file))
    expect(repo.listReactions(dest.db, again.id)).toHaveLength(3)
    expect(repo.listReactions(dest.db, null)).toHaveLength(1)

    // A duplicate in the same world gets its own campaign reactions.
    const copy = duplicateCampaign(src.db, src.dir, campaignId, { name: 'Copy' })
    expect(repo.listReactions(src.db, copy.id).filter((r) => r.campaignId === copy.id)).toHaveLength(2)
    expect(repo.listLoreAlerts(src.db, copy.id)).toHaveLength(2)
  })

  it('reads files from before Phase 14', () => {
    const src = makeWorld('W')
    const campaignId = repo.createCampaign(src.db, { name: 'Old' }).id
    const pkg = buildCampaignPackage(src.db, src.dir, campaignId)
    const { reactions: _r, loreAlerts: _a, ...content } = pkg.content
    const { reactions: _w, ...world } = pkg.world
    const old = { ...pkg, content: content as typeof pkg.content, world: world as typeof pkg.world }
    const file = path.join(src.dir, 'old.rfcampaign')
    writeCampaignFile(old, file, src.dir)
    const read = readCampaignFile(file)
    expect(read.content.reactions).toEqual([])
    expect(read.content.loreAlerts).toEqual([])
    expect(read.world.reactions).toEqual([])
    const dest = makeWorld('D')
    expect(repo.listReactions(dest.db, importCampaignPackage(dest.db, dest.dir, read).id)).toEqual([])
  })
})

/* ------------------------------ migration ------------------------------ */

describe('migration 0012', () => {
  it('adds the lore tables to a Phase 12 world', () => {
    const old = new Database(':memory:')
    old.pragma('foreign_keys = ON')
    const all = bundledMigrations()
    runMigrations(old, all.slice(0, 12))
    old.prepare(`INSERT INTO worlds (id, name) VALUES ('w', 'W')`).run()
    old.prepare(`INSERT INTO campaigns (id, world_id, name) VALUES ('c', 'w', 'Old')`).run()
    expect(runMigrations(old, all)).toEqual(['0012_phase14_lore_reactions', '0013_phase15_house_rules', '0014_phase16_variant_rules', '0015_phase17_species_overlays', '0016_phase18_gathering', '0017_phase19_world_calendar', '0018_phase20_crafting', '0019_map_layers', '0020_marker_versions', '0021_map_floors', '0022_map_media', '0023_wall_vision'])
    const db = drizzle(old, { schema })
    const npc = repo.createCreature(db, { kind: 'npc', name: 'Old NPC' })
    const r = repo.createReaction(db, { sourceKind: 'creature', sourceId: npc.id, trigger: 'species', target: 'Elf' })
    expect(repo.listReactions(db, 'c').map((x) => x.id)).toEqual([r.id])
    expect(repo.addLoreAlerts(db, 'c', [{ reactionId: r.id, characterId: null, context: 'map', detail: '' }])).toHaveLength(1)
    old.close()
  })
})

/* ------------------------------ matching ------------------------------ */

const spell = (c: unknown, slug: string): SrdSpell => (c as Compendium).spells.find((x) => x.slug === slug)!

let rid = 0
const reaction = (p: Partial<LoreReactionRecord>): LoreReactionRecord => ({
  id: `r${++rid}`,
  worldId: 'w',
  campaignId: null,
  sourceKind: 'creature',
  sourceId: 'priest',
  trigger: 'class',
  targetRef: null,
  target: '',
  attitude: 'other',
  reaction: '',
  check: '',
  muted: false,
  sortOrder: 0,
  createdAt: 0,
  updatedAt: 0,
  ...p
})
const character = (p: Partial<CharacterRecord>) => ({ id: 'mira', name: 'Mira', classes: 'Cleric 3', species: 'High Elf', notes: markdownToDoc(''), ...p }) as CharacterRecord
const item = (p: Partial<LootItemRecord>) => ({ id: 'l', name: 'Rope', ownerId: null, wikiId: null, ...p }) as LootItemRecord
const priest = [{ kind: 'creature' as const, id: 'priest' }]

describe('lore matching', () => {
  it('finds damage types and schools in spell text (5.1, 5.2, 3.5)', () => {
    expect(spellTags(spell(compendium51, 'fireball'))).toEqual({ school: 'Evocation', kinds: ['fire'] })
    expect(spellTags(spell(compendium52, 'chill-touch')).kinds).toEqual(['necrotic'])
    expect(spellTags(spell(compendium51, 'guiding-bolt')).kinds).toEqual(['radiant'])
    // Granting resistance isn't dealing damage.
    expect(spellTags(spell(compendium51, 'protection-from-energy')).kinds).toEqual([])
    expect(spellTags(spell(compendium51, 'animate-dead'))).toEqual({ school: 'Necromancy', kinds: [] })
    // 3.5e descriptors count, and their energy names map to the 5e damage types.
    expect(spellTags(spell(compendium35, 'fireball')).kinds).toContain('fire')
    expect(spellTags(spell(compendium35, 'lightning-bolt')).kinds).toEqual(expect.arrayContaining(['electricity', 'lightning']))
    expect(spellTags(spell(compendium35, 'animate-dead')).kinds).toContain('evil')
  })

  it('matches whole words, ignoring case and accents', () => {
    expect(mentions('Half-Elf', 'elf')).toBe(true)
    expect(mentions('Shelf', 'elf')).toBe(false)
    expect(mentions('Holy Symbol of Bane', 'holy symbol of bane')).toBe(true)
    expect(mentions('Drow (Dark Elf)', 'Dark Elf')).toBe(true)
    expect(mentions('Mystra’s blessing', "mystra's")).toBe(true)
    expect(mentions('Éowyn', 'eowyn')).toBe(true)
    expect(mentions('anything', '  ')).toBe(false)
  })

  it('meeting a source: PCs, items carried or in the stash, class, species and traits', () => {
    const party = {
      characters: [
        character({}),
        character({ id: 'bran', name: 'Bran', classes: 'Paladin 2 / Warlock 1', species: 'Tiefling', notes: markdownToDoc('Background: Acolyte of the Zhentarim') })
      ],
      loot: [
        item({ id: 'a', name: 'Holy Symbol of Bane', ownerId: 'bran', wikiId: 'bane-page' }),
        item({ id: 'b', name: 'Silver dagger', ownerId: null }),
        item({ id: 'c', name: 'Moonblade', ownerId: 'someone-else' })
      ]
    }
    const reactions = [
      reaction({ trigger: 'item', target: 'Bane symbol', targetRef: 'bane-page', attitude: 'hostile' }),
      reaction({ trigger: 'item', target: 'silver dagger' }),
      reaction({ trigger: 'item', target: 'Moonblade' }),
      reaction({ trigger: 'class', target: 'Warlock' }),
      reaction({ trigger: 'species', target: 'Elf' }),
      reaction({ trigger: 'trait', target: 'Zhentarim' }),
      reaction({ trigger: 'character', targetRef: 'mira' }),
      reaction({ trigger: 'class', target: 'Cleric', muted: true }),
      reaction({ trigger: 'class', target: 'Cleric', sourceId: 'someone-else' }),
      reaction({ trigger: 'spell', target: 'Fireball' })
    ]
    const found = meetMatches(reactions, priest, party).map((m) => `${m.reaction.target || m.reaction.trigger} → ${m.characterId ?? 'party'}: ${m.detail}`)
    expect(found).toEqual([
      'Bane symbol → bran: Bran carries Holy Symbol of Bane',
      'silver dagger → party: Silver dagger is in the party stash',
      'Warlock → bran: Bran is a Warlock',
      'Elf → mira: Mira is a High Elf',
      'Zhentarim → bran: Bran: Zhentarim',
      'character → mira: Mira is here'
    ])
    // An item written in a PC's notes counts too.
    const noted = meetMatches([reaction({ trigger: 'item', target: 'Moonblade' })], priest, {
      characters: [character({ notes: markdownToDoc('Equipment: a Moonblade, a lute') })],
      loot: []
    })
    expect(noted.map((m) => m.detail)).toEqual(['Mira has Moonblade (notes)'])
    // Nobody there: the stash alone doesn't meet anyone.
    expect(meetMatches(reactions, priest, { characters: [], loot: party.loot })).toEqual([])
  })

  it('casting near a source: spell, school and damage type', () => {
    const fireball = spell(compendium52, 'fireball')
    const reactions = [
      reaction({ trigger: 'spell', target: 'Fireball' }),
      reaction({ trigger: 'spell', target: 'Something else', targetRef: 'spell:5.2:fireball' }),
      reaction({ trigger: 'school', target: 'evocation' }),
      reaction({ trigger: 'damage', target: 'Fire damage' }),
      reaction({ trigger: 'damage', target: 'cold' }),
      reaction({ trigger: 'class', target: 'Cleric' })
    ]
    const cast = castMatches(reactions, priest, { id: 'mira', name: 'Mira' }, { name: 'Fireball', ref: 'spell:5.2:fireball', srd: fireball })
    expect(cast.map((m) => m.reaction.id)).toEqual(reactions.slice(0, 4).map((r) => r.id))
    expect(cast[0]).toMatchObject({ characterId: 'mira', detail: 'Mira cast Fireball' })
    // A homebrew spell only matches by name; 3.5e electricity is 5e lightning.
    expect(castMatches(reactions, priest, null, { name: 'fireball', ref: null, srd: null }).map((m) => m.detail)).toEqual(['Someone cast fireball'])
    const bolt35 = spell(compendium35, 'lightning-bolt')
    expect(castMatches([reaction({ trigger: 'damage', target: 'lightning' })], priest, null, { name: 'Lightning Bolt', ref: null, srd: bolt35 })).toHaveLength(1)
  })

  it('finds sources near the party token, at a shop, and dedupes alerts per session or day', () => {
    const pins = [
      { mapId: 'm', x: 100, y: 100, entityKind: 'wiki' as const, entityId: 'temple' },
      { mapId: 'm', x: 500, y: 100, entityKind: 'creature' as const, entityId: 'far' },
      { mapId: 'other', x: 100, y: 100, entityKind: 'creature' as const, entityId: 'elsewhere' },
      { mapId: 'm', x: 110, y: 100, entityKind: 'map' as const, entityId: 'sub' }
    ]
    const trackers = [
      { mapId: 'm', x: 130, y: 140, creatureId: 'priest' },
      { mapId: 'm', x: 120, y: 100, creatureId: null }
    ]
    expect(nearbySources({ mapId: 'm', x: 100, y: 120 }, pins, trackers, 60)).toEqual([
      { kind: 'wiki', id: 'temple' },
      { kind: 'creature', id: 'priest' }
    ])

    const shop = { id: 'shop', data: { fields: { owner: 'Elmar Barthen, a lean balding man' } } }
    expect(shopSources(shop, [{ id: 'e', name: 'Elmar Barthen' }, { id: 'x', name: 'Barthen' }, { id: 'y', name: 'Linene' }])).toEqual([
      { kind: 'wiki', id: 'shop' },
      { kind: 'creature', id: 'e' },
      { kind: 'creature', id: 'x' }
    ])

    expect(dedupeScope('s1', 5000)).toBe('session:s1')
    expect(dedupeScope(null, 1439)).toBe(dedupeScope(null, 0))
    expect(dedupeScope(null, 1440)).not.toBe(dedupeScope(null, 0))

    const r = reaction({ trigger: 'class', target: 'Cleric' })
    const seen = new Set<string>()
    const m = { reaction: r, characterId: 'mira', detail: 'Mira is a Cleric' }
    expect(freshMatches([m, m], 'map', seen)).toHaveLength(1)
    expect(freshMatches([m], 'combat', seen)).toHaveLength(0)
    const castFire = { reaction: r, characterId: 'mira', detail: 'Mira cast Fireball' }
    expect(freshMatches([castFire], 'cast', seen)).toHaveLength(1)
    expect(freshMatches([{ ...castFire, detail: 'Mira cast Fire Bolt' }], 'cast', seen)).toHaveLength(1)

    // After a restart the inbox tells what was already alerted in this scope.
    const alerts = [
      { id: 'a', campaignId: 'c', reactionId: r.id, characterId: 'mira', context: 'map' as const, detail: 'Mira is a Cleric', sessionId: 's1', gameTime: 10, dismissed: false, createdAt: 0 },
      { id: 'b', campaignId: 'c', reactionId: r.id, characterId: 'bran', context: 'map' as const, detail: 'Bran is a Cleric', sessionId: 's0', gameTime: 10, dismissed: false, createdAt: 0 }
    ]
    const restored = seenFromAlerts(alerts, [r], dedupeScope('s1', 10), 's1')
    expect(freshMatches([m, { ...m, characterId: 'bran', detail: 'Bran is a Cleric' }], 'map', restored).map((x) => x.characterId)).toEqual(['bran'])
  })

  it('describes reactions in a line', () => {
    expect(describeReaction({ trigger: 'class', target: 'Paladin', attitude: 'hostile' })).toBe('Hostile to Paladins')
    expect(describeReaction({ trigger: 'species', target: 'Elf', attitude: 'wary' })).toBe('Wary of Elves')
    expect(describeReaction({ trigger: 'school', target: 'Necromancy', attitude: 'afraid' })).toBe('Afraid of Necromancy magic')
    expect(describeReaction({ trigger: 'character', target: '', attitude: 'friendly' }, 'Mira')).toBe('Friendly to Mira')
    expect(describeReaction({ trigger: 'spell', target: 'Fireball', attitude: 'curious' })).toBe('Curious about the spell Fireball')
  })
})

/* ------------------------------- import ------------------------------ */

describe('importing lore reactions', () => {
  it('normalizes reactions: aliases, nested loreReactions and warnings', () => {
    const { bundle, warnings } = normalizeBundle({
      name: 'Doc',
      creatures: [{ name: 'Sister Garaele', kind: 'npc', loreReactions: [{ trigger: 'race', target: 'Elves', attitude: 'friendly', reaction: 'Smiles.' }] }],
      wiki: [{ title: 'Temple', type: 'location', loreReactions: [{ trigger: 'magic-school', target: 'necromancy', attitude: 'hostile', reaction: 'Bells ring.' }] }],
      quests: [{ title: 'The Banshee', loreReactions: [{ trigger: 'background', target: 'Acolyte', attitude: 'curious', reaction: 'A clue.' }] }],
      reactions: [
        { source: 'Temple', trigger: 'item', target: 'Holy symbol of Bane', attitude: 'scared', reaction: 'The doors shut.', check: 'DC 12 Wisdom' },
        { source: '', trigger: 'class', target: 'Paladin', reaction: 'x' },
        { source: 'Temple', trigger: 'smell', target: 'x', reaction: 'x' },
        { source: 'Temple', trigger: 'class', target: '', reaction: 'x' },
        { source: 'Temple', trigger: 'pc', target: 'Mira', attitude: 'wary', reaction: 'Watches her.' }
      ]
    })
    const r = bundle.reactions
    expect(r).toHaveLength(5)
    expect(r.find((x) => x.source === 'Sister Garaele')).toMatchObject({ sourceKind: 'creature', trigger: 'species', target: 'Elves', attitude: 'friendly' })
    expect(r.find((x) => x.trigger === 'school')).toMatchObject({ source: 'Temple', sourceKind: 'wiki', target: 'necromancy', attitude: 'hostile' })
    expect(r.find((x) => x.source === 'The Banshee')).toMatchObject({ sourceKind: 'quest', trigger: 'trait', attitude: 'curious' })
    expect(r.find((x) => x.trigger === 'item')).toMatchObject({ sourceKind: null, attitude: 'afraid', check: 'DC 12 Wisdom' })
    expect(r.find((x) => x.trigger === 'character')).toMatchObject({ target: 'Mira', attitude: 'wary' })
    expect(warnings.filter((w) => /reaction/i.test(w))).toHaveLength(3)
    // Merging dedupes the same source, trigger and target.
    const merged = mergeBundles('Both', [bundle, bundle])
    expect(merged.reactions).toHaveLength(5)
  })

  it('reads reaction lines in notes', () => {
    expect(parseReactionLine('- Hostile to Paladins: refuses to speak with them (DC 15 Persuasion)', 'X', 'creature')).toMatchObject({
      trigger: 'class',
      target: 'Paladin',
      attitude: 'hostile',
      reaction: 'refuses to speak with them',
      check: 'DC 15 Persuasion'
    })
    expect(parseReactionLine('- Afraid of fire magic — flees the room', 'X', 'creature')).toMatchObject({ trigger: 'damage', target: 'fire', attitude: 'afraid', reaction: 'flees the room' })
    expect(parseReactionLine('* **Wary** of necromancy: Check: DC 13 Insight', 'X', 'wiki')).toMatchObject({ trigger: 'school', target: 'Necromancy', reaction: '', check: 'DC 13 Insight' })
    expect(parseReactionLine('- Friendly to Elves: offers a room', 'X', 'wiki')).toMatchObject({ trigger: 'species', target: 'Elf' })
    expect(parseReactionLine('- Wary of the item [[Holy symbol of Bane]]: calls the guard', 'X', 'wiki')).toMatchObject({ trigger: 'item', target: 'Holy symbol of Bane' })
    expect(parseReactionLine('- Curious about spell Fireball: asks to see it again', 'X', 'wiki')).toMatchObject({ trigger: 'spell', target: 'Fireball' })
    expect(parseReactionLine('- Hostile to pc Mira: owes her money', 'X', 'quest')).toMatchObject({ trigger: 'pc', target: 'Mira' })
    expect(parseReactionLine('- Friendly to the Harpers: shares news', 'X', 'creature')).toMatchObject({ trigger: 'trait', target: 'the Harpers' })
    expect(parseReactionLine('- Likes cheese', 'X', 'creature')).toBeNull()
    expect(parseReactionLine('Hostile to Paladins: not a list line', 'X', 'creature')).toBeNull()

    const md = ['# Garaele', 'Hostile to Paladins: in prose, ignored', '## Reactions', '- Hostile to Paladins: glares', '- Friendly to Elves: smiles', '## Secrets', '- Hostile to Rogues: not a reaction section'].join('\n')
    expect(reactionsInMarkdown(md, 'Garaele', 'creature').map((r) => r.target)).toEqual(['Paladin', 'Elf'])

    const { bundle } = notesToBundle(
      [
        { path: 'NPCs/Sister Garaele.md', text: '---\ntype: npc\n---\nAn elf priestess.\n\n### Lore reactions\n- Afraid of necromancy: hides in the shrine\n' },
        { path: 'Places/Temple.md', text: '#location\nA temple.\n\n## Reactions\n1. Hostile to the item Holy symbol of Bane: the doors shut (DC 12 Wisdom)\n' }
      ],
      'Vault'
    )
    expect(bundle.reactions.map((r) => [r.source, r.sourceKind, r.trigger, r.target])).toEqual([
      ['Sister Garaele', 'creature', 'school', 'Necromancy'],
      ['Temple', 'wiki', 'item', 'Holy symbol of Bane']
    ])
  })

  it('applies reactions: world sources, item pages, quests and PCs in a campaign, warnings', () => {
    const w = makeWorld('World')
    const campaignId = repo.createCampaign(w.db, { name: 'C' }).id
    repo.createCharacter(w.db, campaignId, { name: 'Mira', classes: 'Cleric 3' })
    repo.createCreature(w.db, { kind: 'npc', name: 'Old Toblen' })
    const { bundle } = normalizeBundle({
      name: 'Doc',
      wiki: [
        { title: 'Temple', type: 'location' },
        { title: 'Holy symbol of Bane', type: 'item' }
      ],
      quests: [{ title: 'The Banshee' }],
      reactions: [
        { source: 'Temple', trigger: 'item', target: 'holy symbol of bane', attitude: 'hostile', reaction: 'The doors shut.' },
        { source: 'Old Toblen', trigger: 'class', target: 'Bard', attitude: 'friendly', reaction: 'Free ale.' },
        { source: 'The Banshee', trigger: 'school', target: 'Necromancy', attitude: 'afraid', reaction: 'She flees.' },
        { source: 'Temple', trigger: 'character', target: 'Mira', attitude: 'friendly', reaction: 'Knows her.' },
        { source: 'Temple', trigger: 'character', target: 'Nobody', attitude: 'friendly', reaction: 'x' },
        { source: 'Nowhere', trigger: 'class', target: 'Bard', attitude: 'friendly', reaction: 'x' }
      ]
    })
    const res = applyBundle(w.db, w.dir, campaignId, bundle)
    expect(res.counts.reactions).toBe(4)
    expect(res.warnings.some((x) => x.includes('Nowhere'))).toBe(true)
    expect(res.warnings.some((x) => x.includes('Nobody'))).toBe(true)
    const list = repo.listReactions(w.db, campaignId)
    const page = repo.listWikiPages(w.db).find((p) => p.title === 'Holy symbol of Bane')!
    expect(list.find((r) => r.trigger === 'item')).toMatchObject({ campaignId: null, sourceKind: 'wiki', targetRef: page.id })
    expect(list.find((r) => r.trigger === 'class')).toMatchObject({ campaignId: null, sourceKind: 'creature' })
    expect(list.find((r) => r.trigger === 'school')).toMatchObject({ campaignId, sourceKind: 'quest' })
    expect(list.find((r) => r.trigger === 'character')).toMatchObject({ campaignId, target: 'Mira' })

    // On the World Hub, quest and PC reactions need a campaign.
    const w2 = makeWorld('Hub')
    const res2 = applyBundle(w2.db, w2.dir, null, bundle)
    expect(res2.counts.reactions).toBe(1)
    expect(res2.warnings.some((x) => /campaign/i.test(x))).toBe(true)
  })

  it('review rows follow a renamed source', () => {
    const b = emptyBundle('Doc')
    b.creatures.push({ name: 'Garaele', kind: 'npc', roleplay: emptyRoleplay(), stats: null, notes: '', tags: [] })
    b.reactions.push({ source: 'Garaele', sourceKind: 'creature', trigger: 'class', target: 'Paladin', attitude: 'hostile', reaction: 'Glares.', check: 'DC 15 Persuasion' })
    const none: ExistingNames = { wiki: new Set(), creature: new Set(), quest: new Set(), table: new Set(), map: new Set() }
    const rows = toReview(b, [], none)
    const r = rows.find((x) => x.kind === 'reaction')!
    expect(r).toMatchObject({ name: 'Garaele', text: 'Glares.', include: true })
    expect(reviewSummary(r)).toContain('Hostile')
    const out = fromReview(rows.map((x) => (x.kind === 'npc' ? { ...x, name: 'Sister Garaele' } : { ...x, text: 'Glares at them.' })), 'Doc')
    expect(out.reactions).toEqual([{ source: 'Sister Garaele', sourceKind: 'creature', trigger: 'class', target: 'Paladin', attitude: 'hostile', reaction: 'Glares at them.', check: 'DC 15 Persuasion' }])
  })
})
