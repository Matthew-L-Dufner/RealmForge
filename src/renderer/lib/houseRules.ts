/**
 * The rules engine for house rules (pure, unit-tested): Armor Class and saves from armor and
 * materials, trait save DCs, attack rolls with enchantments, action pips, death saves and the
 * downed option, scaling features, faction renown, renamed terms and languages, passive
 * Perception in dim light and turn reminders.
 */
import type { CharacterRecord, CombatCondition, Combatant, GameRules, WikiPageRecord } from '@shared/domain'
import { CRIT_MODE_LABELS, type ActiveRules, type CritHealingParams, type CritMode, type Enchantment, type TempHpParams, type TermPair } from '@shared/houseRules'
import { emptyDeathSaves, type ArmorKind, type DeathSaves, type PcArmor, type PcAttack, type PcSheet, type ScalingFeature } from '@shared/pcSheet'
import type { AbilityKey, StatBlock } from '@shared/statblock'
import { roll, type Rng, type RollMode } from './diceEngine'
import { abilityMod, applyHpChange, crValue, type HpNext, type HpRuleOptions } from './dnd'

export type Pc = Pick<CharacterRecord, 'level' | 'abilities' | 'sheet' | 'classes' | 'senses' | 'passivePerception'>

/** 2 at levels 1–4, +1 every 4 levels. */
export function proficiencyBonus(level: number): number {
  return 2 + Math.floor((Math.max(1, Math.min(20, level)) - 1) / 4)
}

/* --------------------------------- HP ------------------------------------ */

/** The HP math options of the house rules in effect (temp HP stacking, critical shatter). */
export function hpRuleOptions(rules: Pick<ActiveRules, 'tempHp' | 'critShatter'>): HpRuleOptions {
  return { tempStack: rules.tempHp ? { cap: rules.tempHp.cap, lockNonStacking: rules.tempHp.lockNonStacking } : null, shatter: rules.critShatter }
}

/**
 * New temporary hit points: without stacking the larger amount wins; with the house rule they
 * add up to the cap (a single larger grant still applies, but nothing stacks past the cap; a
 * null cap stacks without limit).
 */
export function stackTempHp(current: number, amount: number, rule: Pick<TempHpParams, 'cap'> | null): number {
  return applyHpChange({ hpCurrent: 1, hpMax: 1, hpTemp: current }, { kind: 'temp', amount }, { tempStack: rule ? { cap: rule.cap, lockNonStacking: false } : null }).hpTemp
}

/* ---------------------------- critical healing --------------------------- */

/**
 * Lowest natural d20 roll that makes this healer's healing critical: the rule's threshold, or
 * the character's own expanded range (the sheet's crit range, or a weapon's threat range with
 * Keen) when the rule lets threat ranges count. A creature without a sheet uses the threshold.
 */
export function critHealThreshold(healer: { sheet: PcSheet } | null | undefined, rules: ActiveRules): number {
  const p = rules.critHealing
  const base = p?.threshold ?? 20
  if (!p || !healer || !p.threatRanges) return base
  let t = Math.min(base, healer.sheet.critRange)
  for (const a of healer.sheet.attacks) t = Math.min(t, threatRange(a.critRange, keenSteps(a, rules), rules.keenFloor))
  return Math.max(2, t)
}

export interface CritHealCheck {
  /** The d20s rolled (two with advantage). */
  d20s: number[]
  /** The roll that counts. */
  natural: number
  threshold: number
  crit: boolean
  multiplier: number
  base: number
  /** Healing done: the base, multiplied on a critical heal. */
  total: number
}

/**
 * The critical healing check: a d20 (the higher of two with advantage) at or above the threshold
 * multiplies the healing. It never makes healing fail: a natural 1 still heals the base amount.
 * `d20s` are rolls entered by hand (one, or two with advantage); missing ones are rolled.
 */
export function rollCritHeal(input: { base: number; rule: Pick<CritHealingParams, 'multiplier'>; threshold: number; advantage?: boolean; d20s?: number[]; rng?: Rng }): CritHealCheck {
  const count = input.advantage ? 2 : 1
  const given = (input.d20s ?? []).filter((n) => Number.isInteger(n) && n >= 1 && n <= 20).slice(0, count)
  const d20s = [...given]
  while (d20s.length < count) d20s.push(roll('1d20', { rng: input.rng }).total)
  const natural = Math.max(...d20s)
  const threshold = Math.max(2, Math.min(20, input.threshold))
  const base = Math.max(0, input.base)
  const crit = natural >= threshold
  const multiplier = input.rule.multiplier
  return { d20s, natural, threshold, crit, multiplier, base, total: crit ? base * multiplier : base }
}

/** "d20 19 (4, 19) ≥ 18: critical heal ×2" for toasts and the session log. */
export function critHealText(c: CritHealCheck): string {
  const dice = c.d20s.length > 1 ? ` (${c.d20s.join(', ')})` : ''
  return c.crit ? `d20 ${c.natural}${dice}: critical heal ×${c.multiplier}` : `d20 ${c.natural}${dice}: no critical (needs ${c.threshold}${c.threshold < 20 ? '–20' : ''})`
}

/* ------------------------------ trait save DC ---------------------------- */

export function traitSaveDc(pc: Pick<Pc, 'level' | 'abilities'>, ability: AbilityKey, rules: ActiveRules): number | null {
  const p = rules.traitSaveDc
  if (!p) return null
  return p.base + (p.addLevel ? pc.level : 0) + abilityMod(pc.abilities[ability]) + (p.addProficiency ? proficiencyBonus(pc.level) : 0)
}

/* --------------------------------- armor --------------------------------- */

const LIGHTER: Record<ArmorKind, ArmorKind> = { heavy: 'medium', medium: 'light', light: 'none', none: 'none', natural: 'natural' }

