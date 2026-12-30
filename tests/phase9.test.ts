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
import { applyBundle } from '../src/main/services/bundleImporter'
import compendium51 from '../src/renderer/data/compendium-5.1.json'
import compendium52 from '../src/renderer/data/compendium-5.2.json'
import { characterFromFormFields } from '../src/renderer/lib/characterSheet'
import {
  COMPENDIUM_LINK_TOKEN,
  fillCharacterSpells,
  filterItems,
  filterSpells,
  findSpellByName,
  groupByLevel,
  itemPageFields,
  itemPageMarkdown,
  itemValueGp,
  splitDice,
  textBlocks
} from '../src/renderer/lib/compendium'
import { compendiumId, editionForRules, parseCompendiumId, rarityTier, spellLevelLabel, type Compendium } from '../src/shared/compendium'
import { normalizeBundle } from '../src/shared/importBundle'
import { markdownToDoc } from '../src/shared/markdown'
import { extractLinks, isEntityKind } from '../src/shared/richtext'
import {
  castableLevels,
  castSpell,
  emptySpellcasting,
  hasSpellcasting,
  normalizeSpellcasting,
  ordinal,
  parseClasses,
  restSpellcasting,
  slotsForClasses,
  spellRulesFor,
  withAutoSlots,
  type Spellcasting
} from '../src/shared/spellcasting'

const c51 = compendium51 as Compendium
const c52 = compendium52 as Compendium

describe('bundled compendium', () => {
  it('has SRD 5.1 and 5.2 spells and magic items with unique, parseable ids', () => {
    for (const c of [c51, c52]) {
      expect(c.spells.length).toBeGreaterThan(300)
      expect(c.items.length).toBeGreaterThan(250)
      for (const kind of ['spell', 'item'] as const) {
        const list = kind === 'spell' ? c.spells : c.items
        const ids = list.map((x) => compendiumId(kind, c.edition, x.slug))
        expect(new Set(ids).size).toBe(ids.length)
        for (const id of ids) expect(parseCompendiumId(id)).toMatchObject({ type: kind, edition: c.edition })
      }
    }
    const fireball = c52.spells.find((s) => s.slug === 'fireball')!
    expect(fireball).toMatchObject({ name: 'Fireball', level: 3, school: 'Evocation', concentration: false })
    expect(fireball.classes).toContain('Wizard')
    expect(c51.spells.find((s) => s.slug === 'bless')).toMatchObject({ concentration: true, level: 1 })
    expect(c51.items.find((i) => i.slug === 'cloak-of-protection')).toMatchObject({ rarity: 'Uncommon', attunement: 'requires attunement' })
  })

  it('parses ids, maps rules to editions and labels spell levels', () => {
    expect(parseCompendiumId('spell:5.2:fireball')).toEqual({ type: 'spell', edition: '5.2', slug: 'fireball' })
    expect(parseCompendiumId('spell:5.3:fireball')).toBeNull()
    expect(parseCompendiumId('monster:5.2:goblin')).toBeNull()
    expect(parseCompendiumId('item:5.1:../../etc')).toBeNull()
    expect(isEntityKind('compendium')).toBe(true)
    expect(editionForRules('5.5e')).toBe('5.2')
    expect(editionForRules('5e')).toBe('5.1')
    expect(editionForRules('3.5e')).toBe('3.5')
    expect(editionForRules(null)).toBe('5.2')
    expect(spellLevelLabel({ level: 3, school: 'Evocation' }, '5.2')).toBe('Level 3 Evocation')
    expect(spellLevelLabel({ level: 1, school: 'Abjuration' }, '5.1')).toBe('1st-level abjuration')
    expect(spellLevelLabel({ level: 0, school: 'Evocation' }, '5.1')).toBe('Evocation cantrip')
    expect(rarityTier('Uncommon (+1), Rare (+2), or Very Rare (+3)')).toBe('Uncommon')
    expect(rarityTier('very rare')).toBe('Very Rare')
  })
})

