import { describe, expect, it } from 'vitest'
import { applyHpChange, parseHpInput, resolveHpChange, type HpRuleOptions } from '../src/renderer/lib/dnd'
import { critHealText, critHealThreshold, hpRuleOptions, pcHpPatch, rollCritHeal } from '../src/renderer/lib/houseRules'
import { houseRulesFromBlocks } from '../src/renderer/lib/rulesImport'
import type { DocBlock } from '../src/shared/importBundle'
import { normalizeBundle } from '../src/shared/importBundle'
import { HOUSE_RULE_SHAPES } from '../src/shared/bundleGuide'
import {
  activeRules,
  defaultParams,
  describeParams,
  HOUSE_RULE_META,
  noRules,
  normalizeParams,
  type HouseRuleKind,
  type HouseRuleParamsMap,
  type HouseRuleRecord
} from '../src/shared/houseRules'
import { emptySheet, normalizeSheet, type PcAttack, type PcSheet } from '../src/shared/pcSheet'

let n = 0
const rule = <K extends HouseRuleKind>(kind: K, params?: Partial<HouseRuleParamsMap[K]>): HouseRuleRecord => ({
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
  updatedAt: n
})

/** Dice that land on the given faces in order. */
const faces = (sides: number, ...values: number[]) => {
  const q = [...values]
  return () => {
    const v = q.shift()
    return v === undefined ? 0 : (v - 1) / sides + 0.0001
  }
}

const UNCAPPED: HpRuleOptions = { tempStack: { cap: null, lockNonStacking: false }, shatter: true }
const hp = (hpCurrent: number, hpMax: number, hpTemp: number, tempLock = false) => ({ hpCurrent, hpMax, hpTemp, tempLock })

describe('critical shatter', () => {
  it('drains temp HP with the hit, then clears the rest', () => {
    const absorbed = resolveHpChange(hp(10, 20, 10), { kind: 'damage', amount: 6, crit: true }, UNCAPPED)
    expect(absorbed.next).toEqual({ hpCurrent: 10, hpTemp: 0 })
    expect(absorbed).toMatchObject({ absorbed: 6, shattered: 4, shatter: true })
  })

  it('carries the overflow into hit points', () => {
    const overflow = resolveHpChange(hp(10, 20, 4), { kind: 'damage', amount: 6, crit: true }, UNCAPPED)
    expect(overflow.next).toEqual({ hpCurrent: 8, hpTemp: 0 })
    expect(overflow).toMatchObject({ absorbed: 4, shattered: 0, shatter: true })
  })

  it('leaves a normal hit, a crit without the rule and a crit without temp HP alone', () => {
    const normal = resolveHpChange(hp(10, 20, 10), { kind: 'damage', amount: 6 }, UNCAPPED)
    expect(normal.next).toEqual({ hpCurrent: 10, hpTemp: 4 })
    expect(normal.shatter).toBe(false)
    expect(applyHpChange(hp(10, 20, 10), { kind: 'damage', amount: 6, crit: true })).toEqual({ hpCurrent: 10, hpTemp: 4 })
    expect(resolveHpChange(hp(10, 20, 0), { kind: 'damage', amount: 6, crit: true }, UNCAPPED)).toMatchObject({ next: { hpCurrent: 4, hpTemp: 0 }, shatter: false })
  })
})