export interface ArmorPreset {
  name: string
  kind: ArmorKind
  base: number
  maxDex: number | null
}

/** SRD armor (5e base AC; 3.5e armor bonus and max DEX). */
export const ARMOR_5E: ArmorPreset[] = [
  { name: 'Padded', kind: 'light', base: 11, maxDex: null },
  { name: 'Leather', kind: 'light', base: 11, maxDex: null },
  { name: 'Studded leather', kind: 'light', base: 12, maxDex: null },
  { name: 'Hide', kind: 'medium', base: 12, maxDex: 2 },
  { name: 'Chain shirt', kind: 'medium', base: 13, maxDex: 2 },
  { name: 'Scale mail', kind: 'medium', base: 14, maxDex: 2 },
  { name: 'Breastplate', kind: 'medium', base: 14, maxDex: 2 },
  { name: 'Half plate', kind: 'medium', base: 15, maxDex: 2 },
  { name: 'Ring mail', kind: 'heavy', base: 14, maxDex: 0 },
  { name: 'Chain mail', kind: 'heavy', base: 16, maxDex: 0 },
  { name: 'Splint', kind: 'heavy', base: 17, maxDex: 0 },
  { name: 'Plate', kind: 'heavy', base: 18, maxDex: 0 }
]

export const ARMOR_35: ArmorPreset[] = [
  { name: 'Padded', kind: 'light', base: 1, maxDex: 8 },
  { name: 'Leather', kind: 'light', base: 2, maxDex: 6 },
  { name: 'Studded leather', kind: 'light', base: 3, maxDex: 5 },
  { name: 'Chain shirt', kind: 'light', base: 4, maxDex: 4 },
  { name: 'Hide', kind: 'medium', base: 3, maxDex: 4 },
  { name: 'Scale mail', kind: 'medium', base: 4, maxDex: 3 },
  { name: 'Chainmail', kind: 'medium', base: 5, maxDex: 2 },
  { name: 'Breastplate', kind: 'medium', base: 5, maxDex: 3 },
  { name: 'Splint mail', kind: 'heavy', base: 6, maxDex: 0 },
  { name: 'Banded mail', kind: 'heavy', base: 6, maxDex: 1 },
  { name: 'Half-plate', kind: 'heavy', base: 7, maxDex: 0 },
  { name: 'Full plate', kind: 'heavy', base: 8, maxDex: 1 }
]

export interface ArmorPart {
  label: string
  value: number
}

export interface ArmorResult {
  ac: number
  parts: ArmorPart[]
  /** Category after materials (light metal armor counts as lighter). */
  category: ArmorKind
  /** DEX cap that applied; null = none. */
  maxDex: number | null
  notes: string[]
}

/** Armor Class from a character's armor, shield, natural armor and materials. */
export function armorClass(pc: Pick<Pc, 'abilities' | 'sheet'>, edition: GameRules, rules: ActiveRules): ArmorResult {
  const a: PcArmor = pc.sheet.armor
  const dex = abilityMod(pc.abilities.dex)
  const notes: string[] = []
  const parts: ArmorPart[] = []
  let category: ArmorKind = a.kind
  let maxDex: number | null = a.maxDex
  const mat = rules.materials
  const worn = a.kind === 'light' || a.kind === 'medium' || a.kind === 'heavy'

  if (worn && a.material === 'lightMetal') {
    const steps = mat?.lightMetalSteps ?? 1
    const plus = mat?.lightMetalMaxDex ?? 2
    for (let i = 0; i < steps; i++) category = LIGHTER[category]
    const own = maxDex ?? (edition !== '3.5e' && a.kind === 'medium' ? 2 : edition !== '3.5e' && a.kind === 'heavy' ? 0 : null)
    maxDex = own === null ? null : own + plus
    notes.push(`${mat?.lightMetal ?? 'Light metal'}: counts as ${category === 'none' ? 'unarmored' : `${category} armor`}, max DEX +${plus}`)
  } else if (edition !== '3.5e' && maxDex === null && a.kind === 'medium') maxDex = 2
  else if (edition !== '3.5e' && maxDex === null && a.kind === 'heavy') maxDex = 0

  const capped = (cap: number | null) => (cap === null ? dex : Math.min(dex, cap))

  if (edition === '3.5e') {
    parts.push({ label: 'Base', value: 10 })
    if (worn) parts.push({ label: a.name || 'Armor', value: a.base })
    const naturalUncapped = a.natural > 0 && rules.naturalArmor !== null
    const cap = naturalUncapped ? rules.naturalArmor!.maxDex : worn ? maxDex : null
    if (naturalUncapped) notes.push(rules.naturalArmor!.maxDex === null ? 'Natural armor: full DEX bonus' : `Natural armor: DEX up to +${rules.naturalArmor!.maxDex}`)
    parts.push({ label: 'DEX', value: capped(cap) })
    if (a.natural) parts.push({ label: 'Natural armor', value: a.natural })
    maxDex = cap
  } else if (a.kind === 'natural') {
    const cap = rules.naturalArmor ? rules.naturalArmor.maxDex : 2
    if (!rules.naturalArmor) notes.push('Natural armor adds DEX up to +2 (turn on the natural armor house rule to lift the cap)')
    parts.push({ label: a.name || 'Natural armor', value: a.base })
    parts.push({ label: 'DEX', value: capped(cap) })
    maxDex = cap
  } else if (worn) {
    parts.push({ label: a.name || 'Armor', value: a.base })
    const dexPart = category === 'heavy' && maxDex === 0 ? 0 : capped(maxDex)
    if (dexPart !== 0 || category !== 'heavy') parts.push({ label: 'DEX', value: dexPart })
  } else {
    parts.push({ label: 'Base', value: 10 })
    parts.push({ label: 'DEX', value: dex })
    maxDex = null
  }
  if (a.shield) parts.push({ label: 'Shield', value: a.shield })
  if (a.bonus) parts.push({ label: 'Bonus', value: a.bonus })
  return { ac: parts.reduce((s, p) => s + p.value, 0), parts, category, maxDex, notes }
}

