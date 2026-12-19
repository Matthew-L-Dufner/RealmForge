import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import Database from 'better-sqlite3'
import { drizzle } from 'drizzle-orm/better-sqlite3'
import { afterEach, describe, expect, it } from 'vitest'
import type { WorldDb } from '../src/main/db/client'
import { runMigrations } from '../src/main/db/migrate'
import * as repo from '../src/main/db/repo'
import * as schema from '../src/main/db/schema'
import { applyBundle } from '../src/main/services/bundleImporter'
import { buildCampaignPackage } from '../src/main/services/campaignPackage'
import { analyzeDocument } from '../src/renderer/lib/docAnalyzer'
import { recognizeHomebrew } from '../src/renderer/lib/homebrewImport'
import { fromReview, reviewSummary, toReview } from '../src/renderer/lib/importReview'
import { castMatches } from '../src/renderer/lib/lore'
import { notesToBundle } from '../src/renderer/lib/notesImport'
import { hitDieFor } from '../src/renderer/lib/variantRules'
import { WIKI_META, WORLD_WIKI_TYPES, HOMEBREW_WIKI_TYPES } from '../src/renderer/lib/wiki'
import { ANALYSIS_JSON_SCHEMA } from '../src/shared/bundleGuide'
import type { LoreReactionRecord, WikiPageRecord, WikiType } from '../src/shared/domain'
import { WIKI_TYPES } from '../src/shared/domain'
import {
  homebrewCasters,
  homebrewFieldsFrom,
  homebrewHitDice,
  homebrewItemAsSrd,
  homebrewSpecies,
  homebrewSpell,
  homebrewSpellAsSrd,
  homebrewSpellRef,
  mentionsName,
  namesHomebrew,
  parseCasterProgression,
  parseHitDie,
  parseHomebrewSpellRef,
  parseSpellLevel
} from '../src/shared/homebrew'
import { normalizeBundle } from '../src/shared/importBundle'
import { markdownToDoc } from '../src/shared/markdown'
import { emptySpellcasting, parseClasses, slotsForClasses, withAutoSlots, withHomebrewSpells } from '../src/shared/spellcasting'

/* Synthetic homebrew only (the repository is public). */
let pid = 0
const page = (type: WikiType, title: string, fields: Record<string, string> = {}, p: Partial<WikiPageRecord> = {}): WikiPageRecord =>
  ({
    id: `p${++pid}`,
    worldId: 'w',
    parentId: null,
    type,
    title,
    content: markdownToDoc(''),
    data: { fields, inventory: [] },
    tags: [],
    sortOrder: 0,
    createdAt: 0,
    updatedAt: 0,
    ...p
  }) as WikiPageRecord

const latticeSage = page('class', 'Lattice Sage', { hitDie: 'd8', caster: 'Full caster', spellAbility: 'Intelligence' })
const thornwarden = page('class', 'Thornwarden', { hitDie: '1d10', caster: 'Half caster' })
const hollowSinger = page('class', 'Hollow Singer', { hitDie: 'd8', caster: 'Pact magic' })
const glimmerKnight = page('subclass', 'Glimmersteel Knight', { className: 'Fighter', caster: 'Third caster', gainedAt: '3' })
const pages = [latticeSage, thornwarden, hollowSinger, glimmerKnight]
const casters = homebrewCasters(pages)