describe('temporary hit points', () => {
  it('stack without a cap, or keep the larger amount for a grant that does not stack', () => {
    expect(applyHpChange(hp(10, 20, 12), { kind: 'temp', amount: 15 }, UNCAPPED)).toEqual({ hpCurrent: 10, hpTemp: 27, tempLock: false })
    expect(applyHpChange(hp(10, 20, 12), { kind: 'temp', amount: 15, noStack: true }, UNCAPPED)).toEqual({ hpCurrent: 10, hpTemp: 15, tempLock: true })
    // A smaller grant that doesn't stack changes nothing (and doesn't lock stacked temp HP).
    expect(applyHpChange(hp(10, 20, 12), { kind: 'temp', amount: 5, noStack: true }, UNCAPPED)).toEqual({ hpCurrent: 10, hpTemp: 12, tempLock: false })
    // The cap still applies to stacking; a single larger grant still applies.
    const capped: HpRuleOptions = { tempStack: { cap: 20, lockNonStacking: false } }
    expect(applyHpChange(hp(10, 20, 12), { kind: 'temp', amount: 15 }, capped).hpTemp).toBe(20)
    expect(applyHpChange(hp(10, 20, 2), { kind: 'temp', amount: 25 }, capped).hpTemp).toBe(25)
    // Without the rule: the standard rule, and no lock is kept.
    expect(applyHpChange(hp(10, 20, 12), { kind: 'temp', amount: 15 })).toEqual({ hpCurrent: 10, hpTemp: 15 })
  })

  it('lets temp HP that do not stack block later stacking, when the DM turns that on', () => {
    const lock: HpRuleOptions = { tempStack: { cap: null, lockNonStacking: true } }
    // Locked pool: a stackable grant only replaces it when larger (and then the pool is unlocked).
    expect(applyHpChange(hp(10, 20, 15, true), { kind: 'temp', amount: 5 }, lock)).toEqual({ hpCurrent: 10, hpTemp: 15, tempLock: true })
    expect(applyHpChange(hp(10, 20, 15, true), { kind: 'temp', amount: 18 }, lock)).toEqual({ hpCurrent: 10, hpTemp: 18, tempLock: false })
    // Off (the default): stackable temp HP add on top of a non-stacking pool.
    expect(applyHpChange(hp(10, 20, 15, true), { kind: 'temp', amount: 5 }, UNCAPPED)).toEqual({ hpCurrent: 10, hpTemp: 20, tempLock: false })
    // The lock counts only while there are temp HP.
    expect(applyHpChange(hp(10, 20, 0, true), { kind: 'temp', amount: 5 }, lock)).toEqual({ hpCurrent: 10, hpTemp: 5, tempLock: false })
  })

  it('keeps the lock on the character sheet', () => {
    const pc = { hpCurrent: 10, hpTemp: 12, conditions: [], sheet: emptySheet() }
    expect(pcHpPatch(pc, { hpCurrent: 10, hpTemp: 15, tempLock: true })).toEqual({ hpCurrent: 10, hpTemp: 15, sheet: { ...emptySheet(), tempHpLock: true } })
    // Damage doesn't touch it; the patch never carries `tempLock` itself.
    expect(pcHpPatch({ ...pc, sheet: { ...emptySheet(), tempHpLock: true } }, { hpCurrent: 10, hpTemp: 5 })).toEqual({ hpCurrent: 10, hpTemp: 5 })
    expect(normalizeSheet({ tempHpLock: true, critRange: 18 })).toMatchObject({ tempHpLock: true, critRange: 18 })
    expect(normalizeSheet({})).toMatchObject({ tempHpLock: false, critRange: 20 })
  })

  it('reads critical hits typed in an HP box', () => {
    expect(parseHpInput('-14c')).toEqual({ kind: 'damage', amount: 14, crit: true })
    expect(parseHpInput('14 crit')).toEqual({ kind: 'damage', amount: 14, crit: true })
    expect(parseHpInput('-14')).toEqual({ kind: 'damage', amount: 14 })
    expect(parseHpInput('+8c')).toBeNull()
    expect(parseHpInput('t5c')).toBeNull()
  })
})