/* --------------------------------- saves --------------------------------- */

export interface SaveLine {
  key: string
  label: string
  value: number
  proficient: boolean
}

const SAVE_LABEL: Record<AbilityKey, string> = { str: 'STR', dex: 'DEX', con: 'CON', int: 'INT', wis: 'WIS', cha: 'CHA' }

/** Masterwork armor's bonus to saves (house rule), 0 otherwise. */
export function armorSaveBonus(sheet: PcSheet, rules: ActiveRules): number {
  const a = sheet.armor
  const worn = a.kind === 'light' || a.kind === 'medium' || a.kind === 'heavy'
  return worn && a.material === 'masterwork' && rules.materials ? rules.materials.masterworkSaves : 0
}

/** Saving throw bonuses: 5e abilities (with proficiency), 3.5e Fort/Ref/Will (base + ability). */
export function savingThrows(pc: Pick<Pc, 'level' | 'abilities' | 'sheet'>, edition: GameRules, rules: ActiveRules): SaveLine[] {
  const extra = armorSaveBonus(pc.sheet, rules)
  const mod = (k: AbilityKey) => abilityMod(pc.abilities[k])
  if (edition === '3.5e') {
    const b = pc.sheet.baseSaves
    return [
      { key: 'fort', label: 'Fort', value: b.fort + mod('con') + extra, proficient: false },
      { key: 'ref', label: 'Ref', value: b.ref + mod('dex') + extra, proficient: false },
      { key: 'will', label: 'Will', value: b.will + mod('wis') + extra, proficient: false }
    ]
  }
  const pb = proficiencyBonus(pc.level)
  return (Object.keys(SAVE_LABEL) as AbilityKey[]).map((k) => {
    const proficient = pc.sheet.saveProf.includes(k)
    return { key: k, label: SAVE_LABEL[k], value: mod(k) + (proficient ? pb : 0) + extra, proficient }
  })
}

/* -------------------------------- attacks -------------------------------- */

/**
 * Lowest natural roll that threatens a critical hit after Keen. Each step doubles the range
 * (20 → 19–20 → 17–20 → 13–20), never past the floor.
 */
export function threatRange(critRange: number, keenSteps: number, floor = 13): number {
  let size = 21 - Math.max(2, Math.min(20, critRange))
  for (let i = 0; i < keenSteps; i++) size *= 2
  return Math.max(Math.min(floor, critRange), 21 - size)
}

/** The attack's enchantments that exist in the house rules, and whether each fits the weapon. */
export function attackEnchantments(attack: PcAttack, rules: ActiveRules): { enchantment: Enchantment; fits: boolean }[] {
  return attack.enchantments
    .map((id) => rules.enchantments.find((e) => e.id === id))
    .filter((e): e is Enchantment => !!e)
    .map((e) => ({ enchantment: e, fits: e.damageTypes.length === 0 || e.damageTypes.includes(attack.damageType.toLowerCase()) }))
}

/** Highest Keen on the weapon (Keen I and II don't add up). */
export function keenSteps(attack: PcAttack, rules: ActiveRules): number {
  return Math.max(0, ...attackEnchantments(attack, rules).filter((x) => x.fits && x.enchantment.effect === 'keen').map((x) => x.enchantment.keenSteps))
}

export function masterworkAttack(attack: PcAttack, edition: GameRules, rules: ActiveRules): number {
  if (attack.material !== 'masterwork') return 0
  return rules.materials ? rules.materials.masterworkAttack : edition === '3.5e' ? 1 : 0
}

export interface AttackBonus {
  total: number
  parts: ArmorPart[]
}

export function attackBonus(pc: Pick<Pc, 'level' | 'abilities'>, attack: PcAttack, edition: GameRules, rules: ActiveRules): AttackBonus {
  const parts: ArmorPart[] = [{ label: attack.ability.toUpperCase(), value: abilityMod(pc.abilities[attack.ability]) }]
  if (edition !== '3.5e' && attack.proficient) parts.push({ label: 'Proficiency', value: proficiencyBonus(pc.level) })
  if (attack.toHit) parts.push({ label: edition === '3.5e' ? 'BAB / other' : 'Other', value: attack.toHit })
  if (attack.bonus) parts.push({ label: 'Magic', value: attack.bonus })
  const mw = masterworkAttack(attack, edition, rules)
  if (mw) parts.push({ label: 'Masterwork', value: mw })
  return { total: parts.reduce((s, p) => s + p.value, 0), parts }
}

/** Damage modifier: the ability modifier plus the magic bonus. */
export function damageBonus(pc: Pick<Pc, 'abilities'>, attack: PcAttack): number {
  return abilityMod(pc.abilities[attack.ability]) + attack.bonus
}

export interface DiceParts {
  count: number
  sides: number
  flat: number
}

export function parseDamage(expr: string): DiceParts {
  const m = /^(\d{0,3})d(\d{1,4})([+-]\d{1,4})?$/i.exec(expr.replace(/\s+/g, ''))
  if (m) return { count: m[1] ? Number(m[1]) : 1, sides: Number(m[2]), flat: m[3] ? Number(m[3]) : 0 }
  const n = Number(expr)
  return { count: 0, sides: 0, flat: Number.isFinite(n) ? n : 0 }
}

const diceExpr = (count: number, sides: number, flat = 0) =>
  [count > 0 ? `${count}d${sides}` : '', flat ? (flat > 0 && count > 0 ? `+${flat}` : String(flat)) : count > 0 ? '' : '0'].join('')

