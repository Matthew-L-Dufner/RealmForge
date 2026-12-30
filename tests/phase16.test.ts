import Database from 'better-sqlite3'
import { drizzle } from 'drizzle-orm/better-sqlite3'
import { afterEach, describe, expect, it } from 'vitest'
import type { WorldDb } from '../src/main/db/client'
import { bundledMigrations, runMigrations } from '../src/main/db/migrate'
import * as repo from '../src/main/db/repo'
import * as schema from '../src/main/db/schema'
import * as timeline from '../src/main/db/timeline'
import { itemWeightLb } from '../src/renderer/lib/compendium'
import { exhaustionEffect } from '../src/renderer/lib/dnd'
import { blankCombatant, concentrationDc, maxOfFormula, monsterHp, nextTurn, rerollNewRound, rollInitiatives, startCombat } from '../src/renderer/lib/encounter'
import { critDamageRoll, resolveAttack, rollDeathSave, turnReminders } from '../src/renderer/lib/houseRules'
import { buildPlayerFrame, type FrameInputs } from '../src/renderer/lib/playerFrame'
import {
  carriedWeight,
  encumbrance,
  exhaustionMode,
  healingPotionFor,
  hitDieFor,
  levelUpHp,
  potionHealing,
  potionsAt,
  potionUses,
  restMinutes,
  xpEach,
  xpModeFor
} from '../src/renderer/lib/variantRules'
import type { CharacterRecord, Combatant, LootItemRecord } from '../src/shared/domain'
import {
  activeRules,
  defaultParams,
  describeParams,
  HOUSE_RULE_KINDS,
  HOUSE_RULE_META,
  isAutomated,
  minutesText,
  noRules,
  normalizeParams,
  REST_PRESET_MINUTES,
  type ActiveRules,
  type HouseRuleKind,
  type HouseRuleParamsMap,
  type HouseRuleRecord
} from '../src/shared/houseRules'
import { normalizeBundle } from '../src/shared/importBundle'
import { emptyDeathSaves, emptySheet, type PcAttack } from '../src/shared/pcSheet'
import { emptySpellcasting } from '../src/shared/spellcasting'

const VARIANT_KINDS = ['critDamage', 'initiative', 'monsterHp', 'deathSaves', 'flanking', 'concentration', 'potions', 'resting', 'levelling', 'encumbrance', 'exhaustion', 'levelUpHp', 'shopRates'] as const

let n = 0
const rule = <K extends HouseRuleKind>(kind: K, params?: Partial<HouseRuleParamsMap[K]>, over: Partial<HouseRuleRecord> = {}): HouseRuleRecord => ({
  id: `r${++n}`,
  worldId: 'w',
  kind,
  title: HOUSE_RULE_META[kind].title,
  text: '',
  params: { ...defaultParams(kind), ...params },
  editions: [],
  enabled: true,
  sortOrder: n,
  createdAt: n,
  updatedAt: n,
  ...over
})
const with1 = <K extends HouseRuleKind>(kind: K, params?: Partial<HouseRuleParamsMap[K]>): ActiveRules => activeRules([rule(kind, params)], '5.5e')

/** Dice come up as these faces (d20 faces unless `sides` says otherwise), then 1s. */
const faces = (sides: number, ...values: number[]) => {
  const q = [...values]
  return () => {
    const v = q.shift()
    return v === undefined ? 0 : (v - 1) / sides + 0.0001
  }
}

const attack = (over: Partial<PcAttack> = {}): PcAttack => ({
  id: 'a',
  name: 'Longsword',
  ability: 'str',
  proficient: true,
  bonus: 0,
  toHit: 0,
  damage: '1d8',
  damageType: 'slashing',
  critRange: 20,
  critMult: 2,
  material: '',
  enchantments: [],
  ...over
})
const hero = { level: 5, abilities: { str: 16, dex: 12, con: 14, int: 10, wis: 10, cha: 10 } }
const creature = (name: string, over: Partial<Combatant> = {}) => blankCombatant({ name, kind: 'creature', initiativeBonus: 2, ...over })
const pcCombatant = (name: string) => blankCombatant({ name, kind: 'pc', initiativeBonus: 1 })

