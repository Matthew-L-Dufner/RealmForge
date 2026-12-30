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
import { buildCampaignPackage, importCampaignPackage, readCampaignFile, writeCampaignFile } from '../src/main/services/campaignPackage'
import { applyHpChange } from '../src/renderer/lib/dnd'
import { actNow, blankCombatant, delayTurn, nextTurn, startCombat } from '../src/renderer/lib/encounter'
import {
  actionCount,
  actionPips,
  addBleed,
  addScaling,
  armorClass,
  attackBonus,
  deathSavesAfterHp,
  downedOptions,
  featureValue,
  improvedFeatures,
  passivePerceptionIn,
  pcHpPatch,
  renameDeep,
  renameTerms,
  renamedLanguage,
  renownIssues,
  resolveAttack,
  rollDeathSave,
  savingThrows,
  stackTempHp,
  threatRange,
  traitSaveDc,
  turnReminders,
  turnStartDamage,
  type Pc
} from '../src/renderer/lib/houseRules'
import type { Combatant, GameRules } from '../src/shared/domain'
import {
  activeRules,
  defaultParams,
  describeParams,
  HOUSE_RULE_KINDS,
  HOUSE_RULE_META,
  noRules,
  normalizeParams,
  type ActiveRules,
  type HouseRuleKind,
  type HouseRuleParamsMap,
  type HouseRuleRecord,
  type LanguageEntry
} from '../src/shared/houseRules'
import { emptyDeathSaves, emptySheet, normalizeSheet, type PcAttack, type PcSheet } from '../src/shared/pcSheet'

interface World {
  dir: string
  sqlite: Database.Database
  db: WorldDb
}

const opened: World[] = []
function makeWorld(name: string): World {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'rf-phase15-'))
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

/**
 * A made-up setting's rules for the engine tests. The catalogue defaults are neutral (SRD
 * languages, no renames, one enchantment of each effect); a DM's own values come from the
 * House Rules page or an import.
 */
const lang = (name: string, family: string, replaces: string[] = []): LanguageEntry => ({ name, family, replaces, notes: '' })
const tiers = (base: string, effect: string, rows: Record<string, unknown>[]) => rows.map((r, i) => ({ name: `${base} ${['I', 'II', 'III'][i]}`, effect, ...r }))
const SETTING: { [K in HouseRuleKind]?: HouseRuleParamsMap[K] } = {
  traitSaveDc: { base: 10, addLevel: true, addProficiency: false },
  dimLight: { name: 'Twilight Sight', replaces: 'Low-Light Vision', penalty: 5 },
  terms: {
    pairs: [
      { from: 'Underdark', to: 'Hollow Reaches', matchCase: false },
      { from: 'Weave', to: 'Lattice', matchCase: true },
      { from: 'Feywild', to: 'Thornwild', matchCase: false },
      { from: 'Mithral', to: 'Glimmersteel', matchCase: false }
    ]
  },
  languages: {
    languages: [
      lang('Hollow-Speech', 'Deep & Dark', ['Undercommon', 'Deep Speech']),
      lang('Gloam-Cant', 'Deep & Dark'),
      lang('Primal', 'Elemental', ['Primordial']),
      lang('Primal (Brine)', 'Elemental', ['Aquan']),
      lang('Thorn-Tongue', 'Elemental', ['Sylvan']),
      lang('Stonejaw', 'Folk', ['Giant']),
      lang('Celestial', 'Outer'),
      lang('Common', 'Folk')
    ]
  },
  enchantments: normalizeParams('enchantments', {
    keenFloor: 13,
    items: [
      ...tiers('Keen', 'keen', [{ keenSteps: 1 }, { keenSteps: 2 }]),
      ...tiers('Bleeding Edge', 'bleed', [
        { dice: '1d4', rounds: 15, damageTypes: ['piercing', 'slashing'] },
        { dice: '2d4', rounds: 15, damageTypes: ['piercing', 'slashing'] },
        { dice: '2d6', rounds: 20, damageTypes: ['piercing', 'slashing'] }
      ]),
      ...tiers('Thunderous', 'concussive', [
        { dice: '2d6', within: 3, damageTypes: ['bludgeoning'] },
        { dice: '4d6', within: 3, damageTypes: ['bludgeoning'] },
        { dice: '4d8', within: 3, damageTypes: ['bludgeoning'] }
      ]),
      ...tiers('Razor', 'sharpness', [
        { bonus: 10, damageTypes: ['piercing', 'slashing'] },
        { bonus: 20, damageTypes: ['piercing', 'slashing'] },
        { bonus: 30, damageTypes: ['piercing', 'slashing'] }
      ])
    ]
  }),
  materials: { masterworkAttack: 1, masterworkSaves: 1, masterworkCostGp: 200, adamantineConstructs: true, lightMetal: 'Glimmersteel', lightMetalSteps: 1, lightMetalMaxDex: 2 },
  renown: { threshold: 7 }
}

let n = 0
const rule = (kind: HouseRuleKind, over: Partial<HouseRuleRecord> = {}): HouseRuleRecord => ({
  id: `r${++n}`,
  worldId: 'w',
  kind,
  title: HOUSE_RULE_META[kind].title,
  text: '',
  params: SETTING[kind] ?? defaultParams(kind),
  editions: [],
  enabled: true,
  sortOrder: n,
  createdAt: n,
  updatedAt: n,
  ...over
})