export interface DamagePart {
  label: string
  expr: string
  total: number
  type: string
}

export interface AttackTarget {
  name: string
  ac: number
  /** Creature type ("construct", "humanoid (goblinoid)"); '' when unknown. */
  type: string
}

export interface AttackOutcome {
  natural: number
  /** 3.5e confirmation roll (natural), when the attack threatened. */
  confirm: number | null
  toHit: number
  total: number
  threat: boolean
  crit: boolean
  hit: boolean
  /** Missed, but within a concussive enchantment's window. */
  nearMiss: boolean
  damage: DamagePart[]
  totalDamage: number
  /** Conditions to put on the target (bleeding). */
  conditions: CombatCondition[]
  notes: string[]
}

const d20 = (rng: Rng | undefined, mode: RollMode = 'normal') => {
  const one = () => roll('1d20', { rng }).total
  const a = one()
  if (mode === 'normal') return a
  const b = one()
  return mode === 'advantage' ? Math.max(a, b) : Math.min(a, b)
}

const rollExpr = (expr: string, rng?: Rng) => (expr === '0' ? 0 : Math.max(0, roll(expr, { rng }).total))

/**
 * Damage dice of a critical hit (5e) by the critical hit rule: the dice rolled twice (the
 * standard), the maximum of the dice plus a roll, or the whole total doubled.
 */
export function critDamageRoll(parts: DiceParts, mode: CritMode, rng?: Rng): { expr: string; total: number } {
  const plain = diceExpr(parts.count, parts.sides, parts.flat)
  if (parts.count <= 0) return { expr: plain, total: rollExpr(plain, rng) }
  switch (mode) {
    case 'maxPlusRoll': {
      const max = parts.count * parts.sides
      return { expr: `${plain}+${max}`, total: rollExpr(plain, rng) + max }
    }
    case 'doubleTotal':
      return { expr: `2×(${plain})`, total: 2 * rollExpr(plain, rng) }
    default: {
      const expr = diceExpr(parts.count * 2, parts.sides, parts.flat)
      return { expr, total: rollExpr(expr, rng) }
    }
  }
}

/** Advantage and disadvantage cancel out. */
export function combineModes(a: RollMode, b: RollMode): RollMode {
  if (a === 'normal') return b
  if (b === 'normal' || a === b) return a
  return 'normal'
}

/**
 * Rolls an attack with the house rules: Keen threat ranges, masterwork, adamantine against
 * constructs, sharpness and bleeding on critical hits, concussive damage on hits and near
 * misses. 5e: a threat is a critical hit (dice doubled); 3.5e: a threat is confirmed with a
 * second roll and damage is multiplied (extra dice are not).
 */
export function resolveAttack(input: {
  pc: Pick<Pc, 'level' | 'abilities'>
  attack: PcAttack
  edition: GameRules
  rules: ActiveRules
  target: AttackTarget
  mode?: RollMode
  /** An ally flanks the target (the flanking rule gives advantage or a bonus). */
  flanking?: boolean
  rng?: Rng
}): AttackOutcome {
  const { pc, attack, edition, rules, target, rng } = input
  const notes: string[] = []
  let toHit = attackBonus(pc, attack, edition, rules).total
  let mode: RollMode = input.mode ?? 'normal'
  if (input.flanking && rules.flanking) {
    if (rules.flanking.mode === 'advantage') {
      mode = combineModes(mode, 'advantage')
      notes.push('Flanking: advantage')
    } else if (rules.flanking.bonus) {
      toHit += rules.flanking.bonus
      notes.push(`Flanking: +${rules.flanking.bonus} to hit`)
    }
  }
  const range = threatRange(attack.critRange, keenSteps(attack, rules), rules.keenFloor)
  if (range < attack.critRange) notes.push(`Keen: threat range ${range}–20`)
  const natural = d20(rng, mode)
  const total = natural + toHit
  const hit = natural !== 1 && (natural === 20 || total >= target.ac || (edition !== '3.5e' && natural >= range))
  let threat = hit && natural >= range
  let crit = false
  let confirm: number | null = null
  if (threat) {
    if (edition === '3.5e') {
      confirm = d20(rng)
      crit = confirm !== 1 && (confirm === 20 || confirm + toHit >= target.ac)
      notes.push(crit ? `Critical confirmed (${confirm} + ${toHit})` : `Threat not confirmed (${confirm} + ${toHit})`)
    } else crit = true
  }
  if (hit && !crit && attack.material === 'adamantine' && rules.materials?.adamantineConstructs && /\bconstruct/i.test(target.type)) {
    crit = true
    threat = true
    notes.push('Adamantine: constructs count as objects, so the hit is a critical hit')
  }

  const enchant = attackEnchantments(attack, rules)
  for (const x of enchant) if (!x.fits) notes.push(`${x.enchantment.name} needs a ${x.enchantment.damageTypes.join(' or ')} weapon`)
  const fitting = enchant.filter((x) => x.fits).map((x) => x.enchantment)
  const concussive = fitting.filter((e) => e.effect === 'concussive')
  const within = Math.max(0, ...concussive.map((e) => e.within))
  const nearMiss = !hit && natural !== 1 && concussive.length > 0 && total >= target.ac - within

  const damage: DamagePart[] = []
  const type = attack.damageType || 'damage'
  if (hit) {
    const base = parseDamage(attack.damage)
    const mod = damageBonus(pc, attack) + base.flat
    if (crit && edition === '3.5e') {
      const mult = Math.max(2, attack.critMult)
      const expr = diceExpr(base.count * mult, base.sides, mod * mult)
      damage.push({ label: attack.name, expr, total: rollExpr(expr, rng), type })
    } else if (crit) {
      const mode = rules.critDamage?.mode ?? 'doubleDice'
      if (mode !== 'doubleDice') notes.push(`Critical hit: ${CRIT_MODE_LABELS[mode].toLowerCase()}`)
      damage.push({ label: attack.name, ...critDamageRoll({ count: base.count, sides: base.sides, flat: mod }, mode, rng), type })
    } else {
      const expr = diceExpr(base.count, base.sides, mod)
      damage.push({ label: attack.name, expr, total: rollExpr(expr, rng), type })
    }
  }
  const conditions: CombatCondition[] = []
  for (const e of fitting) {
    if (e.effect === 'sharpness' && crit && e.bonus) damage.push({ label: e.name, expr: String(e.bonus), total: e.bonus, type })
    if (e.effect === 'concussive' && (hit || nearMiss) && e.dice) {
      const p = parseDamage(e.dice)
      const label = nearMiss ? `${e.name} (near miss)` : e.name
      if (crit && edition !== '3.5e') damage.push({ label, ...critDamageRoll(p, rules.critDamage?.mode ?? 'doubleDice', rng), type: 'bludgeoning' })
      else {
        const expr = diceExpr(p.count, p.sides, p.flat)
        damage.push({ label, expr, total: rollExpr(expr, rng), type: 'bludgeoning' })
      }
    }
    if (e.effect === 'bleed' && crit && e.dice) {
      conditions.push({ name: 'Bleeding', rounds: e.rounds || null, damage: e.dice, damageType: 'bleed' })
      notes.push(`${e.name}: bleeds ${e.dice} at the start of each of its turns for ${e.rounds} rounds`)
    }
  }
  return { natural, confirm, toHit, total, threat, crit, hit, nearMiss, damage, totalDamage: damage.reduce((s, d) => s + d.total, 0), conditions, notes }
}