/* ------------------------------- catalogue ------------------------------- */

describe('optional rules in the catalogue', () => {
  it('every optional rule is a kind the app runs, single-valued, with neutral defaults and a description', () => {
    for (const k of VARIANT_KINDS) {
      expect(HOUSE_RULE_KINDS).toContain(k)
      expect(isAutomated(k)).toBe(true)
      expect(describeParams(k, defaultParams(k)).length).toBeGreaterThan(0)
      // Garbage normalizes to the defaults.
      expect(normalizeParams(k, { mode: 'nonsense', dc: 'x', sellPct: 'x', grouping: 7 })).toEqual(normalizeParams(k, {}))
    }
    expect(defaultParams('shopRates')).toEqual({ sellPct: 50 })
    expect(defaultParams('deathSaves')).toEqual({ dc: 10, hidden: true })
    expect(defaultParams('encumbrance')).toMatchObject({ capacity: 15, encumbered: 5, heavy: 10 })
  })

  it('normalizes the settings: presets fix rest lengths, encumbrance steps stay in order', () => {
    expect(normalizeParams('resting', { preset: 'gritty', shortMinutes: 3, longMinutes: 4 })).toEqual({ preset: 'gritty', ...{ shortMinutes: 480, longMinutes: 10080 } })
    expect(normalizeParams('resting', { preset: 'custom', shortMinutes: 30, longMinutes: 600 })).toEqual({ preset: 'custom', shortMinutes: 30, longMinutes: 600 })
    expect(REST_PRESET_MINUTES.standard).toEqual({ short: 60, long: 480 })
    const enc = normalizeParams('encumbrance', { mode: 'variant', capacity: 12, encumbered: 20, heavy: 30 })
    expect(enc.encumbered).toBeLessThanOrEqual(enc.heavy)
    expect(enc.heavy).toBeLessThanOrEqual(enc.capacity)
    expect(normalizeParams('concentration', { minimum: 12, fraction: 0.5, flat: 0, max: null }).max).toBeNull()
    expect(minutesText(480)).toBe('8 hours')
    expect(minutesText(10080)).toBe('7 days')
    expect(minutesText(5)).toBe('5 minutes')
  })

  it('without house rules every optional rule is off', () => {
    const none = noRules()
    for (const k of VARIANT_KINDS) expect(none[k]).toBeNull()
    // Editions: 5e-only rules stay off in 3.5e, the rest apply everywhere.
    const all = activeRules(VARIANT_KINDS.map((k) => rule(k, undefined, { editions: [...HOUSE_RULE_META[k].editions] })), '3.5e')
    expect(all.critDamage).toBeNull()
    expect(all.initiative).not.toBeNull()
    expect(all.shopRates).not.toBeNull()
  })

  it('bundles name the optional rules by their usual names', () => {
    const { bundle } = normalizeBundle({
      houseRules: [
        { kind: 'gritty-realism' },
        { kind: 'group-initiative' },
        { kind: 'milestone', params: { mode: 'milestone' } },
        { kind: 'carrying-capacity' },
        { kind: 'critical-hits' },
        { kind: 'downed-option' },
        { kind: 'death-saves' }
      ]
    })
    expect(bundle.houseRules.map((r) => r.kind)).toEqual(['resting', 'initiative', 'levelling', 'encumbrance', 'critDamage', 'downed', 'deathSaves'])
  })
})

/* -------------------------------- combat -------------------------------- */