describe('critical healing', () => {
  const heal = defaultParams('critHealing')
  it('doubles healing on a natural 20', () => {
    const c = rollCritHeal({ base: 12, rule: heal, threshold: 20, d20s: [20] })
    expect(c).toMatchObject({ natural: 20, crit: true, total: 24 })
    expect(applyHpChange(hp(5, 40, 0), { kind: 'heal', amount: c.total })).toEqual({ hpCurrent: 29, hpTemp: 0 })
    expect(critHealText(c)).toBe('d20 20: critical heal ×2')
  })

  it('uses an expanded range with advantage', () => {
    const c = rollCritHeal({ base: 10, rule: heal, threshold: 19, advantage: true, d20s: [4, 19] })
    expect(c).toMatchObject({ natural: 19, crit: true, total: 20, d20s: [4, 19] })
    expect(applyHpChange(hp(5, 40, 0), { kind: 'heal', amount: c.total }).hpCurrent).toBe(25)
  })

  it('never fails on a natural 1', () => {
    const c = rollCritHeal({ base: 12, rule: heal, threshold: 20, d20s: [1] })
    expect(c).toMatchObject({ crit: false, total: 12 })
    expect(applyHpChange(hp(5, 40, 0), { kind: 'heal', amount: c.total }).hpCurrent).toBe(17)
  })

  it('rolls the missing dice and multiplies by the rule', () => {
    const c = rollCritHeal({ base: 7, rule: { multiplier: 3 }, threshold: 18, advantage: true, d20s: [3], rng: faces(20, 18) })
    expect(c).toMatchObject({ d20s: [3, 18], natural: 18, crit: true, total: 21 })
    expect(rollCritHeal({ base: 7, rule: heal, threshold: 20, rng: faces(20, 9) })).toMatchObject({ d20s: [9], crit: false, total: 7 })
  })

  it("takes the healer's expanded critical range", () => {
    const rules = activeRules([rule('critHealing'), rule('enchantments')], '5.5e')
    const sheet = (over: Partial<PcSheet>): { sheet: PcSheet } => ({ sheet: { ...emptySheet(), ...over } })
    const blade = (over: Partial<PcAttack>): PcAttack => ({ id: 'a', name: 'Thorn blade', ability: 'dex', proficient: true, bonus: 0, toHit: 0, damage: '1d8', damageType: 'slashing', critRange: 20, critMult: 2, material: '', enchantments: [], ...over })
    expect(critHealThreshold(null, rules)).toBe(20)
    expect(critHealThreshold(sheet({}), rules)).toBe(20)
    expect(critHealThreshold(sheet({ critRange: 19 }), rules)).toBe(19)
    // Improved Critical on a weapon, then Keen on it (19–20 → 17–20).
    expect(critHealThreshold(sheet({ attacks: [blade({ critRange: 19 })] }), rules)).toBe(19)
    expect(critHealThreshold(sheet({ attacks: [blade({ critRange: 19, enchantments: ['keen'] })] }), rules)).toBe(17)
    const noRanges = activeRules([rule('critHealing', { threatRanges: false, threshold: 19 })], '5.5e')
    expect(critHealThreshold(sheet({ critRange: 15 }), noRanges)).toBe(19)
    expect(critHealThreshold(sheet({ critRange: 15 }), noRules())).toBe(20)
  })
})