/** A new bleed replaces a weaker or shorter one instead of stacking. */
export function addBleed(conditions: CombatCondition[], bleed: CombatCondition): CombatCondition[] {
  const avg = (d?: string) => {
    const p = parseDamage(d ?? '0')
    return p.count * ((p.sides + 1) / 2) + p.flat
  }
  const old = conditions.find((c) => c.name === bleed.name)
  if (!old) return [...conditions, bleed]
  const better = avg(bleed.damage) > avg(old.damage) || (avg(bleed.damage) === avg(old.damage) && (bleed.rounds ?? Infinity) >= (old.rounds ?? Infinity))
  return better ? conditions.map((c) => (c === old ? bleed : c)) : conditions
}

/** Damage a combatant takes from its conditions at the start of its turn (bleeding). */
export function turnStartDamage(conditions: CombatCondition[], rng?: Rng): { condition: string; amount: number }[] {
  return conditions.filter((c) => c.damage).map((c) => ({ condition: c.name, amount: rollExpr(c.damage!, rng) }))
}

/* -------------------------------- actions -------------------------------- */

export interface ActionPip {
  key: string
  label: string
}

/** Actions a combatant has each turn: the DM's override, else the "Two actions" rule. */
export function actionCount(c: Pick<Combatant, 'kind' | 'cr' | 'actions'>, pcLevel: number | undefined, rules: ActiveRules): number {
  if (typeof c.actions === 'number' && c.actions >= 1) return Math.min(5, Math.round(c.actions))
  const r = rules.twoActions
  if (!r) return 1
  if (c.kind === 'pc') return (pcLevel ?? 0) >= r.level ? r.actions : 1
  const cr = crValue(c.cr ?? '')
  return Number.isFinite(cr) && cr >= r.creatureCr ? r.actions : 1
}

/** The pips shown on a combatant's row: actions plus bonus/reaction (5e) or swift/immediate (3.5e). */
export function actionPips(edition: GameRules, actions: number): ActionPip[] {
  const n = Math.max(1, actions)
  if (edition === '3.5e') {
    const main = n === 1 ? [{ key: 'std', label: 'Standard' }, { key: 'move', label: 'Move' }] : Array.from({ length: n }, (_, i) => ({ key: `a${i + 1}`, label: 'Action' }))
    return [...main, { key: 'swift', label: 'Swift' }, { key: 'immediate', label: 'Immediate' }]
  }
  return [...Array.from({ length: n }, (_, i) => ({ key: `a${i + 1}`, label: 'Action' })), { key: 'bonus', label: 'Bonus action' }, { key: 'reaction', label: 'Reaction' }]
}

/* ------------------------------ death saves ------------------------------ */

export interface DeathSaveRoll {
  saves: DeathSaves
  /** Hit points regained (a natural 20). */
  regain: number
  outcome: 'success' | 'failure' | 'nat20' | 'nat1'
  result: 'stable' | 'dead' | 'conscious' | null
}

/** A death save: success on `dc` or higher (10, or the death saves rule's DC). */
export function rollDeathSave(ds: DeathSaves, natural: number, dc = 10): DeathSaveRoll {
  if (natural >= 20) return { saves: emptyDeathSaves(), regain: 1, outcome: 'nat20', result: 'conscious' }
  if (natural <= 1) {
    const fail = Math.min(3, ds.fail + 2)
    return { saves: { ...ds, fail }, regain: 0, outcome: 'nat1', result: fail >= 3 ? 'dead' : null }
  }
  if (natural >= dc) {
    const success = Math.min(3, ds.success + 1)
    return { saves: { ...ds, success, stable: success >= 3 }, regain: 0, outcome: 'success', result: success >= 3 ? 'stable' : null }
  }
  const fail = Math.min(3, ds.fail + 1)
  return { saves: { ...ds, fail }, regain: 0, outcome: 'failure', result: fail >= 3 ? 'dead' : null }
}