describe('critical hits', () => {
  it('rolls crit damage three ways', () => {
    expect(critDamageRoll({ count: 2, sides: 6, flat: 3 }, 'doubleDice', faces(6, 6, 6, 6, 6))).toEqual({ expr: '4d6+3', total: 27 })
    expect(critDamageRoll({ count: 2, sides: 6, flat: 3 }, 'maxPlusRoll', faces(6, 2, 3))).toEqual({ expr: '2d6+3+12', total: 20 })
    expect(critDamageRoll({ count: 2, sides: 6, flat: 3 }, 'doubleTotal', faces(6, 2, 3))).toEqual({ expr: '2×(2d6+3)', total: 16 })
    // Flat damage has nothing to double.
    expect(critDamageRoll({ count: 0, sides: 0, flat: 4 }, 'maxPlusRoll').total).toBe(4)
  })

  it('the attack roller uses the crit rule in 5e, standard crits without it, and 3.5e multipliers unchanged', () => {
    const base = { pc: hero, attack: attack(), edition: '5.5e' as const, target: { name: 'Orc', ac: 10, type: 'humanoid' } }
    const std = resolveAttack({ ...base, rules: noRules(), rng: faces(20, 20) })
    expect(std.damage[0]!.expr).toBe('2d8+3')
    const max = resolveAttack({ ...base, rules: with1('critDamage', { mode: 'maxPlusRoll' }), rng: faces(20, 20) })
    expect(max.damage[0]!.expr).toBe('1d8+3+8')
    expect(max.notes.join(' ')).toMatch(/maximum/i)
    const legacy = resolveAttack({ ...base, edition: '3.5e', rules: activeRules([rule('critDamage', { mode: 'maxPlusRoll' })], '3.5e'), rng: faces(20, 20, 20) })
    expect(legacy.damage[0]!.expr).not.toContain('+8')
  })
})

describe('flanking', () => {
  const base = { pc: hero, attack: attack(), edition: '5.5e' as const, target: { name: 'Orc', ac: 30, type: '' } }
  it('gives advantage, cancelling disadvantage', () => {
    const rules = with1('flanking', { mode: 'advantage' })
    const adv = resolveAttack({ ...base, rules, flanking: true, rng: faces(20, 3, 17) })
    expect(adv.natural).toBe(17)
    const even = resolveAttack({ ...base, rules, flanking: true, mode: 'disadvantage', rng: faces(20, 3, 17) })
    expect(even.natural).toBe(3)
    expect(resolveAttack({ ...base, rules: noRules(), flanking: true, rng: faces(20, 3, 17) }).natural).toBe(3)
  })
  it('or a bonus to hit, and a turn reminder', () => {
    const rules = with1('flanking', { mode: 'bonus', bonus: 2 })
    const plain = resolveAttack({ ...base, rules, rng: faces(20, 10) })
    const flank = resolveAttack({ ...base, rules, flanking: true, rng: faces(20, 10) })
    expect(flank.toHit).toBe(plain.toHit + 2)
    expect(turnReminders(rules, []).join(' ')).toMatch(/flank/i)
    expect(turnReminders(noRules(), []).join(' ')).not.toMatch(/flank/i)
  })
})

