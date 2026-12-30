import Database from 'better-sqlite3'
import { drizzle } from 'drizzle-orm/better-sqlite3'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import type { WorldDb } from '../src/main/db/client'
import { bundledMigrations, runMigrations } from '../src/main/db/migrate'
import * as repo from '../src/main/db/repo'
import * as schema from '../src/main/db/schema'
import * as timeline from '../src/main/db/timeline'
import { duplicateCampaign } from '../src/main/services/campaignPackage'
import { blankCombatant, combatantFromStats, combatDifficulty } from '../src/renderer/lib/encounter'
import { levelForXp, levelProgress, xpForNextLevel } from '../src/renderer/lib/loot'
import { RULE_SECTIONS_35, searchRules35, SKILLS_35 } from '../src/renderer/lib/rulesReference35'
import srd35 from '../src/renderer/data/srd-3.5.json'
import { rulesEdition } from '../src/shared/domain'
import { normalizeBundle } from '../src/shared/importBundle'
import { emptyStatBlock35, isStatBlock35, type SrdMonster } from '../src/shared/statblock'
import compendium35 from '../src/renderer/data/compendium-3.5.json'
import { filterItems, filterSpells, groupByLevel, itemPageMarkdown, itemValueGp, spellLevelFor } from '../src/renderer/lib/compendium'
import { findEncounterGroups, withShortNames } from '../src/renderer/lib/docAnalyzer'
import { compendiumId, editionForRules, parseCompendiumId, spellLevelLabel, type Compendium } from '../src/shared/compendium'
import { emptySpellcasting, slotsForClasses, spellRulesFor, withAutoSlots } from '../src/shared/spellcasting'
import {
  cr35Value,
  difficultyTier35,
  encounterLevel,
  formatEl,
  monsterXp35,
  partyLevel35,
  splitAttack35,
  treasureForEl,
  xpShares35,
  XP_FOR_LEVEL_35
} from '../src/renderer/lib/rules35'

/** Rows of the 3.5 per-character XP award table (character level → CR → XP). */
const AWARD_ROWS: Record<number, Record<number, number>> = {
  1: { 1: 300, 2: 600, 3: 900, 4: 1350, 5: 1800, 6: 2700, 7: 3600, 8: 5400, 9: 7200, 10: 10800 },
  3: { 1: 300, 2: 600, 3: 900, 4: 1350, 5: 1800, 6: 2700, 7: 3600, 8: 5400, 9: 7200, 10: 10800 },
  4: { 1: 300, 2: 600, 3: 800, 4: 1200, 5: 1600, 6: 2400, 7: 3200, 8: 4800, 9: 6400, 10: 9600, 11: 12800 },
  5: { 1: 300, 2: 500, 3: 750, 4: 1000, 5: 1500, 6: 2250, 7: 3000, 8: 4500, 9: 6000, 10: 9000, 11: 12000, 12: 18000 },
  6: { 1: 300, 2: 450, 3: 600, 4: 900, 5: 1200, 6: 1800, 7: 2700, 8: 3600, 9: 5400, 10: 7200, 11: 10800, 12: 14400, 13: 21600 },
  7: { 1: 263, 2: 350, 3: 525, 4: 700, 5: 1050, 6: 1400, 7: 2100, 8: 3150, 9: 4200, 10: 6300, 11: 8400, 12: 12600, 13: 16800, 14: 25200 },
  8: { 1: 200, 2: 300, 3: 400, 4: 600, 5: 800, 6: 1200, 7: 1600, 8: 2400, 9: 3600, 10: 4800, 11: 7200, 12: 9600, 13: 14400, 14: 19200, 15: 28800 },
  9: { 1: 0, 2: 225, 3: 338, 4: 450, 5: 675, 6: 900, 7: 1350, 8: 1800, 9: 2700, 10: 4050, 11: 5400, 12: 8100, 13: 10800, 14: 16200, 15: 21600, 16: 32400 },
  10: { 1: 0, 2: 0, 3: 250, 4: 375, 5: 500, 6: 750, 7: 1000, 8: 1500, 9: 2000, 10: 3000, 11: 4500, 12: 6000, 13: 9000, 14: 12000, 15: 18000, 16: 24000, 17: 36000 },
  11: { 3: 0, 4: 275, 5: 413, 6: 550, 7: 825, 8: 1100, 9: 1650, 10: 2200, 11: 3300, 12: 4950, 13: 6600, 14: 9900, 15: 13200, 16: 19800, 17: 26400, 18: 39600 },
  13: { 5: 0, 6: 325, 7: 488, 8: 650, 9: 975, 10: 1300, 11: 1950, 12: 2600, 13: 3900, 14: 5850, 15: 7800, 16: 11700, 17: 15600, 18: 23400, 19: 31200, 20: 46800 },
  15: { 7: 0, 8: 375, 9: 563, 10: 750, 11: 1125, 12: 1500, 13: 2250, 14: 3000, 15: 4500, 16: 6750, 17: 9000, 18: 13500, 19: 18000, 20: 27000 },
  17: { 9: 0, 10: 425, 11: 638, 12: 850, 13: 1275, 14: 1700, 15: 2550, 16: 3400, 17: 5100, 18: 7650, 19: 10200, 20: 15300 },
  19: { 11: 0, 12: 475, 13: 713, 14: 950, 15: 1425, 16: 1900, 17: 2850, 18: 3800, 19: 5700, 20: 8550 },
  20: { 12: 0, 13: 500, 14: 750, 15: 1000, 16: 1500, 17: 2000, 18: 3000, 19: 4000, 20: 6000 }
}