describe('homebrew library types', () => {
  it('adds spell, class, subclass, species and feat wiki types in their own group', () => {
    expect(WIKI_TYPES).toEqual(expect.arrayContaining(['spell', 'class', 'subclass', 'species', 'feat']))
    for (const t of WIKI_TYPES) expect(WIKI_META[t]).toBeDefined()
    expect(HOMEBREW_WIKI_TYPES.every((t) => t === 'item' || WIKI_META[t].group === 'homebrew')).toBe(true)
    expect(WORLD_WIKI_TYPES.every((t) => WIKI_META[t].group === 'world')).toBe(true)
    // Magic items are listed in both sections.
    expect(HOMEBREW_WIKI_TYPES).toContain('item')
    expect(WORLD_WIKI_TYPES).toContain('item')
    // Toggles store "yes" or "".
    expect(WIKI_META.spell.fields.filter((f) => f.kind === 'toggle').map((f) => f.key)).toEqual(['concentration', 'ritual'])
  })

  it('reads caster types, hit dice and spell levels written loosely', () => {
    expect(parseCasterProgression('Full caster')).toBe('full')
    expect(parseCasterProgression('half, rounded up')).toBe('halfUp')
    expect(parseCasterProgression('1/3')).toBe('third')
    expect(parseCasterProgression('Warlock-style pact magic')).toBe('pact')
    expect(parseCasterProgression('')).toBe('none')
    expect(parseCasterProgression('None')).toBe('none')
    expect(parseHitDie('d10')).toBe(10)
    expect(parseHitDie('1d12 per level')).toBe(12)
    expect(parseHitDie('')).toBeNull()
    expect(parseSpellLevel('Cantrip')).toBe(0)
    expect(parseSpellLevel('3rd-level')).toBe(3)
    expect(parseSpellLevel('Level 7')).toBe(7)
  })

  it('matches names as whole words', () => {
    expect(mentionsName('Glimmersteel Knight', 'Fighter (Glimmersteel Knight) 5')).toBe(true)
    expect(mentionsName('Sage', 'Lattice Sage 3')).toBe(true)
    expect(mentionsName('Sage', 'Sagebrush 3')).toBe(false)
    expect(namesHomebrew('Wizard 5', casters)).toBe(false)
    expect(namesHomebrew('Thornwarden 4 / Rogue 1', casters)).toBe(true)
  })
})

describe('homebrew classes: spell slots and hit dice', () => {
  it('gives slots by caster type, alone and in a multiclass', () => {
    expect(slotsForClasses('Lattice Sage 5', 5, '2024', casters).slots.slice(0, 3)).toEqual([4, 3, 2])
    // Without the library the class is unknown: no slots (as before).
    expect(slotsForClasses('Lattice Sage 5', 5, '2024').slots[0]).toBe(0)
    // Half caster: 2024 rounds up (level 3 → caster level 2), 2014 gets nothing at level 1.
    expect(slotsForClasses('Thornwarden 3', 3, '2024', casters).slots.slice(0, 2)).toEqual([3, 0])
    expect(slotsForClasses('Thornwarden 1', 1, '2014', casters).slots[0]).toBe(0)
    // Multiclass: Wizard 3 + Lattice Sage 2 = caster level 5.
    expect(slotsForClasses('Wizard 3 / Lattice Sage 2', 5, '2024', casters).slots.slice(0, 3)).toEqual([4, 3, 2])
    // Pact magic.
    expect(slotsForClasses('Hollow Singer 3', 3, '2024', casters).pact).toEqual({ level: 2, max: 2 })
  })

  it('lets a homebrew subclass make a non-caster class a caster', () => {
    expect(parseClasses('Fighter (Glimmersteel Knight) 3', 3, casters)).toEqual([{ name: 'fighter', level: 3, progression: 'third' }])
    expect(slotsForClasses('Fighter (Glimmersteel Knight) 3', 3, '2024', casters).slots[0]).toBe(2)
    // A subclass tied to another class does nothing for this one.
    expect(parseClasses('Barbarian (Glimmersteel Knight) 3', 3, casters)[0]!.progression).toBe('none')
    // Plain fighters stay non-casters.
    expect(slotsForClasses('Fighter 3', 3, '2024', casters).slots[0]).toBe(0)
  })

  it('a homebrew class may replace an SRD class of the same name', () => {
    const custom = homebrewCasters([page('class', 'Wizard', { hitDie: 'd8', caster: 'Half caster' })])
    expect(parseClasses('Wizard 4', 4, custom)[0]!.progression).toBe('half')
    expect(parseClasses('Wizard 4', 4)[0]!.progression).toBe('full')
  })

  it('recomputes auto slots and keeps them off when autoSlots is off', () => {
    const sc = { ...emptySpellcasting(), autoSlots: true }
    expect(withAutoSlots(sc, 'Lattice Sage 3', 3, '2024', casters).slots.slice(0, 2)).toEqual([4, 2])
    const manual = { ...emptySpellcasting(), autoSlots: false }
    expect(withAutoSlots(manual, 'Lattice Sage 3', 3, '2024', casters)).toBe(manual)
  })

  it('gives hit dice for level-up HP', () => {
    const extra = homebrewHitDice(casters)
    expect(extra).toEqual({ 'Lattice Sage': 8, Thornwarden: 10, 'Hollow Singer': 8 })
    expect(hitDieFor('Lattice Sage 4', '5.5e', { extra })).toBe(8)
    expect(hitDieFor('Fighter 2 / Thornwarden 3', '5.5e', { extra, before: 'Fighter 2 / Thornwarden 2' })).toBe(10)
    expect(hitDieFor('Lattice Sage 4', '5.5e')).toBeNull()
  })

  it('reads a species page', () => {
    expect(homebrewSpecies(page('species', 'Thornkin', { speed: '35 ft.', size: 'Medium' }))).toMatchObject({ name: 'Thornkin', speed: 35, size: 'Medium' })
  })
})