describe('initiative', () => {
  it('without the rule each creature rolls and PCs keep theirs', () => {
    const out = rollInitiatives([creature('Goblin 1'), creature('Goblin 2'), pcCombatant('Ari')], null, { rng: faces(20, 5, 12) })
    expect(out.combatants.map((c) => c.initiative)).toEqual([7, 14, null])
    expect(out.rolled).toBe(2)
  })

  it('by type: copies share a roll, joining one they already have', () => {
    const rule = defaultParams('initiative')
    const out = rollInitiatives([creature('Goblin 1'), creature('Goblin 2'), creature('Wolf'), pcCombatant('Ari')], rule, { rng: faces(20, 5, 12) })
    expect(out.combatants.map((c) => c.initiative)).toEqual([7, 7, 14, null])
    const late = rollInitiatives([...out.combatants, creature('Goblin 3')], rule, { rng: faces(20, 19) })
    expect(late.combatants.at(-1)!.initiative).toBe(7)
    expect(late.rolled).toBe(1)
  })

  it('by side: the party and the enemies each roll one d20 (ties rolled again), PCs and allies included', () => {
    const rule = { ...defaultParams('initiative'), grouping: 'side' as const }
    const out = rollInitiatives([creature('Goblin'), creature('Hound', { ally: true }), pcCombatant('Ari')], rule, { rng: faces(20, 9, 9, 15, 4) })
    expect(out.combatants.map((c) => c.initiative)).toEqual([4, 15, 15])
  })

  it('rolls everyone again at the start of each new round', () => {
    const rule = { grouping: 'individual' as const, reroll: true }
    const start = startCombat([{ ...creature('A'), initiative: 20 }, { ...creature('B'), initiative: 10 }])
    const afterA = nextTurn(start)
    expect(rerollNewRound(start, afterA, rule)).toBe(afterA)
    const newRound = nextTurn(afterA)
    expect(newRound.round).toBe(2)
    const rerolled = rerollNewRound(afterA, newRound, rule, faces(20, 1, 18))
    expect(rerolled.combatants.map((c) => [c.name, c.initiative])).toEqual([
      ['B', 20],
      ['A', 3]
    ])
    expect(rerolled.turnId).toBe(rerolled.combatants[0]!.id)
    expect(rerollNewRound(afterA, newRound, { ...rule, reroll: false })).toBe(newRound)
  })
})

describe('monster hit points', () => {
  it('average, rolled or maximum from the hit dice', () => {
    const stats = { hp: 27, hpFormula: '5d8 + 5' }
    expect(maxOfFormula('5d8 + 5')).toBe(45)
    expect(maxOfFormula('2d6−1')).toBe(11)
    expect(maxOfFormula('lots')).toBeNull()
    expect(monsterHp(stats, 'average')).toBe(27)
    expect(monsterHp(stats, 'max')).toBe(45)
    expect(monsterHp(stats, 'rolled', faces(8, 8, 8, 8, 8, 8))).toBe(45)
    expect(monsterHp({ hp: 9, hpFormula: '' }, 'max')).toBe(9)
  })
})

describe('concentration and death saves', () => {
  it('concentration DC: standard, or the rule formula with its cap', () => {
    expect(concentrationDc(8)).toBe(10)
    expect(concentrationDc(44)).toBe(22)
    expect(concentrationDc(100)).toBe(30)
    const rule = { minimum: 12, fraction: 0.5, flat: 0, max: 25 }
    expect(concentrationDc(8, rule)).toBe(12)
    expect(concentrationDc(40, rule)).toBe(20)
    expect(concentrationDc(80, rule)).toBe(25)
    expect(concentrationDc(10, { minimum: 0, fraction: 1, flat: 10, max: null })).toBe(20)
  })

  it('death saves succeed on the rule DC', () => {
    expect(rollDeathSave(emptyDeathSaves(), 10).saves.success).toBe(1)
    expect(rollDeathSave(emptyDeathSaves(), 11, 12).saves.fail).toBe(1)
    expect(rollDeathSave(emptyDeathSaves(), 12, 12).saves.success).toBe(1)
  })

  it('the party bar shows death saves at 0 HP unless the rule keeps them secret', () => {
    const downed: CharacterRecord = {
      ...({} as CharacterRecord),
      id: 'p',
      name: 'Ari',
      portraitPath: null,
      hpCurrent: 0,
      hpMax: 20,
      hpTemp: 0,
      conditions: [],
      exhaustion: 0,
      spellcasting: emptySpellcasting(),
      sheet: { ...emptySheet(), deathSaves: { success: 1, fail: 2, stable: false, optionUsed: false } }
    }
    const inputs = (over: Partial<FrameInputs> = {}): FrameInputs => ({
      settings: { mode: 'blank', showParty: true } as FrameInputs['settings'],
      activeMapId: null,
      maps: [],
      pins: [],
      mapStates: {},
      dmViews: {},
      handouts: [],
      encounters: [],
      party: [downed],
      campaign: null,
      ...over
    })
    expect(buildPlayerFrame(inputs()).party![0]!.deathSaves).toEqual({ success: 1, fail: 2, stable: false })
    expect(buildPlayerFrame(inputs({ hideDeathSaves: true })).party![0]!.deathSaves).toBeNull()
    expect(buildPlayerFrame(inputs({ party: [{ ...downed, hpCurrent: 4 }] })).party![0]!.deathSaves).toBeNull()
  })
})