/** The optional rules added later (tests/phase16.test.ts): off here, so crits roll as standard. */
const LATER_KINDS = new Set<HouseRuleKind>(['critDamage', 'initiative', 'monsterHp', 'deathSaves', 'flanking', 'concentration', 'potions', 'resting', 'levelling', 'encumbrance', 'exhaustion', 'levelUpHp', 'shopRates'])

/** Every Phase 15 rule kind on, with the made-up setting's settings. */
const allRules = (edition: GameRules = '5.5e'): ActiveRules =>
  activeRules(
    HOUSE_RULE_KINDS.filter((k) => !LATER_KINDS.has(k)).map((k) => rule(k, { editions: [...HOUSE_RULE_META[k].editions] })),
    edition
  )

const sheet = (over: Partial<PcSheet> = {}): PcSheet => ({ ...emptySheet(), ...over })
const pc = (over: Partial<Pc> = {}): Pc => ({
  level: 5,
  abilities: { str: 16, dex: 16, con: 14, int: 10, wis: 12, cha: 8 },
  sheet: sheet(),
  classes: 'Fighter 5',
  senses: '',
  passivePerception: 13,
  ...over
})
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

/** An rng that makes the next d20s come up as these naturals (other dice roll 1s). */
const d20s = (...naturals: number[]) => {
  const queue = [...naturals]
  return () => {
    const v = queue.shift()
    return v === undefined ? 0 : (v - 1) / 20 + 0.001
  }
}

/* ------------------------------- catalogue ------------------------------- */

describe('house rule catalogue', () => {
  it('has defaults, a title and a summary for every kind', () => {
    for (const k of HOUSE_RULE_KINDS) {
      expect(normalizeParams(k, defaultParams(k))).toEqual(defaultParams(k))
      expect(HOUSE_RULE_META[k].title).toBeTruthy()
      expect(describeParams(k, defaultParams(k))).toBeTruthy()
    }
  })

  it('validates settings and fills in what is missing', () => {
    expect(normalizeParams('tempHp', { cap: '15' })).toEqual({ cap: 15, lockNonStacking: false })
    expect(normalizeParams('tempHp', { cap: 'lots' })).toEqual({ cap: 10, lockNonStacking: false })
    expect(normalizeParams('twoActions', { level: 99, actions: 0 })).toEqual({ level: 30, actions: 1, creatureCr: 5 })
    expect(normalizeParams('scaling', { combatLevels: [8, 4, 4, 'x', 40] }).combatLevels).toEqual([4, 8])
    expect(normalizeParams('naturalArmor', { maxDex: '' })).toEqual({ maxDex: null })
    expect(normalizeParams('naturalArmor', { maxDex: 3 })).toEqual({ maxDex: 3 })
    const ench = normalizeParams('enchantments', { items: [{ name: 'Keen I', effect: 'keen' }, { name: 'Keen I', effect: 'keen' }, { name: '' }, { name: 'Odd', effect: 'zap', dice: 'not dice' }] })
    expect(ench.items.map((e) => [e.id, e.effect])).toEqual([
      ['keen-i', 'keen'],
      ['keen-i-2', 'keen'],
      ['odd', 'note']
    ])
    expect(normalizeParams('terms', { pairs: [{ from: 'A', to: 'A' }, { from: 'Underdark', to: 'Hollow Reaches' }] }).pairs).toEqual([{ from: 'Underdark', to: 'Hollow Reaches', matchCase: false }])
  })

  it('defaults are neutral: standard rules and SRD names, nothing renamed', () => {
    expect(defaultParams('traitSaveDc')).toEqual({ base: 8, addLevel: false, addProficiency: true })
    expect(defaultParams('terms').pairs).toEqual([])
    const langs = defaultParams('languages').languages
    expect(langs.map((l) => l.name)).toEqual(expect.arrayContaining(['Common', 'Dwarvish', 'Elvish', 'Deep Speech', 'Sylvan', 'Undercommon']))
    expect(langs.every((l) => l.replaces.length === 0)).toBe(true)
    expect(defaultParams('dimLight')).toEqual({ name: 'Low-Light Vision', replaces: '', penalty: 5 })
    expect(defaultParams('materials')).toMatchObject({ lightMetal: 'Mithral', adamantineConstructs: false })
    expect(defaultParams('enchantments').items.map((e) => e.effect)).toEqual(['keen', 'bleed', 'concussive', 'sharpness'])
    expect(defaultParams('twoActions')).toMatchObject({ level: 5, actions: 2 })
    // The catalogue defaults rename nothing.
    const neutral = activeRules(HOUSE_RULE_KINDS.map((k) => ({ ...rule(k), params: defaultParams(k) })), '5.5e')
    expect(neutral.terms).toEqual([])
  })
})