describe('homebrew spells', () => {
  const frost = page('spell', 'Lattice Frost', { level: '2nd', school: 'Evocation', duration: 'Concentration, up to 1 minute', damage: 'Cold, force', classes: 'Wizard, Lattice Sage' })

  it('reads a spell page', () => {
    const s = homebrewSpell(frost)
    expect(s).toMatchObject({ name: 'Lattice Frost', level: 2, school: 'Evocation', concentration: true, ritual: false, damage: ['cold', 'force'], classes: ['Wizard', 'Lattice Sage'] })
    expect(homebrewSpell(page('spell', 'Glow', { level: 'Cantrip', concentration: 'yes' })).concentration).toBe(true)
  })

  it('refers to spell pages as wiki:<id>', () => {
    expect(homebrewSpellRef('abc-1')).toBe('wiki:abc-1')
    expect(parseHomebrewSpellRef('wiki:abc-1')).toBe('abc-1')
    expect(parseHomebrewSpellRef('spell:5.2:fireball')).toBeNull()
    expect(parseHomebrewSpellRef('wiki:../x')).toBeNull()
    expect(parseHomebrewSpellRef(null)).toBeNull()
  })

  it('keeps characters’ copies in step with the page', () => {
    const sc = {
      ...emptySpellcasting(),
      spells: [
        { ref: homebrewSpellRef(frost.id), name: 'Old name', level: 1, prepared: true, concentration: false },
        { ref: null, name: 'Custom', level: 1, prepared: true, concentration: false }
      ],
      concentration: { name: 'Old name', ref: homebrewSpellRef(frost.id), since: 0 }
    }
    const next = withHomebrewSpells(sc, [frost])
    expect(next.spells.find((s) => s.ref)).toMatchObject({ name: 'Lattice Frost', level: 2, concentration: true })
    expect(next.concentration?.name).toBe('Lattice Frost')
    // Unchanged → the same object (no save).
    expect(withHomebrewSpells(next, [frost])).toBe(next)
    // A deleted page leaves the copy as it was.
    expect(withHomebrewSpells(next, [])).toBe(next)
  })

  it('casts trigger lore reactions by school and damage type', () => {
    const r = (p: Partial<LoreReactionRecord>): LoreReactionRecord =>
      ({ id: `r${++pid}`, worldId: 'w', campaignId: null, sourceKind: 'creature', sourceId: 'dryad', targetRef: null, target: '', attitude: 'hostile', reaction: 'Flees', check: '', muted: false, sortOrder: 0, createdAt: 0, updatedAt: 0, ...p }) as LoreReactionRecord
    const reactions = [r({ trigger: 'damage', target: 'cold' }), r({ trigger: 'school', target: 'Evocation' }), r({ trigger: 'damage', target: 'fire' })]
    const srd = homebrewSpellAsSrd(frost, 'A lattice of frost.')
    const hits = castMatches(reactions, [{ kind: 'creature', id: 'dryad' }], { id: 'pc', name: 'Ilsa' }, { name: frost.title, ref: homebrewSpellRef(frost.id), srd })
    expect(hits.map((h) => h.reaction.target)).toEqual(['cold', 'Evocation'])
  })

  it('lists item pages in the SRD item shape', () => {
    const it1 = homebrewItemAsSrd(page('item', 'Glimmersteel Locket', { itemType: 'Wondrous Item', rarity: 'Rare', attunement: 'No', value: '800 gp' }))
    expect(it1).toMatchObject({ name: 'Glimmersteel Locket', rarity: 'Rare', attunement: '', price: '800 gp', subtitle: 'Wondrous Item, rare' })
    expect(homebrewItemAsSrd(page('item', 'Thorn Ring', { attunement: 'Requires attunement by a druid' })).attunement).toBe('Requires attunement by a druid')
  })
})