/* ------------------------------ characters ------------------------------ */

const loot = (over: Partial<LootItemRecord>): LootItemRecord => ({
  id: `l${++n}`,
  campaignId: 'c',
  name: 'Thing',
  qty: 1,
  valueGp: 0,
  weightLb: 0,
  ownerId: null,
  requiresAttunement: false,
  attuned: false,
  wikiId: null,
  notes: '',
  sortOrder: n,
  createdAt: n,
  updatedAt: n,
  ...over
})

describe('potions', () => {
  it('reads healing potions from loot names, carried ones first', () => {
    expect(healingPotionFor('Potion of Greater Healing')!.dice).toBe('4d4+4')
    expect(healingPotionFor('healing potion')!.max).toBe(10)
    expect(healingPotionFor('Potion of Fire Breath')).toBeNull()
    const items = [loot({ name: 'Potion of Healing', qty: 2 }), loot({ name: 'Potion of Superior Healing', ownerId: 'p' }), loot({ name: 'Potion of Healing', ownerId: 'q' }), loot({ name: 'Potion of Healing', qty: 0, ownerId: 'p' })]
    expect(potionsAt(items, 'p').map((x) => [x.item.ownerId, x.potion.name])).toEqual([
      ['p', 'Potion of Superior Healing'],
      [null, 'Potion of Healing']
    ])
  })

  it('a bonus action in 2024 rules, an action in 2014, and the rule adds the maximum as an action', () => {
    expect(potionUses(noRules(), '5.5e').map((u) => u.key)).toEqual(['bonus'])
    expect(potionUses(noRules(), '5e').map((u) => u.key)).toEqual(['action'])
    expect(potionUses(with1('potions'), '5e').map((u) => u.key)).toEqual(['bonus', 'max'])
    const potion = healingPotionFor('Potion of Healing')!
    expect(potionHealing(potion, true)).toBe(10)
    expect(potionHealing(potion, false, faces(4, 4, 4))).toBe(10)
  })
})

describe('rests, XP and level-up hit points', () => {
  it('rests move the clock only with the resting rule', () => {
    expect(restMinutes(noRules(), 'long')).toBeNull()
    expect(restMinutes(with1('resting', { preset: 'gritty' }), 'short')).toBe(480)
    expect(restMinutes(activeRules([rule('resting', normalizeParams('resting', { preset: 'epic' }))], '5e'), 'long')).toBe(60)
  })

  it('milestones and the XP split follow the levelling rule', () => {
    expect(xpModeFor('xp', noRules())).toBe('xp')
    expect(xpModeFor('xp', with1('levelling', { mode: 'milestone' }))).toBe('milestone')
    expect(xpEach(1000, 3, noRules())).toBe(333)
    expect(xpEach(1000, 3, with1('levelling', { mode: 'xp', split: 'full' }))).toBe(1000)
    expect(xpEach(1000, 0, noRules())).toBe(0)
  })

  it('finds the hit die of the class that gained the level', () => {
    expect(hitDieFor('Fighter 5', '5.5e')).toBe(10)
    expect(hitDieFor('Wizard 3 / Barbarian 2', '5e', { before: 'Wizard 3 / Barbarian 1' })).toBe(12)
    expect(hitDieFor('Wizard 3', '3.5e')).toBe(4)
    expect(hitDieFor('Starcaller 2', '5e')).toBeNull()
    expect(hitDieFor('Starcaller 2', '5e', { extra: { Starcaller: 6 } })).toBe(6)
  })

  it('level-up hit points: average, rolled (re-rolling 1s) or the maximum, plus CON, at least 1', () => {
    expect(levelUpHp(10, 14, null)).toMatchObject({ gain: 8, roll: null })
    expect(levelUpHp(10, 14, { mode: 'max', rerollOnes: false }).gain).toBe(12)
    expect(levelUpHp(10, 14, { mode: 'rolled', rerollOnes: false }, faces(10, 1)).gain).toBe(3)
    expect(levelUpHp(10, 14, { mode: 'rolled', rerollOnes: true }, faces(10, 1, 7))).toMatchObject({ gain: 9, roll: 7 })
    expect(levelUpHp(6, 3, { mode: 'rolled', rerollOnes: false }, faces(6, 1)).gain).toBe(1)
  })
})