describe('compendium helpers', () => {
  it('splits SRD text into paragraphs, headings and tables', () => {
    const blocks = textBlocks('Intro line\nsame paragraph.\n\n##### Effects\nAfter heading.\n\n| d6 | Effect |\n|---|---|\n| 1 | Fire |\n| 2 | Ice |')
    expect(blocks).toEqual([
      { type: 'p', text: 'Intro line same paragraph.' },
      { type: 'h', text: 'Effects' },
      { type: 'p', text: 'After heading.' },
      { type: 'table', head: ['d6', 'Effect'], rows: [['1', 'Fire'], ['2', 'Ice']] }
    ])
  })

  it('finds dice in prose', () => {
    const segs = splitDice('takes 8d6 Fire damage, or 1d10 + 4 on a hit, but not 3 d6')
    expect(segs.filter((s) => 'roll' in s).map((s) => ('roll' in s ? s.roll : ''))).toEqual(['8d6', '1d10+4'])
    expect(segs.map((s) => s.text).join('')).toBe('takes 8d6 Fire damage, or 1d10 + 4 on a hit, but not 3 d6')
  })

  it('filters and groups spells and items', () => {
    const base = { query: '', level: null, school: '', className: '', concentration: false, ritual: false }
    const conc3 = filterSpells(c52.spells, { ...base, level: 3, concentration: true })
    expect(conc3.length).toBeGreaterThan(5)
    expect(conc3.every((s) => s.level === 3 && s.concentration)).toBe(true)
    expect(filterSpells(c52.spells, { ...base, query: 'fireb' }).map((s) => s.name)).toEqual(['Delayed Blast Fireball', 'Fireball'])
    expect(filterSpells(c52.spells, { ...base, className: 'Warlock', ritual: true }).every((s) => s.ritual && s.classes.includes('Warlock'))).toBe(true)
    const groups = groupByLevel(filterSpells(c52.spells, { ...base, className: 'Wizard' }))
    expect(groups.map(([l]) => l)).toEqual([0, 1, 2, 3, 4, 5, 6, 7, 8, 9])
    const rare = filterItems(c51.items, { query: '', rarity: 'Rare', category: 'Ring', attunement: '' })
    expect(rare.length).toBeGreaterThan(0)
    expect(rare.every((i) => i.category === 'Ring' && rarityTier(i.rarity) === 'Rare')).toBe(true)
    expect(filterItems(c52.items, { query: '', rarity: '', category: '', attunement: 'yes' }).every((i) => i.attunement)).toBe(true)
  })

  it('turns a magic item into a wiki page that links back to the compendium', () => {
    const bag = c52.items.find((i) => i.slug === 'bag-of-holding')!
    expect(itemValueGp(bag)).toBe(400)
    expect(itemPageFields(bag)).toEqual({ itemType: 'Wondrous Item', rarity: 'Uncommon', attunement: '', value: '400 gp' })
    const ref = compendiumId('item', '5.2', bag.slug)
    const doc = markdownToDoc(itemPageMarkdown(bag, '5.2'), (n) => (n === COMPENDIUM_LINK_TOKEN ? { kind: 'compendium', id: ref, label: bag.name } : null))
    expect(extractLinks(doc)).toEqual([{ kind: 'compendium', id: ref }])
    expect(JSON.stringify(doc)).toContain('500 pounds')

    const generic = c52.items.find((i) => i.slug === 'armor')!
    expect(itemValueGp(generic)).toBe(0)
    expect(itemPageFields(generic).rarity).toBe('')
    const ammo = c51.items.find((i) => i.category === 'Ammunition')!
    expect(itemPageFields(ammo).itemType).toBe('Weapon')
    const cloak = c51.items.find((i) => i.slug === 'cloak-of-protection')!
    expect(itemPageFields(cloak).attunement).toBe('Requires attunement')
    // Tables become bullet lists.
    const tabled = c51.items.find((i) => i.desc.includes('|'))!
    expect(itemPageMarkdown(tabled, '5.1')).toMatch(/\n- /)
    expect(itemPageMarkdown(tabled, '5.1')).not.toContain('|')
  })
})