describe('activeRules', () => {
  it('applies enabled rules for the edition, minus those switched off in the campaign', () => {
    const temp = rule('tempHp', { params: { cap: 12, lockNonStacking: false } })
    const two = rule('twoActions', { editions: ['5e', '5.5e'] })
    const off = rule('delay', { enabled: false })
    const speech = rule('freeSpeech')
    const list = [temp, two, off, speech]
    expect(activeRules(list, '5.5e').tempHp).toEqual({ cap: 12, lockNonStacking: false })
    expect(activeRules(list, '5.5e').twoActions).not.toBeNull()
    expect(activeRules(list, '3.5e').twoActions).toBeNull()
    expect(activeRules(list, '5.5e').delay).toBe(false)
    expect(activeRules(list, '5.5e').freeSpeech).toBe(true)
    expect(activeRules(list, '5.5e', [speech.id]).freeSpeech).toBe(false)
    expect(activeRules(list, '5.5e', [speech.id]).ids).toEqual([temp.id, two.id])
  })

  it('takes the first of a single-valued rule and merges list rules', () => {
    const a = rule('tempHp', { params: { cap: 5, lockNonStacking: false } })
    const b = rule('tempHp', { params: { cap: 20, lockNonStacking: false } })
    const terms = rule('terms', { params: { pairs: [{ from: 'Underdark', to: 'Hollow Reaches', matchCase: false }] } })
    const langs = rule('languages')
    const dim = rule('dimLight', { editions: ['5.5e'] })
    const active = activeRules([a, b, terms, langs, dim], '5.5e')
    expect(active.tempHp?.cap).toBe(5)
    const froms = active.terms.map((t) => t.from)
    expect(froms).toContain('Underdark')
    expect(froms).toContain('Sylvan')
    expect(froms).toContain('Low-Light Vision')
    expect(activeRules([dim], '5e').terms).toEqual([])
  })
})

/* ---------------------------------- HP ----------------------------------- */

describe('temporary hit points', () => {
  it('stack up to the cap with the house rule, else keep the larger', () => {
    expect(stackTempHp(5, 8, null)).toBe(8)
    expect(stackTempHp(5, 8, { cap: 10 })).toBe(10)
    expect(stackTempHp(3, 4, { cap: 10 })).toBe(7)
    expect(stackTempHp(15, 5, { cap: 10 })).toBe(15)
    expect(stackTempHp(0, 14, { cap: 10 })).toBe(14)
    expect(stackTempHp(15, 5, { cap: null })).toBe(20)
    const state = { hpCurrent: 20, hpMax: 30, hpTemp: 6 }
    expect(applyHpChange(state, { kind: 'temp', amount: 6 })).toEqual({ hpCurrent: 20, hpTemp: 6 })
    expect(applyHpChange(state, { kind: 'temp', amount: 6 }, { tempStack: { cap: 10, lockNonStacking: false } })).toEqual({ hpCurrent: 20, hpTemp: 10, tempLock: false })
  })
})

/* -------------------------------- trait DC ------------------------------- */

describe('trait save DC', () => {
  it('is 10 + level + ability modifier', () => {
    const rules = allRules()
    expect(traitSaveDc(pc(), 'con', rules)).toBe(10 + 5 + 2)
    expect(traitSaveDc(pc({ level: 12 }), 'cha', rules)).toBe(10 + 12 - 1)
    expect(traitSaveDc(pc(), 'con', noRules())).toBeNull()
    const withPb = activeRules([rule('traitSaveDc', { params: { base: 8, addLevel: false, addProficiency: true } })], '5.5e')
    expect(traitSaveDc(pc(), 'con', withPb)).toBe(8 + 2 + 3)
  })
})

/* --------------------------------- armor --------------------------------- */

describe('armor class', () => {
  const dex = (score: number, s: Partial<PcSheet['armor']>) => pc({ abilities: { str: 10, dex: score, con: 10, int: 10, wis: 10, cha: 10 }, sheet: sheet({ armor: { ...emptySheet().armor, auto: true, ...s } }) })

  it('caps medium armor and natural armor without the house rule', () => {
    expect(armorClass(dex(18, { kind: 'medium', base: 14 }), '5.5e', noRules()).ac).toBe(16)
    expect(armorClass(dex(18, { kind: 'natural', base: 13 }), '5.5e', noRules()).ac).toBe(15)
    expect(armorClass(dex(18, { kind: 'light', base: 12 }), '5.5e', noRules()).ac).toBe(16)
    expect(armorClass(dex(18, { kind: 'heavy', base: 18, shield: 2 }), '5.5e', noRules()).ac).toBe(20)
    expect(armorClass(dex(18, { kind: 'none' }), '5.5e', noRules()).ac).toBe(14)
  })

  it('uncaps natural armor DEX with the house rule', () => {
    const r = armorClass(dex(20, { kind: 'natural', base: 13 }), '5.5e', allRules())
    expect(r.ac).toBe(18)
    expect(r.maxDex).toBeNull()
    const capped = activeRules([rule('naturalArmor', { params: { maxDex: 3 } })], '5.5e')
    expect(armorClass(dex(20, { kind: 'natural', base: 13 }), '5.5e', capped).ac).toBe(16)
    // 3.5e: natural armor stacks with the full DEX bonus.
    expect(armorClass(dex(18, { kind: 'medium', base: 5, maxDex: 2, natural: 3 }), '3.5e', allRules('3.5e')).ac).toBe(10 + 5 + 4 + 3)
    expect(armorClass(dex(18, { kind: 'medium', base: 5, maxDex: 2, natural: 3 }), '3.5e', noRules('3.5e')).ac).toBe(10 + 5 + 2 + 3)
  })

  it('light-metal armor counts one category lighter with +2 max DEX', () => {
    const plate = armorClass(dex(18, { kind: 'heavy', base: 18, material: 'lightMetal' }), '5.5e', allRules())
    expect(plate.category).toBe('medium')
    expect(plate.ac).toBe(20)
    const breast = armorClass(dex(18, { kind: 'medium', base: 14, material: 'lightMetal' }), '5.5e', allRules())
    expect(breast.category).toBe('light')
    expect(breast.ac).toBe(18)
    const full = armorClass(dex(18, { kind: 'heavy', base: 8, maxDex: 1, material: 'lightMetal' }), '3.5e', allRules('3.5e'))
    expect(full.ac).toBe(10 + 8 + 3)
  })

  it('masterwork armor adds to saves', () => {
    const p = pc({ sheet: sheet({ saveProf: ['con'], armor: { ...emptySheet().armor, kind: 'heavy', base: 16, material: 'masterwork' } }) })
    const saves = savingThrows(p, '5.5e', allRules())
    expect(saves.find((s) => s.key === 'con')!.value).toBe(2 + 3 + 1)
    expect(saves.find((s) => s.key === 'str')!.value).toBe(3 + 1)
    expect(savingThrows(p, '5.5e', noRules()).find((s) => s.key === 'con')!.value).toBe(5)
    const p35 = pc({ sheet: sheet({ baseSaves: { fort: 4, ref: 1, will: 1 }, armor: { ...emptySheet().armor, kind: 'heavy', base: 8, material: 'masterwork' } }) })
    expect(savingThrows(p35, '3.5e', allRules('3.5e')).map((s) => s.value)).toEqual([4 + 2 + 1, 1 + 3 + 1, 1 + 1 + 1])
  })
})