describe('homebrew in bundles and review', () => {
  it('reads homebrew arrays, entry-level fields and aliases', () => {
    const { bundle, warnings } = normalizeBundle({
      format: 'realmforge',
      version: 1,
      spells: [{ title: 'Lattice Frost', level: 2, casting_time: '1 action', concentration: true, classes: ['Wizard', 'Lattice Sage'], content: 'A lattice of frost.' }],
      classes: [{ title: 'Lattice Sage', hit_die: 'd8', casterType: 'Full caster' }],
      subclasses: [{ title: 'Glimmersteel Knight', class: 'Fighter', fields: { caster: 'Third caster' } }],
      species: [{ title: 'Thornkin', type: 'Plant', speed: '35 ft.' }],
      feats: [{ title: 'Hollow-Speech Adept', prerequisites: 'Level 4+', repeatable: false, fields: { 'Ability Increase': 'Wisdom +1' } }],
      wiki: [{ title: 'Glow', type: 'spell', fields: { Level: 'Cantrip', 'Casting Time': '1 bonus action' } }]
    })
    expect(warnings).toEqual([])
    const byTitle = (t: string) => bundle.wiki.find((w) => w.title === t)!
    expect(byTitle('Lattice Frost')).toMatchObject({ type: 'spell', fields: { level: '2', castingTime: '1 action', concentration: 'yes', classes: 'Wizard, Lattice Sage' } })
    expect(byTitle('Lattice Sage')).toMatchObject({ type: 'class', fields: { hitDie: 'd8', caster: 'Full caster' } })
    expect(byTitle('Glimmersteel Knight')).toMatchObject({ type: 'subclass', fields: { className: 'Fighter', caster: 'Third caster' } })
    expect(byTitle('Thornkin')).toMatchObject({ type: 'species', fields: { creatureType: 'Plant', speed: '35 ft.' } })
    expect(byTitle('Hollow-Speech Adept').fields).toEqual({ prerequisite: 'Level 4+', abilityIncrease: 'Wisdom +1' })
    expect(byTitle('Glow').fields).toEqual({ level: 'Cantrip', castingTime: '1 bonus action' })
  })

  it('leaves other wiki types’ fields alone', () => {
    expect(homebrewFieldsFrom('location', { level: 3 }, { kind: 'Town' })).toEqual({ kind: 'Town' })
  })

  it('round-trips homebrew rows through the review', () => {
    const { bundle } = normalizeBundle({ format: 'realmforge', version: 1, spells: [{ title: 'Lattice Frost', level: 2, school: 'Evocation', concentration: true }], classes: [{ title: 'Lattice Sage', hitDie: 'd8', caster: 'Full caster' }] })
    const none = () => new Set<string>()
    const rows = toReview(bundle, [], { wiki: none(), creature: none(), quest: none(), table: none(), map: none() })
    expect(rows.map((r) => r.kind).sort()).toEqual(['class', 'spell'])
    const spellRow = rows.find((r) => r.kind === 'spell')!
    expect(reviewSummary(spellRow)).toMatch(/2nd|Level 2|level 2/i)
    expect(reviewSummary(rows.find((r) => r.kind === 'class')!)).toMatch(/Full caster/)
    const out = fromReview(rows, 'x')
    expect(out.wiki.map((w) => [w.title, w.type, w.fields])).toEqual(
      expect.arrayContaining([
        ['Lattice Frost', 'spell', expect.objectContaining({ level: '2', concentration: 'yes' })],
        ['Lattice Sage', 'class', { hitDie: 'd8', caster: 'Full caster' }]
      ])
    )
  })

  it('the Claude schema allows the homebrew types and fields', () => {
    const wiki = (ANALYSIS_JSON_SCHEMA as unknown as { properties: { wiki: { items: { properties: { type: { enum: string[] }; fields: { properties: Record<string, unknown>; required: string[] } } } } } }).properties.wiki.items.properties
    expect(wiki.type.enum).toEqual(expect.arrayContaining(['spell', 'class', 'subclass', 'species', 'feat']))
    for (const k of ['castingTime', 'hitDie', 'caster', 'className', 'creatureType', 'prerequisite']) expect(wiki.fields.properties[k]).toBeDefined()
    // Strict structured output: every property is required, none twice.
    expect(new Set(wiki.fields.required).size).toBe(wiki.fields.required.length)
    expect(wiki.fields.required.sort()).toEqual(Object.keys(wiki.fields.properties).sort())
  })
})