/** What the downed house rule lets a character at 0 HP do right now (null = nothing). */
export function downedOptions(ds: DeathSaves, rules: ActiveRules): { stabilize: boolean; inspire: boolean } | null {
  const r = rules.downed
  if (!r || ds.stable || ds.fail >= 3 || ds.fail > r.maxFailed || (r.oncePerDowned && ds.optionUsed)) return null
  if (!r.stabilize && !r.inspire) return null
  return { stabilize: r.stabilize, inspire: r.inspire }
}

/**
 * Death saves after an HP change: healed above 0 or newly downed starts over; damage while at
 * 0 HP is a failed save (two on a critical hit) and ends stability.
 */
export function deathSavesAfterHp(ds: DeathSaves, prevHp: number, nextHp: number, damage: number, crit = false): DeathSaves {
  if (nextHp > 0) return emptyDeathSaves()
  if (prevHp > 0) return emptyDeathSaves()
  if (damage > 0) return { ...ds, stable: false, fail: Math.min(3, ds.fail + (crit ? 2 : 1)) }
  return ds
}

const sameSaves = (a: DeathSaves, b: DeathSaves) => a.success === b.success && a.fail === b.fail && a.stable === b.stable && a.optionUsed === b.optionUsed

/**
 * The character patch for an HP change: death saves follow, a PC dropping to 0 becomes
 * Unconscious and one healed from 0 wakes up.
 */
export function pcHpPatch(
  pc: Pick<CharacterRecord, 'hpCurrent' | 'hpTemp' | 'conditions' | 'sheet'>,
  next: HpNext,
  crit = false
): Partial<Pick<CharacterRecord, 'hpCurrent' | 'hpTemp' | 'conditions' | 'sheet'>> {
  const { tempLock, ...hp } = next
  const damage = pc.hpCurrent + pc.hpTemp - (hp.hpCurrent + hp.hpTemp)
  const patch: Partial<Pick<CharacterRecord, 'hpCurrent' | 'hpTemp' | 'conditions' | 'sheet'>> = { ...hp }
  const ds = deathSavesAfterHp(pc.sheet.deathSaves, pc.hpCurrent, next.hpCurrent, damage, crit)
  if (!sameSaves(ds, pc.sheet.deathSaves)) patch.sheet = { ...pc.sheet, deathSaves: ds }
  // Temp HP from a grant that doesn't stack (the temp HP stacking rule) is kept on the sheet.
  if (tempLock !== undefined && tempLock !== pc.sheet.tempHpLock) patch.sheet = { ...(patch.sheet ?? pc.sheet), tempHpLock: tempLock }
  if (next.hpCurrent === 0 && !pc.conditions.includes('Unconscious')) patch.conditions = [...pc.conditions, 'Unconscious']
  if (pc.hpCurrent === 0 && next.hpCurrent > 0 && pc.conditions.includes('Unconscious')) patch.conditions = pc.conditions.filter((c) => c !== 'Unconscious')
  return patch
}

/* -------------------------------- scaling -------------------------------- */

/** Levels at which a schedule improves (3.5e may use every 3 levels for everything). */
export function scheduleLevels(schedule: ScalingFeature['schedule'], rules: ActiveRules): number[] {
  const p = rules.scaling
  const every3 = [3, 6, 9, 12, 15, 18]
  if (schedule === 'magic') return p?.magicLevels ?? every3
  if (rules.edition === '3.5e' && p?.legacy35 === 'every3') return every3
  return p?.combatLevels ?? [4, 8, 12, 16, 20]
}

/** Steps reached at a level. */
export function scalingSteps(level: number, levels: number[]): number {
  return levels.filter((l) => l <= level).length
}

/** base + steps × step, adding dice of the same size ("1d6" + 2 × "1d6" = "3d6"). */
export function addScaling(base: string, step: string, steps: number): string {
  const a = parseDamage(base)
  const b = parseDamage(step)
  if (steps <= 0) return base
  if (a.count === 0 && b.count === 0) return String(a.flat + b.flat * steps)
  if (a.count > 0 && b.count > 0 && a.sides === b.sides && b.flat === 0) return diceExpr(a.count + b.count * steps, a.sides, a.flat)
  const stepPart = b.count > 0 ? diceExpr(b.count * steps, b.sides, b.flat * steps) : String(b.flat * steps)
  return `${base} + ${stepPart}`
}

export interface FeatureValue {
  value: string
  steps: number
  /** Next level it improves at; null = no more steps. */
  next: number | null
}

export function featureValue(feature: ScalingFeature, level: number, rules: ActiveRules): FeatureValue {
  const levels = scheduleLevels(feature.schedule, rules)
  const steps = scalingSteps(level, levels)
  return { value: addScaling(feature.base, feature.step, steps), steps, next: levels.find((l) => l > level) ?? null }
}

/** Features that improve when a character goes from one level to another. */
export function improvedFeatures(sheet: PcSheet, from: number, to: number, rules: ActiveRules): { name: string; before: string; after: string }[] {
  if (to <= from) return []
  return sheet.features
    .map((f) => ({ name: f.name, before: featureValue(f, from, rules).value, after: featureValue(f, to, rules).value }))
    .filter((x) => x.before !== x.after)
}

/* --------------------------------- renown -------------------------------- */

export interface FactionInfo {
  id: string | null
  name: string
  subclasses: string[]
}

/** A faction page's subclasses (the "Subclasses" field, comma separated). */
export function factionSubclasses(page: Pick<WikiPageRecord, 'data'>): string[] {
  const raw = page.data.fields.subclasses ?? ''
  return raw
    .split(/[,;\n]/)
    .map((s) => s.trim())
    .filter(Boolean)
}

export function factionsOf(pages: readonly WikiPageRecord[]): FactionInfo[] {
  return pages.filter((p) => p.type === 'faction').map((p) => ({ id: p.id, name: p.title, subclasses: factionSubclasses(p) }))
}

const fold = (s: string) =>
  s
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()