/* -------------------------------- attacks -------------------------------- */

describe('attacks', () => {
  const keen = (steps: 1 | 2) => (steps === 1 ? 'keen-i' : 'keen-ii')

  it('keen doubles the threat range down to 13', () => {
    expect(threatRange(20, 0)).toBe(20)
    expect(threatRange(20, 1)).toBe(19)
    expect(threatRange(19, 1)).toBe(17)
    expect(threatRange(17, 1)).toBe(13)
    expect(threatRange(20, 2)).toBe(17)
    expect(threatRange(19, 2)).toBe(13)
    expect(threatRange(17, 2)).toBe(13)
    expect(threatRange(19, 2, 15)).toBe(15)
  })

  it('adds masterwork, proficiency and magic to the attack bonus', () => {
    expect(attackBonus(pc(), attack({ material: 'masterwork', bonus: 1 }), '5.5e', allRules()).total).toBe(3 + 3 + 1 + 1)
    expect(attackBonus(pc(), attack({ material: 'masterwork' }), '5.5e', noRules()).total).toBe(6)
    expect(attackBonus(pc(), attack({ toHit: 5 }), '3.5e', noRules('3.5e')).total).toBe(8)
  })

  it('a keen weapon crits on 19 and sharpness adds damage on the crit', () => {
    const rules = allRules()
    const out = resolveAttack({ pc: pc(), attack: attack({ enchantments: [keen(1), 'razor-i'] }), edition: '5.5e', rules, target: { name: 'Orc', ac: 26, type: 'humanoid' }, rng: d20s(19) })
    expect(out.hit).toBe(true)
    expect(out.crit).toBe(true)
    expect(out.damage.map((d) => [d.label, d.expr])).toEqual([
      ['Longsword', '2d8+3'],
      ['Razor I', '10']
    ])
    const miss = resolveAttack({ pc: pc(), attack: attack({ enchantments: ['razor-i'] }), edition: '5.5e', rules, target: { name: 'Orc', ac: 26, type: 'humanoid' }, rng: d20s(19) })
    expect(miss.hit).toBe(false)
    expect(miss.totalDamage).toBe(0)
  })

  it('a bleed enchantment puts a timed bleed on the target on a crit', () => {
    const out = resolveAttack({ pc: pc(), attack: attack({ enchantments: ['bleeding-edge-iii'] }), edition: '5.5e', rules: allRules(), target: { name: 'Orc', ac: 10, type: '' }, rng: d20s(20) })
    expect(out.conditions).toEqual([{ name: 'Bleeding', rounds: 20, damage: '2d6', damageType: 'bleed' }])
    const stronger = addBleed([{ name: 'Bleeding', rounds: 15, damage: '1d4' }], out.conditions[0]!)
    expect(stronger).toEqual([out.conditions[0]])
    expect(addBleed(stronger, { name: 'Bleeding', rounds: 15, damage: '1d4' })).toEqual(stronger)
    expect(turnStartDamage(stronger, () => 0.99)).toEqual([{ condition: 'Bleeding', amount: 12 }])
  })

  it('enchantments only work on the right damage type', () => {
    const out = resolveAttack({ pc: pc(), attack: attack({ damageType: 'bludgeoning', enchantments: ['bleeding-edge-i'] }), edition: '5.5e', rules: allRules(), target: { name: 'Orc', ac: 10, type: '' }, rng: d20s(20) })
    expect(out.conditions).toEqual([])
    expect(out.notes.join(' ')).toContain('needs a piercing or slashing weapon')
  })

  it('a concussive enchantment hits on a near miss within 3 of AC', () => {
    const mace = attack({ name: 'Mace', damage: '1d6', damageType: 'bludgeoning', enchantments: ['thunderous-i'] })
    // +6 to hit: 8 + 6 = 14 against AC 16 is a miss by 2.
    const near = resolveAttack({ pc: pc(), attack: mace, edition: '5.5e', rules: allRules(), target: { name: 'Knight', ac: 16, type: 'humanoid' }, rng: d20s(8) })
    expect(near.hit).toBe(false)
    expect(near.nearMiss).toBe(true)
    expect(near.damage.map((d) => d.expr)).toEqual(['2d6'])
    const far = resolveAttack({ pc: pc(), attack: mace, edition: '5.5e', rules: allRules(), target: { name: 'Knight', ac: 16, type: 'humanoid' }, rng: d20s(5) })
    expect(far.nearMiss).toBe(false)
    expect(far.totalDamage).toBe(0)
    const hit = resolveAttack({ pc: pc(), attack: mace, edition: '5.5e', rules: allRules(), target: { name: 'Knight', ac: 16, type: 'humanoid' }, rng: d20s(15) })
    expect(hit.damage.map((d) => d.expr)).toEqual(['1d6+3', '2d6'])
  })

  it('adamantine weapons crit constructs', () => {
    const axe = attack({ material: 'adamantine' })
    const golem = resolveAttack({ pc: pc(), attack: axe, edition: '5.5e', rules: allRules(), target: { name: 'Golem', ac: 12, type: 'construct' }, rng: d20s(12) })
    expect(golem.crit).toBe(true)
    const orc = resolveAttack({ pc: pc(), attack: axe, edition: '5.5e', rules: allRules(), target: { name: 'Orc', ac: 12, type: 'humanoid' }, rng: d20s(12) })
    expect(orc.crit).toBe(false)
    expect(resolveAttack({ pc: pc(), attack: axe, edition: '5.5e', rules: noRules(), target: { name: 'Golem', ac: 12, type: 'construct' }, rng: d20s(12) }).crit).toBe(false)
  })

  it('3.5e threats need a confirmation roll and multiply damage', () => {
    const scimitar = attack({ critRange: 18, critMult: 2, toHit: 5, damage: '1d6' })
    const ok = resolveAttack({ pc: pc(), attack: scimitar, edition: '3.5e', rules: noRules('3.5e'), target: { name: 'Orc', ac: 14, type: '' }, rng: d20s(18, 10) })
    expect(ok.threat).toBe(true)
    expect(ok.crit).toBe(true)
    expect(ok.damage[0]!.expr).toBe('2d6+6')
    const no = resolveAttack({ pc: pc(), attack: scimitar, edition: '3.5e', rules: noRules('3.5e'), target: { name: 'Orc', ac: 14, type: '' }, rng: d20s(18, 2) })
    expect(no.threat).toBe(true)
    expect(no.crit).toBe(false)
    expect(no.damage[0]!.expr).toBe('1d6+3')
  })
})