describe('the rules in the catalogue', () => {
  it('have neutral defaults, settings and summaries', () => {
    expect(defaultParams('tempHp')).toEqual({ cap: 10, lockNonStacking: false })
    expect(normalizeParams('tempHp', { cap: null })).toEqual({ cap: null, lockNonStacking: false })
    expect(normalizeParams('tempHp', { cap: 'none', lockNonStacking: true })).toEqual({ cap: null, lockNonStacking: true })
    expect(normalizeParams('critHealing', { threshold: 1, multiplier: 9, advantage: 'no' })).toEqual({ ...defaultParams('critHealing'), threshold: 2, multiplier: 4 })
    expect(describeParams('tempHp', { cap: null })).toBe('Temp HP stack with no cap')
    expect(describeParams('critHealing', { threshold: 19, regeneration: false })).toBe('Healing ×2 on a d20 roll of 19–20; expanded threat ranges count; advantage can apply; not regeneration')
    expect(describeParams('critShatter', {})).toBeTruthy()
    expect(HOUSE_RULE_SHAPES).toContain('critHealing (Critical healing)')
  })

  it('are off without house rules and on in the active rules', () => {
    expect(noRules()).toMatchObject({ critShatter: false, critHealing: null, tempHp: null })
    expect(hpRuleOptions(noRules())).toEqual({ tempStack: null, shatter: false })
    const rules = activeRules([rule('tempHp', { cap: null }), rule('critShatter'), rule('critHealing')], '5e')
    expect(rules.critShatter).toBe(true)
    expect(rules.critHealing?.threshold).toBe(20)
    expect(hpRuleOptions(rules)).toEqual({ tempStack: { cap: null, lockNonStacking: false }, shatter: true })
    const off = activeRules([rule('critShatter', {})], '5e', ['r' + n])
    expect(off.critShatter).toBe(false)
  })

  it('import from bundles under other names', () => {
    const { bundle } = normalizeBundle({
      houseRules: [
        { kind: 'critical-shatter', title: 'Shatter', text: '' },
        { kind: 'Critical Healing', title: 'Mending', text: '', params: '{"threshold":18}' },
        { kind: 'tempHp', title: 'Stack', text: '', params: { cap: null } }
      ]
    })
    expect(bundle.houseRules.map((r) => [r.kind, r.params])).toEqual([
      ['critShatter', {}],
      ['critHealing', { ...defaultParams('critHealing'), threshold: 18 }],
      ['tempHp', { cap: null, lockNonStacking: false }]
    ])
  })
})

describe('rules documents', () => {
  const H = (text: string, level = 1): DocBlock => ({ text, level })
  const P = (text: string): DocBlock => ({ text, level: 0 })
  const read = (...items: string[]) => houseRulesFromBlocks([H('Valdorn Table Rules'), ...items.map((i) => P(`- ${i}`))]).rules.filter((r) => r.kind !== 'reference')

  it('read temp HP with no cap, critical shatter and critical healing', () => {
    const rules = read(
      'Boundless Shields: Temporary hit points have no maximum cap.',
      'Stacking: New temporary hit points add to the ones you have, unless the feature says it does not stack (then keep the higher).',
      'Thornwild Breaks: When a creature takes a critical hit, its temporary hit points absorb the damage first and then any that remain are cleared to 0.',
      'Lattice Mending: Every healing effect comes with a d20 roll. On a natural 20 the healing is doubled; a natural 1 still heals normally.',
      'Keen Mending: Features or items that expand your critical threat range (19–20, 18–20) apply to critical healing rolls.',
      'Gifted Mending: Advantage on attack or spell rolls also applies to the critical healing d20.'
    )
    expect(rules.map((r) => r.kind)).toEqual(['tempHp', 'critShatter', 'critHealing'])
    expect(rules[0]?.params).toEqual({ cap: null, lockNonStacking: false })
    expect(rules[2]?.params).toEqual(defaultParams('critHealing'))
  })

  it('read the settings of a critical healing rule', () => {
    const [heal] = read('Critical Healing: When you heal, roll a d20; on a 18-20 the healing is tripled. It cannot be rolled with advantage, and regeneration does not roll.')
    expect(heal?.kind).toBe('critHealing')
    expect(heal?.params).toMatchObject({ threshold: 18, multiplier: 3, advantage: false, regeneration: false, potions: true })
    const [lock] = read('Hollow Wards: Temporary hit points stack. Temporary hit points that do not stack also block later temporary hit points from stacking on top of them.')
    expect(lock?.params).toEqual({ cap: 10, lockNonStacking: true })
  })

  it('keep ordinary rules apart', () => {
    expect(read('Brutal Criticals: Critical hits deal the maximum of the damage dice plus a normal roll.').map((r) => r.kind)).toEqual(['critDamage'])
    expect(read('Temporary HP: Temporary hit points stack, but not beyond 15.')[0]?.params).toEqual({ cap: 15, lockNonStacking: false })
    expect(read('Monster Hit Points: Monsters always have maximum hit points.').map((r) => r.kind)).toEqual(['monsterHp'])
  })
})