describe('3.5e XP awards', () => {
  it('matches the per-character award table', () => {
    for (const [level, row] of Object.entries(AWARD_ROWS)) {
      for (const [cr, xp] of Object.entries(row)) expect(Math.round(monsterXp35(Number(level), Number(cr))), `level ${level} CR ${cr}`).toBe(xp)
    }
  })

  it('gives fractional CRs that fraction of a CR 1 award', () => {
    expect(monsterXp35(1, '1/2')).toBe(150)
    expect(monsterXp35(2, '1/3')).toBe(100)
    expect(monsterXp35(7, '1/2')).toBeCloseTo(131.25)
    expect(monsterXp35(5, '—')).toBe(0)
  })

  it('splits the award between the characters by their own level', () => {
    // Four characters (levels 3, 3, 4, 6) defeat an ogre (CR 3) and two goblins (CR 1/3).
    const shares = xpShares35([3, 3, 4, 6], ['3', '1/3', '1/3'])
    expect(shares).toEqual([Math.round((900 + 100 + 100) / 4), Math.round((900 + 100 + 100) / 4), Math.round((800 + 100 + 100) / 4), Math.round((600 + 100 + 100) / 4)])
    expect(xpShares35([], ['3'])).toEqual([])
  })

  it('has the 3.5 level thresholds', () => {
    expect(XP_FOR_LEVEL_35.slice(0, 6)).toEqual([0, 1000, 3000, 6000, 10000, 15000])
    expect(XP_FOR_LEVEL_35[19]).toBe(190000)
  })
})

describe('3.5e encounter level and difficulty', () => {
  it('reads printed CRs', () => {
    expect(cr35Value('1/3')).toBeCloseTo(1 / 3)
    expect(cr35Value('5 (noble 8)')).toBe(5)
    expect(cr35Value('½')).toBe(0.5)
    expect(cr35Value('CR 7')).toBe(7)
    expect(Number.isNaN(cr35Value('see text'))).toBe(true)
  })

  it('adds +2 per doubling of equal CRs and handles mixed and fractional groups', () => {
    expect(encounterLevel(['4'])).toBe(4)
    expect(encounterLevel(['1', '1'])).toBe(3)
    expect(encounterLevel(['4', '4', '4', '4'])).toBe(8)
    expect(encounterLevel(['4', '4', '4'])).toBe(7)
    expect(encounterLevel(['1/3', '1/3', '1/3'])).toBe(1)
    expect(encounterLevel(['6', '1'])).toBe(6)
    expect(formatEl(encounterLevel(['1/2']))).toBe('1/2')
    expect(encounterLevel([])).toBeNull()
    expect(encounterLevel([null, 'see text'])).toBeNull()
  })

  it('compares the EL with the party level', () => {
    expect(partyLevel35([4, 4, 4, 4])).toBe(4)
    expect(partyLevel35([5, 5, 5])).toBe(4)
    expect(partyLevel35([2, 2, 2, 2, 2, 2])).toBe(3)
    expect(partyLevel35([1])).toBe(1)
    expect([3, 4, 5, 8, 9].map((el) => difficultyTier35(el, 4))).toEqual([0, 1, 2, 2, 3])
  })

  it('suggests treasure per encounter level', () => {
    expect(treasureForEl(1)).toBe(300)
    expect(treasureForEl(10)).toBe(5800)
    expect(treasureForEl(25)).toBe(80000)
    expect(treasureForEl(0.5)).toBe(150)
    expect(treasureForEl(null)).toBe(0)
  })
})