describe('spell slots', () => {
  const slots = (classes: string, level: number, rules: '2014' | '2024' = '2024') => slotsForClasses(classes, level, rules)

  it('parses class strings', () => {
    expect(parseClasses('Wizard 5 / Fighter (Eldritch Knight) 3', 8)).toEqual([
      { name: 'wizard', level: 5, progression: 'full' },
      { name: 'fighter', level: 3, progression: 'third' }
    ])
    expect(parseClasses('Cleric', 7)).toEqual([{ name: 'cleric', level: 7, progression: 'full' }])
    expect(parseClasses('Rogue 4 and Warlock 2', 6).map((c) => c.name)).toEqual(['rogue', 'warlock'])
  })

  it('gives full, half, third and pact casters their slots', () => {
    expect(slots('Wizard 5', 5).slots).toEqual([4, 3, 2, 0, 0, 0, 0, 0, 0])
    expect(slots('Cleric 20', 20).slots).toEqual([4, 3, 3, 3, 3, 2, 2, 1, 1])
    expect(slots('Fighter 10', 10).slots.every((n) => n === 0)).toBe(true)
    // 2024 paladins cast at level 1; 2014 paladins from level 2.
    expect(slots('Paladin 1', 1, '2024').slots[0]).toBe(2)
    expect(slots('Paladin 1', 1, '2014').slots[0]).toBe(0)
    expect(slots('Paladin 5', 5).slots).toEqual([4, 2, 0, 0, 0, 0, 0, 0, 0])
    expect(slots('Artificer 1', 1, '2014').slots[0]).toBe(2)
    expect(slots('Fighter (Eldritch Knight) 3', 3).slots[0]).toBe(2)
    expect(slots('Rogue (Arcane Trickster) 2', 2).slots[0]).toBe(0)
    expect(slots('Warlock 5', 5)).toEqual({ slots: Array(9).fill(0), pact: { level: 3, max: 2 } })
    expect(slots('Warlock 11', 11).pact).toEqual({ level: 5, max: 3 })
    expect(slots('Warlock 1', 1).pact).toEqual({ level: 1, max: 1 })
  })

  it('adds multiclass caster levels (2024 rounds half casters up, 2014 down)', () => {
    // Cleric 3 + Paladin 3: 2014 → 3 + 1 = 4; 2024 → 3 + 2 = 5.
    expect(slots('Cleric 3 / Paladin 3', 6, '2014').slots).toEqual([4, 3, 0, 0, 0, 0, 0, 0, 0])
    expect(slots('Cleric 3 / Paladin 3', 6, '2024').slots).toEqual([4, 3, 2, 0, 0, 0, 0, 0, 0])
    // Warlock levels give pact slots, not regular ones.
    expect(slots('Sorcerer 4 / Warlock 3', 7)).toEqual({ slots: [4, 3, 0, 0, 0, 0, 0, 0, 0], pact: { level: 2, max: 2 } })
    expect(spellRulesFor('5.5e')).toBe('2024')
    expect(spellRulesFor('5e')).toBe('2014')
    expect(spellRulesFor(undefined)).toBe('2024')
  })

  it('recomputes automatic slots and keeps spent slots within them', () => {
    const sc: Spellcasting = { ...emptySpellcasting(), slots: [4, 3, 2, 0, 0, 0, 0, 0, 0], used: [4, 3, 2, 0, 0, 0, 0, 0, 0] }
    const down = withAutoSlots(sc, 'Wizard 3', 3, '2024')
    expect(down.slots).toEqual([4, 2, 0, 0, 0, 0, 0, 0, 0])
    expect(down.used).toEqual([4, 2, 0, 0, 0, 0, 0, 0, 0])
    expect(withAutoSlots(down, 'Wizard 3', 3, '2024')).toBe(down)
    const manual = { ...sc, autoSlots: false }
    expect(withAutoSlots(manual, 'Fighter 1', 1, '2024')).toBe(manual)
  })
})