describe('encumbrance and exhaustion', () => {
  it('weighs what a character carries', () => {
    const items = [loot({ ownerId: 'p', qty: 3, weightLb: 2.5 }), loot({ ownerId: 'p', weightLb: 15 }), loot({ ownerId: null, weightLb: 99 })]
    expect(carriedWeight(items, 'p', 20)).toBe(42.5)
    expect(itemWeightLb('4 lb.')).toBe(4)
    expect(itemWeightLb('1/2 lb')).toBe(0.5)
    expect(itemWeightLb('')).toBe(0)
  })

  it('standard: only the capacity; variant: encumbered and heavily encumbered steps', () => {
    const std = defaultParams('encumbrance')
    expect(encumbrance(10, 100, { ...std, mode: 'standard' }).level).toBe('none')
    expect(encumbrance(10, 151, { ...std, mode: 'standard' })).toMatchObject({ level: 'over', capacity: 150 })
    const v = { ...std, mode: 'variant' as const }
    expect(encumbrance(10, 50, v).level).toBe('none')
    expect(encumbrance(10, 51, v)).toMatchObject({ level: 'encumbered', speedPenalty: 10 })
    expect(encumbrance(10, 101, v)).toMatchObject({ level: 'heavy', speedPenalty: 20 })
  })

  it('exhaustion: the 2014 effects in 5e, 2024 otherwise, or the rule’s choice', () => {
    expect(exhaustionMode(noRules(), '5e')).toBe('2014')
    expect(exhaustionMode(noRules(), '5.5e')).toBe('2024')
    expect(exhaustionMode(with1('exhaustion', { mode: '2024' }), '5e')).toBe('2024')
    expect(exhaustionEffect(2, '2014')).toMatch(/disadvantage on ability checks.*speed halved/i)
    expect(exhaustionEffect(2, '2024')).toMatch(/−4|-4/)
  })
})

/* ------------------------------ shop rates ------------------------------ */

const opened: Database.Database[] = []
afterEach(() => {
  for (const s of opened.splice(0)) s.close()
})
function world(): WorldDb {
  const sqlite = new Database(':memory:')
  sqlite.pragma('foreign_keys = ON')
  runMigrations(sqlite)
  opened.push(sqlite)
  const db = drizzle(sqlite, { schema })
  repo.ensureWorldRow(db, 'Valdorn')
  return db
}