describe('3.5e encounters', () => {
  const enemy = (cr: string) => blankCombatant({ name: 'Ogre', kind: 'creature', cr })

  it('rates an encounter by its level against the party and works out XP per character', () => {
    const d = combatDifficulty('3.5e', [3, 3, 3, 3], [enemy('3'), enemy('3')])
    expect(d).toMatchObject({ rules: '3.5e', rating: 'Very difficult', tier: 2, thresholds: [], baseXp: 1800 })
    expect(d.d35).toEqual({ el: 5, partyLevel: 3, xpEach: [450, 450, 450, 450], treasureGp: 1600 })
    // Different levels get different shares; the 5e rules still use XP thresholds.
    expect(combatDifficulty('3.5e', [4, 8], [enemy('4')]).d35!.xpEach).toEqual([600, 300])
    expect(combatDifficulty('3.5e', [], [enemy('1')]).rating).toBe('No party')
    expect(combatDifficulty('3.5e', [1], []).rating).toBe('No enemies')
    expect(combatDifficulty('2024', [1, 1], [{ xp: 50, cr: '1/4' }]).thresholds.length).toBe(3)
  })

  it('uses the 3.5e initiative and leaves 5e XP off 3.5e combatants', () => {
    const stats = { ...emptyStatBlock35(), cr: '2', abilities: { str: 10, dex: 10, con: 10, int: 10, wis: 10, cha: 10 } }
    stats.d35!.init = 6
    const c = combatantFromStats('Gnoll', stats)
    expect(c).toMatchObject({ initiativeBonus: 6, xp: 0, cr: '2' })
  })

  it('maps campaign rules to encounter rules', () => {
    expect(rulesEdition('3.5e')).toBe('3.5e')
    expect(rulesEdition('5e')).toBe('2014')
    expect(rulesEdition('5.5e')).toBe('2024')
  })

  it('uses the 3.5e level thresholds when the campaign does', () => {
    expect(levelForXp(2999, '3.5e')).toBe(2)
    expect(levelForXp(3000, '3.5e')).toBe(3)
    expect(levelForXp(3000, '5.5e')).toBe(4)
    expect(xpForNextLevel(1, '3.5e')).toBe(1000)
    expect(xpForNextLevel(20, '3.5e')).toBeNull()
    expect(levelProgress(4500, 3, '3.5e')).toBeCloseTo(0.5)
  })
})