/* -------------------------------- actions -------------------------------- */

const combatant = (name: string, init: number, over: Partial<Combatant> = {}): Combatant => ({ ...blankCombatant({ name, kind: 'creature' }), id: name, initiative: init, ...over })

describe('two actions', () => {
  it('gives level 5+ PCs and CR 5+ creatures two actions', () => {
    const rules = allRules()
    expect(actionCount({ kind: 'pc', cr: null }, 5, rules)).toBe(2)
    expect(actionCount({ kind: 'pc', cr: null }, 4, rules)).toBe(1)
    expect(actionCount({ kind: 'creature', cr: '5' }, undefined, rules)).toBe(2)
    expect(actionCount({ kind: 'creature', cr: '1/2' }, undefined, rules)).toBe(1)
    expect(actionCount({ kind: 'custom', cr: null, actions: 3 }, undefined, rules)).toBe(3)
    expect(actionCount({ kind: 'pc', cr: null }, 20, noRules())).toBe(1)
  })

  it('shows 5e and 3.5e pips', () => {
    expect(actionPips('5.5e', 2).map((p) => p.key)).toEqual(['a1', 'a2', 'bonus', 'reaction'])
    expect(actionPips('3.5e', 1).map((p) => p.label)).toEqual(['Standard', 'Move', 'Swift', 'Immediate'])
    expect(actionPips('3.5e', 2).map((p) => p.key)).toEqual(['a1', 'a2', 'swift', 'immediate'])
  })

  it('clears spent pips when a combatant’s turn starts', () => {
    const s = startCombat([combatant('A', 20, { spent: ['a1'] }), combatant('B', 10, { spent: ['a1', 'reaction'] })])
    const n2 = nextTurn(s)
    expect(n2.turnId).toBe('B')
    expect(n2.combatants.find((c) => c.id === 'B')!.spent).toEqual([])
    expect(n2.combatants.find((c) => c.id === 'A')!.spent).toEqual(['a1'])
  })
})

describe('delaying a turn', () => {
  it('acts after another combatant and keeps the order for the next round', () => {
    const list = [combatant('A', 20), combatant('B', 15, { conditions: [{ name: 'Poisoned', rounds: 1 }] }), combatant('C', 10), combatant('D', 5)]
    let s = startCombat(list)
    s = nextTurn(s) // B's turn
    expect(s.turnId).toBe('B')
    const delayed = delayTurn(s)
    expect(delayed.turnId).toBe('C')
    // No timers tick on a delay.
    expect(delayed.combatants.find((c) => c.id === 'B')!.conditions).toEqual([{ name: 'Poisoned', rounds: 1 }])
    expect(delayed.combatants.find((c) => c.id === 'B')!.delayed).toBe(true)
    const now = actNow(delayed, 'B')
    expect(now.turnId).toBe('B')
    expect(now.combatants.find((c) => c.id === 'B')!.delayed).toBe(false)
    expect(now.combatants.find((c) => c.id === 'B')!.resumeAfter).toBe('C')
    const after = nextTurn(now)
    expect(after.turnId).toBe('D')
    expect(after.round).toBe(1)
    expect(after.expired).toEqual([{ combatant: 'B', condition: 'Poisoned' }])
    const r2a = nextTurn(after)
    expect([r2a.turnId, r2a.round]).toEqual(['A', 2])
    const r2b = nextTurn(r2a)
    expect(r2b.turnId).toBe('B')
  })

  it('acting after the last combatant moves on to the next round', () => {
    let s = startCombat([combatant('A', 20), combatant('B', 15)])
    s = delayTurn(s) // A delays, B's turn
    const now = actNow(s, 'A')
    expect(now.turnId).toBe('A')
    const after = nextTurn(now)
    expect([after.turnId, after.round]).toEqual(['A', 2])
  })

  it('only delayed combatants can act now', () => {
    const s = startCombat([combatant('A', 20), combatant('B', 15)])
    expect(actNow(s, 'B').turnId).toBe('A')
  })
})