describe('homebrew in documents and notes', () => {
  it('recognizes a spell block', () => {
    const g = recognizeHomebrew('Lattice Frost', [
      '2nd-level evocation (ritual)',
      'Casting Time: 1 action',
      'Range: 60 feet',
      'Components: V, S, M (a shard of glimmersteel)',
      'Duration: Concentration, up to 1 minute',
      'Each creature in a 10-foot cube must make a Constitution saving throw, taking 3d8 cold damage on a failed save.'
    ])!
    expect(g.type).toBe('spell')
    expect(g.fields).toEqual({
      level: '2',
      school: 'Evocation',
      ritual: 'yes',
      castingTime: '1 action',
      range: '60 feet',
      components: 'V, S, M (a shard of glimmersteel)',
      duration: 'Concentration, up to 1 minute',
      concentration: 'yes',
      damage: 'cold',
      save: 'Constitution'
    })
    expect(g.used.sort()).toEqual([0, 1, 2, 3, 4])
    // 2024 layout with bold labels and classes in the level line.
    const n = recognizeHomebrew('Glow', ['Evocation Cantrip (Wizard, Lattice Sage)', '**Casting Time:** Bonus Action', '**Range:** Self', '**Components:** V', '**Duration:** 1 hour'])!
    expect(n.fields).toMatchObject({ level: 'Cantrip', school: 'Evocation', classes: 'Wizard, Lattice Sage', castingTime: 'Bonus Action', range: 'Self' })
  })

  it('recognizes classes, subclasses, species and feats', () => {
    const cls = recognizeHomebrew('Core Lattice Sage Traits', ['Primary Ability | Intelligence', 'Hit Point Die | D8 per Lattice Sage level', 'Saving Throw Proficiencies | Intelligence and Wisdom', 'The lattice sage is a full caster.'])!
    expect(cls).toMatchObject({ type: 'class', title: 'Lattice Sage', fields: { hitDie: 'd8', primaryAbility: 'Intelligence', saves: 'Intelligence and Wisdom', caster: 'Full caster' } })
    const sub = recognizeHomebrew('Glimmersteel Knight (Fighter Subclass)', ['You weave glimmersteel into your blade and learn spells as a third caster.'])!
    expect(sub).toMatchObject({ type: 'subclass', title: 'Glimmersteel Knight', fields: { className: 'Fighter', caster: 'Third caster' } })
    const sp = recognizeHomebrew('Thornkin', ['Creature Type: Plant', 'Size: Medium', 'Speed: 35 feet', 'You have Darkvision with a range of 60 feet.', 'Thornkin are a species of the Thornwild.'])!
    expect(sp).toMatchObject({ type: 'species', fields: { creatureType: 'Plant', size: 'Medium', speed: '35 feet', darkvision: '60 ft.' } })
    const feat = recognizeHomebrew('Hollow-Speech Adept', ['Origin Feat', 'You gain the following benefits. Repeatable.'])!
    expect(feat).toMatchObject({ type: 'feat', fields: { category: 'Origin', repeatable: 'yes' } })
  })

  it('does not take quests, stat blocks or places for homebrew', () => {
    expect(recognizeHomebrew('Find the Locket', ['Prerequisite: the party has met the mayor.', 'The mayor offers 50 gp to recover it.'])).toBeNull()
    expect(recognizeHomebrew('Thorn Beast', ['Armor Class 13', 'Hit Points 22', 'Size: Large', 'Speed: 40 ft.'])).toBeNull()
    expect(recognizeHomebrew('Valdorn Gate', ['The gate stands 40 feet tall.', 'Range: the walls cover the river.'])).toBeNull()
  })

  it('turns homebrew sections of a document into homebrew entries', () => {
    const { bundle, notes } = analyzeDocument(
      [
        { text: 'Lattice Frost', level: 2 },
        { text: '2nd-level evocation\nCasting Time: 1 action\nRange: 60 feet\nComponents: V, S\nDuration: Instantaneous\nA lattice of frost deals 3d8 cold damage to each creature in a 10-foot cube.', level: 0 },
        { text: 'The Valdorn Inn', level: 2 },
        { text: 'A cozy tavern by the river, where travelers rest and trade news from the Hollow Reaches.', level: 0 }
      ],
      'Homebrew handbook'
    )
    const spell = bundle.wiki.find((w) => w.title === 'Lattice Frost')!
    expect(spell.type).toBe('spell')
    expect(spell.fields).toMatchObject({ level: '2', castingTime: '1 action', damage: 'cold' })
    // The lines read into fields aren't repeated in the text.
    expect(spell.content).not.toMatch(/Casting Time/)
    expect(spell.content).toMatch(/lattice of frost/)
    expect(notes.find((n) => n.name === 'Lattice Frost')).toMatchObject({ kind: 'spell', confidence: 'high' })
    expect(bundle.wiki.find((w) => w.title === 'The Valdorn Inn')!.type).toBe('location')
  })

  it('reads homebrew notes from folders, front matter and their lines', () => {
    const { bundle } = notesToBundle(
      [
        { path: 'Vault/Spells/Lattice Frost.md', text: '---\nlevel: 2\nschool: Evocation\ncasting time: 1 action\n---\nA lattice of frost.' },
        { path: 'Vault/Classes/Lattice Sage.md', text: '---\nhit die: d8\ncaster: Full caster\n---\nScholars of the Lattice.' },
        { path: 'Vault/Homebrew/Glow.md', text: '# Glow\n\nEvocation cantrip\n\n**Casting Time:** 1 bonus action\n**Range:** Self\n**Components:** V\n**Duration:** 1 hour\n\nYou shed light.' },
        { path: 'Vault/Feats/Hollow-Speech Adept.md', text: '---\ntype: feat\ncategory: Origin\n---\nYou gain the Hollow-Speech.' },
        { path: 'Vault/Lore/History of Valdorn.md', text: 'Valdorn was founded long ago.' }
      ],
      'Vault'
    )
    const byTitle = (t: string) => bundle.wiki.find((w) => w.title === t)
    expect(byTitle('Lattice Frost')).toMatchObject({ type: 'spell', fields: { level: '2', school: 'Evocation', castingTime: '1 action' } })
    expect(byTitle('Lattice Sage')).toMatchObject({ type: 'class', fields: { hitDie: 'd8', caster: 'Full caster' } })
    expect(byTitle('Glow')).toMatchObject({ type: 'spell', fields: { level: 'Cantrip', castingTime: '1 bonus action', range: 'Self' } })
    expect(byTitle('Glow')!.content).not.toMatch(/Casting Time/)
    expect(byTitle('Hollow-Speech Adept')).toMatchObject({ type: 'feat', fields: { category: 'Origin' } })
    expect(byTitle('History of Valdorn')!.type).toBe('lore')
    expect(bundle.houseRules).toEqual([])
  })
})