describe('casting and resting', () => {
  const wizard = (): Spellcasting => withAutoSlots(emptySpellcasting(), 'Wizard 5 / Warlock 2', 7, '2024')
  const bless = { name: 'Bless', ref: 'spell:5.2:bless', concentration: true }
  const hold = { name: 'Hold Person', ref: 'spell:5.2:hold-person', concentration: true }

  it('lists castable slot levels', () => {
    const sc = wizard()
    expect(castableLevels(sc, 0)).toEqual([])
    expect(castableLevels(sc, 3)).toEqual([{ level: 3, pact: false }])
    expect(castableLevels(sc, 1).map((o) => `${o.level}${o.pact ? 'p' : ''}`)).toEqual(['1', '2', '3', '1p'])
  })

  it('spends slots and switches concentration', () => {
    const first = castSpell(wizard(), bless, { level: 1, pact: false }, 100)
    expect(first.spellcasting.used[0]).toBe(1)
    expect(first.spellcasting.concentration).toEqual({ name: 'Bless', ref: 'spell:5.2:bless', since: 100 })
    expect(first.endedConcentration).toBeNull()
    const second = castSpell(first.spellcasting, hold, { level: 1, pact: true }, 110)
    expect(second.spellcasting.pact).toEqual({ level: 1, max: 2, used: 1 })
    expect(second.endedConcentration).toBe('Bless')
    expect(second.spellcasting.concentration?.name).toBe('Hold Person')
    // Casting without a slot (a ritual) spends nothing.
    const free = castSpell(second.spellcasting, { name: 'Detect Magic', ref: null, concentration: true }, null, 120)
    expect(free.spellcasting.used).toEqual(second.spellcasting.used)
    let sc = wizard()
    sc = { ...sc, used: [...sc.slots] }
    expect(() => castSpell(sc, bless, { level: 1, pact: false }, null)).toThrow(/No level 1 slot/)
  })

  it('restores pact slots on a short rest and everything on a long rest', () => {
    let sc = castSpell(wizard(), bless, { level: 2, pact: false }, 0).spellcasting
    sc = castSpell(sc, hold, { level: 1, pact: true }, 0).spellcasting
    const short = restSpellcasting(sc, 'short')
    expect(short.pact?.used).toBe(0)
    expect(short.used[1]).toBe(1)
    expect(short.concentration?.name).toBe('Hold Person')
    const long = restSpellcasting(sc, 'long')
    expect(long.used.every((u) => u === 0)).toBe(true)
    expect(long.concentration).toBeNull()
  })

  it('cleans stored and imported data', () => {
    expect(normalizeSpellcasting(null)).toEqual(emptySpellcasting())
    const sc = normalizeSpellcasting({
      autoSlots: false,
      slots: [2, '3', 99, -1],
      used: [5, 1],
      pact: { level: 12, max: 2, used: 7 },
      spells: [{ name: ' Fireball ', level: 3, prepared: true, ref: 'spell:5.2:fireball' }, { name: '' }, 'junk', { level: 2 }],
      concentration: { name: 'Bless', since: 'x' }
    })
    expect(sc.autoSlots).toBe(false)
    expect(sc.slots.slice(0, 4)).toEqual([2, 3, 9, 0])
    expect(sc.used.slice(0, 2)).toEqual([2, 1])
    expect(sc.pact).toEqual({ level: 9, max: 2, used: 2 })
    expect(sc.spells).toEqual([{ ref: 'spell:5.2:fireball', name: 'Fireball', level: 3, prepared: true, concentration: false }])
    expect(sc.concentration).toEqual({ name: 'Bless', ref: null, since: null })
    expect(hasSpellcasting(emptySpellcasting())).toBe(false)
    expect(hasSpellcasting(sc)).toBe(true)
    expect([1, 2, 3, 4, 11, 12, 13, 21, 22].map(ordinal)).toEqual(['1st', '2nd', '3rd', '4th', '11th', '12th', '13th', '21st', '22nd'])
  })
})