describe('3.5e stat blocks', () => {
  it('turns attack lines into rolls, iterative attacks too', () => {
    const parts = splitAttack35('Greataxe +21/+16/+11 melee (3d6+12/x3) or slam +16 melee (1d8+4)')
    expect(parts.filter((p) => 'roll' in p).map((p) => ('roll' in p ? p.roll : ''))).toEqual(['1d20+21', '1d20+16', '1d20+11', '3d6+12', '1d20+16', '1d8+4'])
    expect(parts.map((p) => p.text).join('')).toBe('Greataxe +21/+16/+11 melee (3d6+12/x3) or slam +16 melee (1d8+4)')
    expect(splitAttack35('Bite –1 melee (1d4–2)').filter((p) => 'roll' in p).map((p) => ('roll' in p ? p.roll : ''))).toEqual(['1d20-1', '1d4-2'])
  })

  it('keeps 3.5e stat blocks through bundle validation', () => {
    const { bundle } = normalizeBundle({
      format: 'realmforge-bundle',
      version: 1,
      creatures: [
        {
          name: 'Shadow',
          stats: {
            size: 'Medium',
            type: 'Undead (Incorporeal)',
            hp: 19,
            hpFormula: '3d12',
            cr: '3',
            abilities: { str: 0, dex: 14, con: 0, int: 6, wis: 12, cha: 13 },
            d35: { init: 2, fort: null, ref: '1', will: 4, grapple: '—', nonabilities: ['Str', 'con', 'bogus'], attack: 'Incorporeal touch +3 melee (1d6 Str)' }
          }
        }
      ]
    })
    const stats = bundle.creatures![0]!.stats!
    expect(isStatBlock35(stats)).toBe(true)
    expect(stats.abilities).toMatchObject({ str: 0, con: 0, dex: 14 })
    expect(stats.cr).toBe('3')
    expect(stats.d35).toMatchObject({ init: 2, fort: null, ref: 1, will: 4, grapple: '—', nonabilities: ['str', 'con'], hitDice: '3d12 (19 hp)' })
  })

  it('ships SRD 3.5 monsters that survive validation unchanged', () => {
    const monsters = srd35 as unknown as SrdMonster[]
    expect(monsters.length).toBeGreaterThan(400)
    for (const m of monsters) {
      expect(isStatBlock35(m.stats), m.name).toBe(true)
      const { bundle } = normalizeBundle({ format: 'realmforge-bundle', version: 1, creatures: [{ name: m.name, stats: m.stats }] })
      expect(bundle.creatures![0]!.stats, m.name).toEqual(m.stats)
    }
  })
})

describe('3.5e quick reference', () => {
  it('lists every SRD 3.5 skill with its key ability', () => {
    expect(SKILLS_35).toHaveLength(36)
    const skills = RULE_SECTIONS_35.find((s) => s.id === 'skills')!
    expect(skills.entries.find((e) => e.name === 'Tumble')!.text).toBe('Key ability Dex · trained only · armor check penalty.')
    expect(skills.entries.find((e) => e.name === 'Swim')!.text).toContain('double armor check penalty')
  })

  it('searches all words across sections', () => {
    expect(searchRules35('').length).toBe(RULE_SECTIONS_35.length)
    const hits = searchRules35('concentration damage')
    expect(hits.flatMap((s) => s.entries.map((e) => e.name))).toContain('Concentration: damage')
    expect(searchRules35('grapple size').flatMap((s) => s.entries.map((e) => e.name))).toContain('Size modifier')
    expect(searchRules35('xyzzy')).toEqual([])
  })
})