/* ------------------------------- database -------------------------------- */

interface World {
  dir: string
  sqlite: Database.Database
  db: WorldDb
}
const opened: World[] = []
function makeWorld(name: string): World {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'rf-homebrew-'))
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

describe('homebrew in the world database', () => {
  it('stores homebrew pages, gives new characters slots from homebrew classes, and exports the library with campaigns', () => {
    const w = makeWorld('Valdorn')
    const campaignId = repo.createCampaign(w.db, { name: 'Hollow Reaches' }).id
    const { bundle } = normalizeBundle({
      format: 'realmforge',
      version: 1,
      classes: [{ title: 'Lattice Sage', hitDie: 'd8', caster: 'Full caster' }],
      spells: [{ title: 'Lattice Frost', level: 2 }],
      species: [{ title: 'Thornkin', speed: '35 ft.' }],
      wiki: [{ title: 'Unused Tower', type: 'location' }]
    })
    applyBundle(w.db, w.dir, campaignId, bundle)
    const wiki = repo.listWikiPages(w.db)
    expect(wiki.find((p) => p.title === 'Lattice Sage')).toMatchObject({ type: 'class', data: { fields: { hitDie: 'd8', caster: 'Full caster' } } })

    const pc = repo.createCharacter(w.db, campaignId, { name: 'Ilsa', classes: 'Lattice Sage 3', level: 3 })
    expect(pc.spellcasting.slots.slice(0, 2)).toEqual([4, 2])

    const pkg = buildCampaignPackage(w.db, w.dir, campaignId)
    const titles = pkg.world.wiki.map((p) => p.title).sort()
    // The library goes with the campaign; unused world pages don't.
    expect(titles).toEqual(['Lattice Frost', 'Lattice Sage', 'Thornkin'])
  })
})