/* ------------------------------ death saves ------------------------------ */

describe('death saves', () => {
  it('rolls successes, failures and natural 1s and 20s', () => {
    const ds = emptyDeathSaves()
    expect(rollDeathSave(ds, 12).saves.success).toBe(1)
    expect(rollDeathSave(ds, 9).saves.fail).toBe(1)
    expect(rollDeathSave(ds, 1).saves.fail).toBe(2)
    expect(rollDeathSave(ds, 20)).toMatchObject({ regain: 1, result: 'conscious' })
    expect(rollDeathSave({ ...ds, success: 2 }, 15)).toMatchObject({ result: 'stable', saves: { stable: true } })
    expect(rollDeathSave({ ...ds, fail: 2 }, 3).result).toBe('dead')
  })

  it('offers the downed option only with no failed saves, once per drop', () => {
    const rules = allRules()
    expect(downedOptions(emptyDeathSaves(), rules)).toEqual({ stabilize: true, inspire: true })
    expect(downedOptions({ ...emptyDeathSaves(), fail: 1 }, rules)).toBeNull()
    expect(downedOptions({ ...emptyDeathSaves(), optionUsed: true }, rules)).toBeNull()
    expect(downedOptions(emptyDeathSaves(), noRules())).toBeNull()
    const lenient = activeRules([rule('downed', { params: { maxFailed: 1, stabilize: false, inspire: true, oncePerDowned: false } })], '5.5e')
    expect(downedOptions({ ...emptyDeathSaves(), fail: 1, optionUsed: true }, lenient)).toEqual({ stabilize: false, inspire: true })
  })

  it('follows HP: damage at 0 HP fails a save, healing resets', () => {
    const ds = { ...emptyDeathSaves(), success: 2, stable: true }
    expect(deathSavesAfterHp(ds, 0, 0, 5)).toEqual({ ...ds, stable: false, fail: 1 })
    expect(deathSavesAfterHp(ds, 0, 0, 5, true).fail).toBe(2)
    expect(deathSavesAfterHp(ds, 0, 4, 0)).toEqual(emptyDeathSaves())
    expect(deathSavesAfterHp({ ...ds, optionUsed: true }, 6, 0, 6)).toEqual(emptyDeathSaves())
    const downed = { hpCurrent: 0, hpTemp: 0, conditions: ['Unconscious'], sheet: sheet({ deathSaves: { success: 1, fail: 2, stable: false, optionUsed: true } }) }
    expect(pcHpPatch(downed, { hpCurrent: 3, hpTemp: 0 })).toEqual({ hpCurrent: 3, hpTemp: 0, conditions: [], sheet: { ...downed.sheet, deathSaves: emptyDeathSaves() } })
    const up = { hpCurrent: 5, hpTemp: 0, conditions: [], sheet: sheet() }
    expect(pcHpPatch(up, { hpCurrent: 0, hpTemp: 0 })).toEqual({ hpCurrent: 0, hpTemp: 0, conditions: ['Unconscious'] })
  })
})

/* -------------------------------- scaling -------------------------------- */

describe('scaling features', () => {
  it('combat features step at 4/8/12/16/20, magic at 1st + every 3 levels', () => {
    const rules = allRules()
    const dice = { id: 'f', name: 'Sneak dice', schedule: 'combat' as const, base: '1d6', step: '1d6' }
    const magic = { id: 'm', name: 'Cavern-craft', schedule: 'magic' as const, base: '2', step: '1' }
    expect(featureValue(dice, 3, rules)).toEqual({ value: '1d6', steps: 0, next: 4 })
    expect(featureValue(dice, 8, rules)).toEqual({ value: '3d6', steps: 2, next: 12 })
    expect(featureValue(dice, 20, rules).value).toBe('6d6')
    expect(featureValue(magic, 1, rules).value).toBe('2')
    expect(featureValue(magic, 3, rules).value).toBe('3')
    expect(featureValue(magic, 18, rules)).toEqual({ value: '8', steps: 6, next: null })
    const every3 = activeRules([rule('scaling', { params: { ...defaultParams('scaling'), legacy35: 'every3' } })], '3.5e')
    expect(featureValue(dice, 6, every3).value).toBe('3d6')
    expect(addScaling('2', '1d6', 2)).toBe('2 + 2d6')
    const s = sheet({ features: [dice, magic] })
    expect(improvedFeatures(s, 3, 4, rules)).toEqual([{ name: 'Sneak dice', before: '1d6', after: '2d6' }])
    expect(improvedFeatures(s, 5, 6, rules)).toEqual([{ name: 'Cavern-craft', before: '3', after: '4' }])
  })
})

/* --------------------------------- renown -------------------------------- */