describe('XP awards by character', () => {
  const opened: { sqlite: Database.Database; dir: string }[] = []
  afterEach(() => {
    for (const o of opened.splice(0)) {
      o.sqlite.close()
      fs.rmSync(o.dir, { recursive: true, force: true })
    }
  })
  function world(): { db: WorldDb; dir: string } {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'rf-phase12-'))
    const sqlite = new Database(':memory:')
    sqlite.pragma('foreign_keys = ON')
    runMigrations(sqlite)
    opened.push({ sqlite, dir })
    const db = drizzle(sqlite, { schema })
    repo.ensureWorldRow(db, 'Greyhawk')
    return { db, dir }
  }

  it('gives each character their own share and takes exactly that back on undo', () => {
    const { db } = world()
    const c1 = repo.createCampaign(db, { name: 'Keep' }).id
    repo.updateCampaign(db, c1, { rules: '3.5e' })
    const c2 = repo.createCampaign(db, { name: 'Other' }).id
    const a = repo.createCharacter(db, c1, { name: 'Aldo', level: 4 })
    const b = repo.createCharacter(db, c1, { name: 'Bree', level: 8, xp: 28000 })
    const outsider = repo.createCharacter(db, c2, { name: 'Elsewhere' })
    const enc = repo.createEncounter(db, c1, { name: 'Ogres' })
    expect(enc.rules).toBe('3.5e')
    const res = repo.awardXp(db, c1, {
      amount: 999999,
      reason: 'Ogres',
      recipientIds: [],
      encounterId: enc.id,
      shares: [
        { characterId: a.id, xp: 300 },
        { characterId: b.id, xp: 100.4 },
        { characterId: a.id, xp: 300 },
        { characterId: outsider.id, xp: 5000 },
        { characterId: 'missing', xp: 10 }
      ]
    })
    expect(res.award).toMatchObject({ amount: 700, each: 350, recipientIds: [a.id, b.id], shares: [{ characterId: a.id, xp: 600 }, { characterId: b.id, xp: 100 }] })
    expect(res.characters.map((c) => c.xp)).toEqual([600, 28100])
    expect(repo.listXpAwards(db, c1)[0]!.shares).toEqual(res.award.shares)
    expect(repo.getCharacter(db, outsider.id)!.xp).toBe(0)
    // Zero shares are dropped; an award where nobody gets anything is refused.
    expect(() => repo.awardXp(db, c1, { amount: 0, reason: '', recipientIds: [a.id], shares: [{ characterId: a.id, xp: 0 }] })).toThrow(/at least one/)
    // Even splits keep working and have no shares.
    expect(repo.awardXp(db, c1, { amount: 100, reason: 'Story', recipientIds: [a.id, b.id] }).award.shares).toBeNull()

    const back = repo.undoXpAward(db, res.award.id)
    expect(back.map((c) => c.xp)).toEqual([50, 28050])
    expect(repo.getEncounter(db, enc.id)!.xpAwarded).toBe(false)
  })

  it('keeps shares through saves, restores and duplicates, with ids remapped', () => {
    const { db, dir } = world()
    const camp = repo.createCampaign(db, { name: 'Keep' }).id
    const a = repo.createCharacter(db, camp, { name: 'Aldo', level: 4 })
    const award = repo.awardXp(db, camp, { amount: 0, reason: 'Ogres', recipientIds: [], shares: [{ characterId: a.id, xp: 450 }] }).award
    const save = timeline.saveCampaign(db, camp, 'After the ogres')
    repo.undoXpAward(db, award.id)
    timeline.restoreSave(db, camp, save.id, null)
    expect(repo.listXpAwards(db, camp)[0]!.shares).toEqual([{ characterId: a.id, xp: 450 }])

    const copy = duplicateCampaign(db, dir, camp, { name: 'Keep' })
    const [pc] = repo.listCharacters(db, copy.id)
    const [x] = repo.listXpAwards(db, copy.id)
    expect(pc!.id).not.toBe(a.id)
    expect(x!.shares).toEqual([{ characterId: pc!.id, xp: 450 }])
    expect(x!.recipientIds).toEqual([pc!.id])
  })
})

describe('migration 0011', () => {
  it('adds an empty shares column to existing XP awards', () => {
    const old = new Database(':memory:')
    old.pragma('foreign_keys = ON')
    const all = bundledMigrations()
    runMigrations(old, all.slice(0, 11))
    old.exec(`
      INSERT INTO worlds (id, name) VALUES ('w', 'W');
      INSERT INTO campaigns (id, world_id, name) VALUES ('c', 'w', 'Old');
      INSERT INTO characters (id, campaign_id, name, abilities, conditions, xp) VALUES ('p', 'c', 'Mira', '{}', '[]', 150);
      INSERT INTO xp_awards (id, campaign_id, amount, each, reason, recipient_ids) VALUES ('x', 'c', 150, 150, 'Rats', '["p"]');
    `)
    expect(runMigrations(old, all)).toEqual(['0011_phase12_xp_shares', '0012_phase14_lore_reactions', '0013_phase15_house_rules', '0014_phase16_variant_rules', '0015_phase17_species_overlays', '0016_phase18_gathering', '0017_phase19_world_calendar', '0018_phase20_crafting', '0019_map_layers', '0020_marker_versions', '0021_map_floors', '0022_map_media', '0023_wall_vision'])
    const odb = drizzle(old, { schema })
    expect(repo.listXpAwards(odb, 'c')[0]).toMatchObject({ amount: 150, each: 150, shares: null, recipientIds: ['p'] })
    expect(repo.undoXpAward(odb, 'x').map((c) => c.xp)).toEqual([0])
    old.close()
  })
})