/** Whole-word, case- and accent-insensitive "does the text mention this name". */
export function mentionsName(text: string, name: string): boolean {
  const n = fold(name.trim())
  if (!n) return false
  const t = fold(text)
  const re = new RegExp(`(^|[^\\p{L}\\p{N}])${n.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}($|[^\\p{L}\\p{N}])`, 'u')
  return re.test(t)
}

export function renownScore(sheet: PcSheet, faction: Pick<FactionInfo, 'id' | 'name'>): number {
  const entry = sheet.renown.find((r) => (faction.id && r.factionId === faction.id) || (!r.factionId && fold(r.name) === fold(faction.name)))
  return entry?.score ?? 0
}

export interface RenownIssue {
  factionId: string | null
  faction: string
  subclass: string
  score: number
  threshold: number
}

/** Faction subclasses the character has levels in without enough renown. */
export function renownIssues(pc: Pick<Pc, 'classes' | 'sheet'>, factions: readonly FactionInfo[], rules: ActiveRules): RenownIssue[] {
  const r = rules.renown
  if (!r) return []
  const out: RenownIssue[] = []
  for (const f of factions) {
    for (const sub of f.subclasses) {
      if (!mentionsName(pc.classes, sub)) continue
      const score = renownScore(pc.sheet, f)
      if (score < r.threshold) out.push({ factionId: f.id, faction: f.name, subclass: sub, score, threshold: r.threshold })
    }
  }
  return out
}

/* ---------------------------------- terms -------------------------------- */

const termCache = new WeakMap<readonly TermPair[], { re: RegExp; byKey: Map<string, TermPair[]> } | null>()

function termMatcher(pairs: readonly TermPair[]) {
  if (termCache.has(pairs)) return termCache.get(pairs)!
  const usable = pairs.filter((p) => p.from && p.to)
  if (usable.length === 0) {
    termCache.set(pairs, null)
    return null
  }
  const byKey = new Map<string, TermPair[]>()
  for (const p of usable) {
    const k = p.from.toLowerCase()
    byKey.set(k, [...(byKey.get(k) ?? []), p])
  }
  const alts = [...byKey.keys()].sort((a, b) => b.length - a.length).map((k) => k.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'))
  const m = { re: new RegExp(`(?<![\\p{L}\\p{N}])(?:${alts.join('|')})(?![\\p{L}\\p{N}])`, 'giu'), byKey }
  termCache.set(pairs, m)
  return m
}

function caseLike(match: string, to: string): string {
  if (match.length > 1 && match === match.toUpperCase() && match !== match.toLowerCase()) return to.toUpperCase()
  if (match === match.toLowerCase() && match !== match.toUpperCase()) return to.toLowerCase()
  return to
}

/** Replaces legacy terms with the setting's names (whole words; case kept for lowercase/caps text). */
export function renameTerms(text: string, pairs: readonly TermPair[]): string {
  if (!text || pairs.length === 0) return text
  const m = termMatcher(pairs)
  if (!m) return text
  return text.replace(m.re, (match) => {
    const options = m.byKey.get(match.toLowerCase()) ?? []
    const exact = options.find((p) => p.matchCase && p.from === match)
    if (exact) return exact.to
    const loose = options.find((p) => !p.matchCase)
    return loose ? caseLike(match, loose.to) : match
  })
}

/** Keys that hold ids or codes, never shown text: left alone by `renameDeep`. */
const KEEP_KEYS = new Set(['id', 'slug', 'ref', 'refId', 'edition', 'kind', 'source', 'url'])

/** Renames terms in every shown string of a value (stat blocks, compendium entries); ids stay. */
export function renameDeep<T>(value: T, pairs: readonly TermPair[]): T {
  if (pairs.length === 0) return value
  const walk = (v: unknown): unknown => {
    if (typeof v === 'string') return renameTerms(v, pairs)
    if (Array.isArray(v)) return v.map(walk)
    if (v && typeof v === 'object') {
      const out: Record<string, unknown> = {}
      for (const [k, x] of Object.entries(v)) out[k] = KEEP_KEYS.has(k) ? x : walk(x)
      return out
    }
    return v
  }
  return walk(value) as T
}

export function renameStatBlock(stats: StatBlock, rules: ActiveRules): StatBlock {
  return renameDeep(stats, rules.terms)
}

/** Language names to suggest on characters (the setting's, else none). */
export function languageNames(rules: ActiveRules): string[] {
  return rules.languages.map((l) => l.name)
}

/** The setting's name for a legacy language, or null when it isn't one. */
export function renamedLanguage(name: string, rules: ActiveRules): string | null {
  const n = fold(name.trim())
  for (const l of rules.languages) if (l.replaces.some((r) => fold(r) === n)) return l.name
  return null
}

/* ------------------------------- dim light ------------------------------- */

export type LightLevel = 'bright' | 'dim' | 'dark'

/** A sense's range in feet from a senses line ("Darkvision 60 ft."); null = not listed. */
export function senseRange(senses: string, name: string): number | null {
  if (!name.trim() || !mentionsName(senses, name)) return null
  const re = new RegExp(`${name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\s*(\\d+)`, 'i')
  const m = re.exec(senses)
  return m ? Number(m[1]) : Infinity
}

export interface PerceptionInLight {
  value: number | null
  note: string
}

/** Passive Perception for sight in the given light. */
export function passivePerceptionIn(pc: Pick<Pc, 'senses' | 'passivePerception'>, light: LightLevel, rules: ActiveRules): PerceptionInLight {
  const pp = pc.passivePerception
  if (light === 'bright') return { value: pp, note: '' }
  const penalty = rules.dimLight?.penalty ?? 5
  const dark = senseRange(pc.senses, 'Darkvision')
  if (light === 'dark') return dark !== null ? { value: pp - penalty, note: `darkvision${Number.isFinite(dark) ? ` ${dark} ft` : ''} (darkness as dim light)` } : { value: null, note: 'can’t see' }
  if (dark !== null) return { value: pp, note: `darkvision${Number.isFinite(dark) ? ` ${dark} ft` : ''}` }
  const trait = rules.dimLight
  if (trait) {
    const range = senseRange(pc.senses, trait.name) ?? (trait.replaces ? senseRange(pc.senses, trait.replaces) : null)
    if (range !== null) return { value: pp, note: `${trait.name}${Number.isFinite(range) ? ` ${range} ft` : ''}` }
  }
  return { value: pp - penalty, note: `dim light −${penalty}` }
}

/* ------------------------------- reminders ------------------------------- */

/** Does the combatant have a feat (3.5e feats line, traits, notes)? */
export function hasFeat(c: Pick<Combatant, 'stats' | 'notes'>, feat: string): boolean {
  if (!feat.trim()) return false
  const s = c.stats
  const text = [s?.d35?.feats ?? '', ...(s?.traits ?? []).map((t) => t.name), c.notes].join(' · ')
  return mentionsName(text, feat)
}

/** Reminders for every turn from the combat house rules the tracker can't see on the map. */
export function turnReminders(rules: ActiveRules, combatants: readonly Combatant[]): string[] {
  const out: string[] = []
  if (rules.opportunityAttacks) out.push(`Ending a move of more than ${rules.opportunityAttacks.minMove} ft in an enemy’s reach provokes an opportunity attack.`)
  if (rules.charging) {
    const feat = rules.charging.feat
    const who = combatants.filter((c) => !c.defeated && hasFeat(c, feat)).map((c) => c.name)
    out.push(who.length ? `A charge provokes only from ${feat}: ${who.join(', ')}.` : `A charge provokes no opportunity attacks here (nobody has ${feat || 'the feat'}).`)
  }
  if (rules.freeSpeech) out.push('Speaking is a free action, on anyone’s turn.')
  if (rules.flanking)
    out.push(
      rules.flanking.mode === 'advantage'
        ? 'Flanking: melee attacks have advantage against an enemy with an ally directly across from the attacker.'
        : `Flanking: melee attacks get +${rules.flanking.bonus} against an enemy with an ally directly across from the attacker.`
    )
  if (rules.initiative?.reroll) out.push('Initiative is rolled again at the start of every round.')
  if (rules.delay) out.push('Delay to act later this round; the order stays the same next round.')
  return out
}

/* ------------------------------- rule text ------------------------------- */

export type RuleTextBlock =
  | { kind: 'para'; lines: string[] }
  | { kind: 'list'; items: string[] }
  | { kind: 'table'; header: string[] | null; rows: string[][] }

const LIST_LINE = /^\s*(?:[-*•–]|\d+[.)])\s+/
const TABLE_LINE = /^\s*\|.*\|\s*$/
const TABLE_RULE = /^\s*\|?\s*:?-{2,}:?\s*(\|\s*:?-{2,}:?\s*)*\|?\s*$/