describe('faction renown', () => {
  const factions = [{ id: 'f1', name: 'Iron Order', subclasses: ['Oath of Iron'] }]
  it('warns when a character has levels in a faction subclass below the threshold', () => {
    const rules = allRules()
    const p = pc({ classes: 'Paladin 5 (Oath of Iron)', sheet: sheet({ renown: [{ factionId: 'f1', name: 'Iron Order', score: 5 }] }) })
    expect(renownIssues(p, factions, rules)).toEqual([{ factionId: 'f1', faction: 'Iron Order', subclass: 'Oath of Iron', score: 5, threshold: 7 }])
    expect(renownIssues({ ...p, sheet: sheet({ renown: [{ factionId: 'f1', name: 'Iron Order', score: 7 }] }) }, factions, rules)).toEqual([])
    expect(renownIssues({ ...p, classes: 'Paladin 5 (Oath of Ironwood)' }, factions, rules)).toEqual([])
    expect(renownIssues(p, factions, noRules())).toEqual([])
    // Renown kept by name when the faction page is gone.
    expect(renownIssues({ ...p, sheet: sheet({ renown: [{ factionId: null, name: 'iron order', score: 9 }] }) }, factions, rules)).toEqual([])
  })
})

/* ---------------------------------- terms -------------------------------- */

describe('setting terms and languages', () => {
  const rules = allRules()
  it('renames whole words and keeps case', () => {
    expect(renameTerms('Languages Undercommon, Deep Speech', rules.terms)).toBe('Languages Hollow-Speech, Hollow-Speech')
    expect(renameTerms('It walks the Underdark and the Feywild.', rules.terms)).toBe('It walks the Hollow Reaches and the Thornwild.')
    expect(renameTerms('a coat of mithral links', rules.terms)).toBe('a coat of glimmersteel links')
    expect(renameTerms('They weave the Weave.', rules.terms)).toBe('They weave the Lattice.')
    expect(renameTerms('Sylvanesque Giants', rules.terms)).toBe('Sylvanesque Giants')
    expect(renameTerms('Giant, Aquan, Primordial', rules.terms)).toBe('Stonejaw, Primal (Brine), Primal')
    expect(renameTerms('Low-Light Vision 60 ft.', rules.terms)).toBe('Twilight Sight 60 ft.')
    expect(renameTerms('Low-Light Vision', allRules('5e').terms)).toBe('Low-Light Vision')
  })

  it('renames stat blocks deeply and finds legacy languages', () => {
    const stats = { languages: 'Common, Sylvan', traits: [{ name: 'Fey Step', text: 'It returns to the Feywild.' }] }
    expect(renameDeep(stats, rules.terms)).toEqual({ languages: 'Common, Thorn-Tongue', traits: [{ name: 'Fey Step', text: 'It returns to the Thornwild.' }] })
    expect(renamedLanguage('undercommon', rules)).toBe('Hollow-Speech')
    expect(renamedLanguage('Common', rules)).toBeNull()
  })
})

/* ------------------------------- dim light ------------------------------- */

describe('passive Perception in the dark', () => {
  const rules = allRules()
  it('keeps passive Perception in dim light with the trait or darkvision', () => {
    expect(passivePerceptionIn(pc({ senses: '' }), 'dim', rules)).toEqual({ value: 8, note: 'dim light −5' })
    expect(passivePerceptionIn(pc({ senses: 'Twilight Sight 60 ft.' }), 'dim', rules).value).toBe(13)
    expect(passivePerceptionIn(pc({ senses: 'Low-light vision' }), 'dim', rules).value).toBe(13)
    expect(passivePerceptionIn(pc({ senses: 'Darkvision 60 ft.' }), 'dark', rules)).toEqual({ value: 8, note: 'darkvision 60 ft (darkness as dim light)' })
    expect(passivePerceptionIn(pc({ senses: 'Twilight Sight 60 ft.' }), 'dark', rules).value).toBeNull()
    expect(passivePerceptionIn(pc({ senses: 'Twilight Sight' }), 'dim', noRules()).value).toBe(8)
  })
})

/* ------------------------------- reminders ------------------------------- */

describe('turn reminders', () => {
  it('names the combatants with Combat Reflexes for charges', () => {
    const rules = allRules()
    const orc = combatant('Orc Captain', 10, { notes: 'Has Combat Reflexes' })
    const goblin = combatant('Goblin', 12)
    const lines = turnReminders(rules, [orc, goblin])
    expect(lines.some((l) => l.includes('more than 5 ft'))).toBe(true)
    expect(lines.some((l) => l.includes('Combat Reflexes: Orc Captain'))).toBe(true)
    expect(lines.some((l) => l.includes('free action'))).toBe(true)
    expect(turnReminders(noRules(), [orc])).toEqual([])
  })
})

/* ---------------------------------- data --------------------------------- */