describe('characters with spellcasting', () => {
  let sqlite: Database.Database
  let db: WorldDb
  let campaignId: string
  let dir: string

  beforeEach(() => {
    sqlite = new Database(':memory:')
    sqlite.pragma('foreign_keys = ON')
    runMigrations(sqlite)
    db = drizzle(sqlite, { schema })
    repo.ensureWorldRow(db, 'World')
    campaignId = repo.createCampaign(db, { name: 'C' }).id
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'rf-phase9-'))
  })
  afterEach(() => {
    sqlite.close()
    fs.rmSync(dir, { recursive: true, force: true })
  })

  it('gives new characters slots from their classes and the campaign rules', () => {
    const pal = repo.createCharacter(db, campaignId, { name: 'Ser Aldo', classes: 'Paladin 1', level: 1 })
    expect(pal.spellcasting.slots[0]).toBe(2)
    expect(repo.listCharacters(db, campaignId)[0]!.spellcasting.autoSlots).toBe(true)
    repo.updateCampaign(db, campaignId, { rules: '5e' })
    const old = repo.createCharacter(db, campaignId, { name: 'Old Aldo', classes: 'Paladin 1', level: 1 })
    expect(old.spellcasting.slots[0]).toBe(0)
    const plain = repo.createCharacter(db, campaignId, { name: 'Nobody' })
    expect(plain.spellcasting).toEqual(emptySpellcasting())
  })

  it('cleans spellcasting on update', () => {
    const pc = repo.createCharacter(db, campaignId, { name: 'Mira', classes: 'Wizard 3', level: 3 })
    const next = repo.updateCharacter(db, pc.id, { spellcasting: { ...pc.spellcasting, used: [9, 9, 9, 9, 9, 9, 9, 9, 9] } })
    expect(next.spellcasting.used).toEqual([4, 2, 0, 0, 0, 0, 0, 0, 0])
  })

  it('indexes links to compendium entries for backlinks', () => {
    const ref = { kind: 'compendium' as const, id: 'spell:5.2:fireball' }
    const doc = markdownToDoc('Casts [[Fireball]] at dawn.', (n) => (n === 'Fireball' ? { ...ref, label: 'Fireball' } : null))
    const page = repo.createWikiPage(db, { type: 'lore', title: 'The Burning', content: doc })
    expect(repo.listBacklinks(db, ref, campaignId)).toEqual([{ kind: 'wiki', id: page.id }])
  })

  it('imports bundle characters with spells (matched to the compendium) and slots', () => {
    const { bundle } = normalizeBundle({
      characters: [{ name: 'Mira', classes: 'Wizard 5', abilities: { int: 18 }, spells: ['fire bolt', 'Fireball', { name: 'Shield', prepared: true }, { name: 'Mira’s Mist', level: 2 }, 'Fireball'] }]
    })
    expect(bundle.characters[0]!.spells.map((s) => s.name)).toEqual(['fire bolt', 'Fireball', 'Shield', 'Mira’s Mist'])
    const filled = fillCharacterSpells(bundle, c52)
    expect(filled.characters[0]!.spells).toEqual([
      { name: 'Fire Bolt', level: 0, prepared: false, concentration: false, ref: 'spell:5.2:fire-bolt' },
      { name: 'Fireball', level: 3, prepared: false, concentration: false, ref: 'spell:5.2:fireball' },
      { name: 'Shield', level: 1, prepared: true, concentration: false, ref: 'spell:5.2:shield' },
      { name: 'Mira’s Mist', level: 2, prepared: false, concentration: null, ref: null }
    ])
    // Main re-validates the reviewed bundle before applying it.
    const res = applyBundle(db, dir, campaignId, normalizeBundle(filled).bundle)
    expect(res.counts.characters).toBe(1)
    const pc = repo.listCharacters(db, campaignId)[0]!
    expect(pc.spellcasting.slots.slice(0, 3)).toEqual([4, 3, 2])
    expect(pc.spellcasting.spells.map((s) => [s.name, s.level, s.prepared, s.ref])).toEqual([
      ['Fire Bolt', 0, true, 'spell:5.2:fire-bolt'],
      ['Fireball', 3, false, 'spell:5.2:fireball'],
      ['Shield', 1, true, 'spell:5.2:shield'],
      ['Mira’s Mist', 2, false, null]
    ])
    expect(findSpellByName(c51, "Tasha's Hideous Laughter") ?? findSpellByName(c51, 'Hideous Laughter')).toBeDefined()
  })

  it('reads spell names from D&D Beyond character sheets', () => {
    const pc = characterFromFormFields({
      CharacterName: 'Mira',
      'CLASS  LEVEL': 'Wizard 5',
      spellName0: '=== CANTRIPS ===',
      spellName1: 'Fire Bolt',
      spellName2: '=== 1st LEVEL ===',
      spellName3: 'Shield',
      spellName10: 'Fireball',
      STR: '8',
      DEX: '14',
      CON: '12',
      INT: '18'
    })!
    expect(pc.spells.map((s) => s.name)).toEqual(['Fire Bolt', 'Shield', 'Fireball'])
  })
})

describe('migration 0009', () => {
  it('gives existing characters empty spellcasting with automatic slots', () => {
    const old = new Database(':memory:')
    old.pragma('foreign_keys = ON')
    const all = bundledMigrations()
    runMigrations(old, all.slice(0, 9))
    old.prepare(`INSERT INTO worlds (id, name) VALUES ('w', 'W')`).run()
    old.prepare(`INSERT INTO campaigns (id, world_id, name) VALUES ('c', 'w', 'Old')`).run()
    old.prepare(`INSERT INTO characters (id, campaign_id, name, abilities, conditions) VALUES ('p', 'c', 'Mira', '{}', '[]')`).run()
    expect(runMigrations(old, all)).toEqual(['0009_phase9_spellcasting', '0010_phase10_party_knowledge', '0011_phase12_xp_shares', '0012_phase14_lore_reactions', '0013_phase15_house_rules', '0014_phase16_variant_rules', '0015_phase17_species_overlays', '0016_phase18_gathering', '0017_phase19_world_calendar', '0018_phase20_crafting', '0019_map_layers', '0020_marker_versions', '0021_map_floors', '0022_map_media', '0023_wall_vision'])
    const row = old.prepare(`SELECT spellcasting FROM characters`).get() as { spellcasting: string }
    expect(normalizeSpellcasting(JSON.parse(row.spellcasting))).toEqual(emptySpellcasting())
    expect(JSON.parse(row.spellcasting)).toEqual(emptySpellcasting())
    old.close()
  })
})