function cells(line: string): string[] {
  return line
    .trim()
    .replace(/^\|/, '')
    .replace(/\|$/, '')
    .split('|')
    .map((c) => c.trim())
}

/** Splits a rule's plain text into paragraphs, lists and `|` tables (a `---` row marks a header). */
export function ruleTextBlocks(text: string): RuleTextBlock[] {
  const out: RuleTextBlock[] = []
  const lines = text.replace(/\r\n?/g, '\n').split('\n')
  let i = 0
  while (i < lines.length) {
    const line = lines[i] ?? ''
    if (!line.trim()) {
      i++
      continue
    }
    if (TABLE_LINE.test(line)) {
      const rows: string[][] = []
      let header: string[] | null = null
      while (i < lines.length && (TABLE_LINE.test(lines[i] ?? '') || TABLE_RULE.test(lines[i] ?? ''))) {
        const l = lines[i] ?? ''
        if (TABLE_RULE.test(l)) {
          if (!header && rows.length === 1) header = rows.pop() ?? null
        } else rows.push(cells(l))
        i++
      }
      out.push({ kind: 'table', header, rows })
      continue
    }
    if (LIST_LINE.test(line)) {
      const items: string[] = []
      while (i < lines.length && LIST_LINE.test(lines[i] ?? '')) {
        items.push((lines[i] ?? '').replace(LIST_LINE, '').trim())
        i++
      }
      out.push({ kind: 'list', items })
      continue
    }
    const para: string[] = []
    while (i < lines.length && (lines[i] ?? '').trim() && !TABLE_LINE.test(lines[i] ?? '') && !LIST_LINE.test(lines[i] ?? '')) {
      para.push((lines[i] ?? '').trim())
      i++
    }
    out.push({ kind: 'para', lines: para })
  }
  return out
}

/* ------------------------------ character AC ----------------------------- */

type AcFields = Pick<CharacterRecord, 'abilities' | 'sheet' | 'ac'>

/**
 * Adds the worked-out Armor Class to a character patch when the armor is set to automatic.
 * `acOf` works it out instead of `armorClass` (a species adjustment overlay changes it).
 */
export function withArmorAc<T extends AcFields, P extends Partial<T>>(
  pc: T,
  patch: P,
  edition: GameRules,
  rules: ActiveRules,
  acOf?: (next: T) => number
): P & { ac?: number } {
  const next: T = { ...pc, ...patch }
  if (!next.sheet.armor.auto) return patch
  const ac = acOf ? acOf(next) : armorClass(next, edition, rules).ac
  return ac === next.ac ? patch : { ...patch, ac }
}

/** Threat range text: "20", "19–20", "13–20". */
export function threatText(from: number): string {
  return from >= 20 ? '20' : `${from}–20`
}