describe('house rules in the database', () => {
  it('creates, validates, updates and deletes world house rules', () => {
    const w = makeWorld('Rules')
    const r = repo.createHouseRule(w.db, { kind: 'tempHp', params: { cap: '12' } as never })
    expect(r).toMatchObject({ kind: 'tempHp', title: 'Temporary hit points stack', params: { cap: 12 }, editions: [], enabled: true })
    const dim = repo.createHouseRule(w.db, { kind: 'dimLight' })
    expect(dim.editions).toEqual(['5.5e'])
    expect(() => repo.createHouseRule(w.db, { kind: 'bogus' as never })).toThrow()
    const up = repo.updateHouseRule(w.db, r.id, { params: { cap: -5, lockNonStacking: false }, editions: ['5e', 'x' as never], enabled: false, title: '  ' })
    expect(up).toMatchObject({ params: { cap: 0 }, editions: ['5e'], enabled: false, title: 'Temporary hit points stack' })
    expect(repo.listHouseRules(w.db).map((x) => x.id)).toEqual([r.id, dim.id])
    repo.deleteHouseRule(w.db, r.id)
    expect(repo.listHouseRules(w.db).map((x) => x.id)).toEqual([dim.id])
  })

  it('switches rules off per campaign', () => {
    const w = makeWorld('Rules')
    const c = repo.createCampaign(w.db, { name: 'C' })
    expect(c.houseRulesOff).toEqual([])
    expect(repo.updateCampaign(w.db, c.id, { houseRulesOff: ['a', 'a', 3 as never] }).houseRulesOff).toEqual(['a'])
  })

  it('stores and cleans character sheets; deleting a faction keeps its name', () => {
    const w = makeWorld('Rules')
    const c = repo.createCampaign(w.db, { name: 'C' })
    const faction = repo.createWikiPage(w.db, { type: 'faction', title: 'Iron Order' })
    const pcRow = repo.createCharacter(w.db, c.id, { name: 'Ari', sheet: { languages: 'Common, Elvish', renown: [{ factionId: faction.id, name: 'Iron Order', score: 8 }] } as never })
    expect(pcRow.sheet.languages).toEqual(['Common', 'Elvish'])
    expect(pcRow.sheet.armor.kind).toBe('none')
    const up = repo.updateCharacter(w.db, pcRow.id, { sheet: { ...pcRow.sheet, attacks: [{ name: 'Axe', damage: '1d12', critRange: 1 } as never] } })
    expect(up.sheet.attacks[0]).toMatchObject({ name: 'Axe', damage: '1d12', critRange: 2, ability: 'str', proficient: true })
    repo.deleteWikiPage(w.db, faction.id)
    expect(repo.getCharacter(w.db, pcRow.id)!.sheet.renown).toEqual([{ factionId: null, name: 'Iron Order', score: 8 }])
  })

  it('old characters read with a full sheet', () => {
    expect(normalizeSheet({})).toEqual(emptySheet())
    expect(normalizeSheet(null)).toEqual(emptySheet())
  })

  it('travels with campaign files and survives restores', () => {
    const w = makeWorld('Rules')
    const c = repo.createCampaign(w.db, { name: 'C' })
    const rule1 = repo.createHouseRule(w.db, { kind: 'renown' })
    const faction = repo.createWikiPage(w.db, { type: 'faction', title: 'Iron Order' })
    repo.updateCampaign(w.db, c.id, { houseRulesOff: [rule1.id] })
    repo.createCharacter(w.db, c.id, { name: 'Ari', sheet: { ...emptySheet(), renown: [{ factionId: faction.id, name: 'Iron Order', score: 8 }] } })
    const file = path.join(w.dir, 'c.rfcampaign')
    writeCampaignFile(buildCampaignPackage(w.db, w.dir, c.id), file, w.dir)
    const pkg = readCampaignFile(file)
    expect(pkg.world.houseRules.map((r) => r.id)).toEqual([rule1.id])
    expect(pkg.world.wiki.map((p) => p.id)).toContain(faction.id)
    const other = makeWorld('Other')
    const imported = importCampaignPackage(other.db, other.dir, pkg)
    expect(imported.houseRulesOff).toEqual([rule1.id])
    expect(repo.listHouseRules(other.db).map((r) => r.kind)).toEqual(['renown'])
    expect(repo.listCharacters(other.db, imported.id)[0]!.sheet.renown[0]!.factionId).toBe(faction.id)
    // Importing again adds no second copy of the rule.
    importCampaignPackage(other.db, other.dir, pkg)
    expect(repo.listHouseRules(other.db)).toHaveLength(1)

    // A snapshot from before Phase 15 restores with an empty sheet.
    const snap = timeline.captureSnapshot(w.db, c.id)
    const old = { ...snap, characters: snap.characters.map(({ sheet: _s, ...rest }) => rest) } as never
    timeline.restoreSnapshot(w.db, c.id, old)
    expect(repo.listCharacters(w.db, c.id)[0]!.sheet).toEqual(emptySheet())
  })
})

describe('migration 0013', () => {
  it('adds house rules, campaign switches and character sheets to a Phase 14 world', () => {
    const old = new Database(':memory:')
    old.pragma('foreign_keys = ON')
    const all = bundledMigrations()
    runMigrations(old, all.slice(0, 13))
    old.prepare(`INSERT INTO worlds (id, name) VALUES ('w', 'W')`).run()
    old.prepare(`INSERT INTO campaigns (id, world_id, name) VALUES ('c', 'w', 'Old')`).run()
    old.prepare(`INSERT INTO characters (id, campaign_id, name, abilities, conditions) VALUES ('p', 'c', 'Ari', '{"str":10,"dex":10,"con":10,"int":10,"wis":10,"cha":10}', '[]')`).run()
    expect(runMigrations(old, all)).toEqual(['0013_phase15_house_rules', '0014_phase16_variant_rules', '0015_phase17_species_overlays', '0016_phase18_gathering', '0017_phase19_world_calendar', '0018_phase20_crafting', '0019_map_layers', '0020_marker_versions', '0021_map_floors', '0022_map_media', '0023_wall_vision'])
    const db = drizzle(old, { schema })
    expect(repo.getCampaign(db, 'c')!.houseRulesOff).toEqual([])
    expect(repo.getCharacter(db, 'p')!.sheet).toEqual(emptySheet())
    expect(repo.createHouseRule(db, { kind: 'delay' }).kind).toBe('delay')
    old.close()
  })
})