describe('shop selling rate', () => {
  it('shops the DM never set follow the selling rate rule; a set rate stays until reset', () => {
    const db = world()
    const c = repo.createCampaign(db, { name: 'Test' }).id
    const shop = repo.createWikiPage(db, { type: 'shop', title: 'Glimmer Goods', data: { fields: {}, inventory: [] } }).id
    const other = repo.createWikiPage(db, { type: 'shop', title: 'Thornwild Traders', data: { fields: {}, inventory: [] } }).id
    expect(repo.getShopState(db, c, shop)).toMatchObject({ buyPct: 50, buyPctSet: false })
    const r = repo.createHouseRule(db, { kind: 'shopRates', params: { sellPct: 30 } })
    expect(repo.defaultBuyPct(db, c)).toBe(30)
    expect(repo.getShopState(db, c, shop).buyPct).toBe(30)
    // Changing another setting doesn't fix the rate.
    repo.updateShopState(db, c, shop, { attitudePct: 90 }, null)
    expect(repo.getShopState(db, c, shop)).toMatchObject({ buyPct: 30, buyPctSet: false, attitudePct: 90 })
    repo.updateShopState(db, c, other, { buyPct: 70 }, null)
    repo.updateHouseRule(db, r.id, { params: { sellPct: 25 } })
    expect(repo.getShopState(db, c, shop).buyPct).toBe(25)
    expect(repo.getShopState(db, c, other)).toMatchObject({ buyPct: 70, buyPctSet: true })
    expect(repo.updateShopState(db, c, other, { buyPctSet: false }, null)).toMatchObject({ buyPct: 25, buyPctSet: false })
    // Switched off in this campaign: back to half.
    repo.updateCampaign(db, c, { houseRulesOff: [r.id] })
    expect(repo.getShopState(db, c, shop).buyPct).toBe(50)
  })

  it('loot weight and set rates survive a snapshot restore, and older snapshots get defaults', () => {
    const db = world()
    const c = repo.createCampaign(db, { name: 'Test' }).id
    const shop = repo.createWikiPage(db, { type: 'shop', title: 'Glimmer Goods', data: { fields: {}, inventory: [] } }).id
    repo.createLootItem(db, c, { name: 'Anvil', weightLb: 120 })
    repo.updateShopState(db, c, shop, { buyPct: 65 }, null)
    const snap = timeline.captureSnapshot(db, c)
    timeline.restoreSnapshot(db, c, snap)
    expect(repo.listLootItems(db, c)[0]!.weightLb).toBe(120)
    expect(repo.getShopState(db, c, shop)).toMatchObject({ buyPct: 65, buyPctSet: true })
    const old = JSON.parse(JSON.stringify(snap)) as typeof snap
    for (const l of old.loot) delete (l as Partial<LootItemRecord>).weightLb
    for (const s of old.shopStates) delete (s as { buyPctSet?: boolean }).buyPctSet
    timeline.restoreSnapshot(db, c, old)
    expect(repo.listLootItems(db, c)[0]!.weightLb).toBe(0)
    expect(repo.getShopState(db, c, shop)).toMatchObject({ buyPct: 65, buyPctSet: true })
  })
})

describe('migration 0014', () => {
  it('adds loot weight, and keeps rates the DM had set', () => {
    const old = new Database(':memory:')
    opened.push(old)
    old.pragma('foreign_keys = ON')
    const all = bundledMigrations()
    runMigrations(old, all.slice(0, 14))
    old.prepare(`INSERT INTO worlds (id, name) VALUES ('w', 'W')`).run()
    old.prepare(`INSERT INTO campaigns (id, world_id, name) VALUES ('c', 'w', 'Old')`).run()
    old.prepare(`INSERT INTO wiki_pages (id, world_id, type, title, data, tags) VALUES ('s1', 'w', 'shop', 'One', '{}', '[]'), ('s2', 'w', 'shop', 'Two', '{}', '[]')`).run()
    old.prepare(`INSERT INTO shop_states (campaign_id, shop_id, buy_pct) VALUES ('c', 's1', 50), ('c', 's2', 60)`).run()
    old.prepare(`INSERT INTO loot_items (id, campaign_id, name) VALUES ('l', 'c', 'Rope')`).run()
    expect(runMigrations(old, all)).toEqual(['0014_phase16_variant_rules', '0015_phase17_species_overlays', '0016_phase18_gathering', '0017_phase19_world_calendar', '0018_phase20_crafting', '0019_map_layers', '0020_marker_versions', '0021_map_floors', '0022_map_media', '0023_wall_vision'])
    const db = drizzle(old, { schema })
    expect(repo.getShopState(db, 'c', 's1').buyPctSet).toBe(false)
    expect(repo.getShopState(db, 'c', 's2')).toMatchObject({ buyPct: 60, buyPctSet: true })
    expect(repo.listLootItems(db, 'c')[0]!.weightLb).toBe(0)
  })
})