describe('SRD 3.5 compendium', () => {
  const c35 = compendium35 as unknown as Compendium
  const spell = (name: string) => c35.spells.find((s) => s.name === name)!
  const item = (name: string) => c35.items.find((i) => i.name === name)!

  it('uses the SRD 3.5 for 3.5e campaigns and reads 3.5 ids', () => {
    expect(editionForRules('3.5e')).toBe('3.5')
    expect(editionForRules('5e')).toBe('5.1')
    expect(editionForRules('5.5e')).toBe('5.2')
    expect(parseCompendiumId(compendiumId('spell', '3.5', 'fireball'))).toEqual({ type: 'spell', edition: '3.5', slug: 'fireball' })
    expect(parseCompendiumId('spell:3.0:fireball')).toBeNull()
  })

  it('files spells by each class’s own level', () => {
    const clw = spell('Cure Light Wounds')
    expect(spellLevelFor(clw, 'Ranger')).toBe(2)
    expect(spellLevelFor(clw, 'Cleric')).toBe(1)
    expect(spellLevelFor(clw, '')).toBe(1)
    const filter = { query: '', level: 2, school: '', className: 'Ranger', concentration: false, ritual: false }
    expect(filterSpells(c35.spells, filter).map((s) => s.name)).toContain('Cure Light Wounds')
    expect(filterSpells(c35.spells, { ...filter, className: 'Cleric' }).map((s) => s.name)).not.toContain('Cure Light Wounds')
    expect(groupByLevel([clw], 'Ranger')).toEqual([[2, [clw]]])
    expect(spellLevelLabel(spell('Fireball'), '3.5')).toMatch(/^Evocation.* · .*Sor\/Wiz 3/)
  })

  it('prices items by their market price and searches their aura', () => {
    const ring = item('Ring of Protection')
    expect(ring.priceGp).toBe(2000)
    expect(itemValueGp(ring)).toBe(2000)
    expect(item('Boots of Speed').casterLevel).toBe(10)
    const found = filterItems(c35.items, { query: 'faint abjuration', rarity: '', category: 'Ring', attunement: '' }).map((i) => i.name)
    expect(found).toContain('Ring of Protection')
    const md = itemPageMarkdown(ring, '3.5')
    expect(md).toContain('Faint abjuration')
    expect(md).toContain('2,000 gp')
    expect(c35.items.every((i) => typeof i.priceGp === 'number' || i.priceGp === undefined)).toBe(true)
  })
})

describe('3.5e spells per day and SRD names', () => {
  it('leaves spells per day to the DM in 3.5e', () => {
    expect(spellRulesFor('3.5e')).toBe('3.5e')
    expect(spellRulesFor('5e')).toBe('2014')
    expect(spellRulesFor('5.5e')).toBe('2024')
    expect(slotsForClasses('Wizard 5', 5, '3.5e').slots.every((n) => n === 0)).toBe(true)
    const sc = { ...emptySpellcasting(), autoSlots: true, slots: [6, 5, 4, 3, 0, 0, 0, 0, 0] }
    expect(withAutoSlots(sc, 'Wizard 5', 5, '3.5e')).toBe(sc)
    expect(withAutoSlots(sc, 'Wizard 5', 5, '2024').slots).toEqual([4, 3, 2, 0, 0, 0, 0, 0, 0])
  })

  it('matches "4 goblins" to SRD 3.5 entries named like "Goblin, 1st-Level Warrior"', () => {
    const list = withShortNames([
      { name: 'Goblin, 1st-Level Warrior', stats: null },
      { name: 'Orc, 1st-Level Warrior', stats: null },
      { name: 'Orc', stats: null },
      { name: 'Dragon, Red, Young', stats: null },
      { name: 'Dragon, Blue, Young', stats: null }
    ])
    const names = list.map((c) => c.name)
    expect(names).toContain('Goblin')
    expect(names.filter((n) => n === 'Orc')).toHaveLength(1)
    expect(names).not.toContain('Dragon')
    expect(findEncounterGroups('The party meets 4 goblins on the road.', list)[0]).toMatchObject({ name: 'Goblin', count: 4 })
  })
})
