/**
 * Popular variant rules (pure, unit-tested in tests/phase16.test.ts): potions of healing, rest
 * lengths, how XP is shared, encumbrance from carried weight, exhaustion effects (2014 / 2024)
 * and hit points on level-up. Critical hit damage, flanking, initiative, monster hit points
 * and the concentration DC live with the attack roller (`houseRules.ts`) and the combat
 * helpers (`encounter.ts`). Without a rule, each function gives the standard result.
 */
import type { GameRules, LootItemRecord, XpMode } from '@shared/domain'
import type { ActiveRules, EncumbranceParams, LevelUpHpParams } from '@shared/houseRules'
import { roll, type Rng } from './diceEngine'
import { abilityMod } from './dnd'

/* -------------------------------- potions -------------------------------- */

export interface HealingPotion {
  name: string
  dice: string
  /** Highest amount it heals. */
  max: number
}

/** The SRD potions of healing. */
export const HEALING_POTIONS: readonly HealingPotion[] = [
  { name: 'Potion of Healing', dice: '2d4+2', max: 10 },
  { name: 'Potion of Greater Healing', dice: '4d4+4', max: 20 },
  { name: 'Potion of Superior Healing', dice: '8d4+8', max: 40 },
  { name: 'Potion of Supreme Healing', dice: '10d4+20', max: 60 }
]

/** The healing potion a loot name stands for ("Potion of Greater Healing", "Healing potion (superior)"). */
export function healingPotionFor(name: string): HealingPotion | null {
  const n = name.toLowerCase()
  if (!/\bpotions?\b/.test(n) || !/\bheal/.test(n)) return null
  if (/\bsupreme\b/.test(n)) return HEALING_POTIONS[3]!
  if (/\bsuperior\b/.test(n)) return HEALING_POTIONS[2]!
  if (/\bgreater\b/.test(n)) return HEALING_POTIONS[1]!
  return HEALING_POTIONS[0]!
}

export interface PotionUse {
  key: 'bonus' | 'action' | 'max'
  label: string
  /** Heals the maximum instead of a roll. */
  max: boolean
}

/**
 * How a character can drink a potion of healing. Standard: an action (2014) or a bonus action
 * (2024), healing the roll. The potions rule makes it a bonus action and adds the maximum as
 * an action.
 */
export function potionUses(rules: Pick<ActiveRules, 'potions'>, edition: GameRules): PotionUse[] {
  const r = rules.potions
  const bonus = r ? r.bonusAction : edition === '5.5e'
  const out: PotionUse[] = [bonus ? { key: 'bonus', label: 'Bonus action', max: false } : { key: 'action', label: 'Action', max: false }]
  if (r?.maxAsAction) out.push({ key: 'max', label: 'Action: maximum', max: true })
  return out
}

export function potionHealing(potion: HealingPotion, max: boolean, rng?: Rng): number {
  return max ? potion.max : Math.max(1, roll(potion.dice, { rng }).total)
}

/** Healing potions a character can reach: the ones they carry first, then the party stash. */
export function potionsAt(loot: readonly LootItemRecord[], characterId: string): { item: LootItemRecord; potion: HealingPotion }[] {
  const out: { item: LootItemRecord; potion: HealingPotion }[] = []
  for (const owner of [characterId, null])
    for (const item of loot) {
      if (item.ownerId !== owner || item.qty <= 0) continue
      const potion = healingPotionFor(item.name)
      if (potion) out.push({ item, potion })
    }
  return out
}

/* --------------------------------- rests --------------------------------- */

/** Minutes a rest moves the clock with the resting rule; null without it (the clock stays). */
export function restMinutes(rules: Pick<ActiveRules, 'resting'>, kind: 'short' | 'long'): number | null {
  const r = rules.resting
  if (!r) return null
  return kind === 'short' ? r.shortMinutes : r.longMinutes
}

/* ---------------------------------- XP ----------------------------------- */

/** XP or milestones: the levelling rule decides when it's on, else the campaign's setting. */
export function xpModeFor(campaignMode: XpMode, rules: Pick<ActiveRules, 'levelling'>): XpMode {
  return rules.levelling?.mode ?? campaignMode
}

/** Each character's XP from an award of `amount` for `count` characters. */
export function xpEach(amount: number, count: number, rules: Pick<ActiveRules, 'levelling'>): number {
  if (count <= 0) return 0
  return rules.levelling?.split === 'full' ? Math.max(0, amount) : Math.floor(Math.max(0, amount) / count)
}

/* ------------------------------ encumbrance ------------------------------ */

/** Pounds a character carries: their loot (qty × weight) plus other gear on their sheet. */
export function carriedWeight(loot: readonly Pick<LootItemRecord, 'ownerId' | 'qty' | 'weightLb'>[], characterId: string, otherGearLb = 0): number {
  const items = loot.filter((l) => l.ownerId === characterId).reduce((sum, l) => sum + Math.max(0, l.qty) * Math.max(0, l.weightLb), 0)
  return Math.round((items + Math.max(0, otherGearLb)) * 100) / 100
}

export interface Encumbrance {
  carried: number
  capacity: number
  level: 'none' | 'encumbered' | 'heavy' | 'over'
  /** Feet of speed lost (variant rule). */
  speedPenalty: number
  label: string
  detail: string
}

/**
 * Encumbrance by Strength: standard, only the carrying capacity (Strength × 15 lb); variant,
 * encumbered over Strength × 5 (−10 ft.) and heavily encumbered over Strength × 10 (−20 ft.,
 * disadvantage on Strength, Dexterity and Constitution d20 tests).
 */
export function encumbrance(strength: number, carried: number, rule: EncumbranceParams): Encumbrance {
  const str = Math.max(0, strength)
  const capacity = Math.round(str * rule.capacity * 100) / 100
  const base = { carried, capacity }
  if (carried > capacity) return { ...base, level: 'over', speedPenalty: 0, label: 'Over capacity', detail: `Over the carrying capacity of ${capacity} lb: speed drops to 5 ft.` }
  if (rule.mode === 'variant') {
    if (carried > str * rule.heavy)
      return { ...base, level: 'heavy', speedPenalty: 20, label: 'Heavily encumbered', detail: '−20 ft. speed; disadvantage on Strength, Dexterity and Constitution checks, attacks and saves' }
    if (carried > str * rule.encumbered) return { ...base, level: 'encumbered', speedPenalty: 10, label: 'Encumbered', detail: '−10 ft. speed' }
  }
  return { ...base, level: 'none', speedPenalty: 0, label: '', detail: '' }
}

/* ------------------------------- exhaustion ------------------------------ */

/** Which exhaustion effects apply: the rule's, else the game rules' (5e: 2014, otherwise 2024). */
export function exhaustionMode(rules: Pick<ActiveRules, 'exhaustion'>, edition: GameRules): '2014' | '2024' {
  return rules.exhaustion?.mode ?? (edition === '5e' ? '2014' : '2024')
}

/* ---------------------------- level-up hit points ------------------------ */

const HIT_DICE_5E: Record<string, number> = {
  barbarian: 12,
  fighter: 10,
  paladin: 10,
  ranger: 10,
  bard: 8,
  cleric: 8,
  druid: 8,
  monk: 8,
  rogue: 8,
  warlock: 8,
  artificer: 8,
  sorcerer: 6,
  wizard: 6
}
const HIT_DICE_35: Record<string, number> = {
  barbarian: 12,
  fighter: 10,
  paladin: 10,
  ranger: 8,
  cleric: 8,
  druid: 8,
  monk: 8,
  bard: 6,
  rogue: 6,
  sorcerer: 4,
  wizard: 4
}

/**
 * The hit die of the class a character levels in: the class whose level went up when the
 * class string has levels ("Fighter 3 / Wizard 2"), else the first class named. `extra`
 * maps other class names (homebrew) to their hit die.
 */
export function hitDieFor(classes: string, edition: GameRules, opts: { before?: string; extra?: Record<string, number> } = {}): number | null {
  const table = { ...(edition === '3.5e' ? HIT_DICE_35 : HIT_DICE_5E), ...Object.fromEntries(Object.entries(opts.extra ?? {}).map(([k, v]) => [k.toLowerCase(), v])) }
  const parts = (s: string) =>
    s
      .split(/[/,;&+]|\band\b/i)
      .map((p) => {
        const m = /^\s*(.*?)\s*(\d+)?\s*$/.exec(p)
        return { name: (m?.[1] ?? '').toLowerCase().replace(/\s*\(.*\)$/, '').trim(), level: Number(m?.[2] ?? 0) }
      })
      .filter((p) => p.name)
  const dieOf = (name: string) => table[name] ?? Object.entries(table).find(([k]) => new RegExp(`\\b${k.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`).test(name))?.[1] ?? null
  const now = parts(classes)
  if (opts.before !== undefined) {
    const was = parts(opts.before)
    const grown = now.find((p) => p.level > (was.find((w) => w.name === p.name)?.level ?? 0))
    if (grown) {
      const d = dieOf(grown.name)
      if (d) return d
    }
  }
  for (const p of now) {
    const d = dieOf(p.name)
    if (d) return d
  }
  return null
}

export interface LevelUpHp {
  gain: number
  /** The hit die roll (rolled hit points), or null. */
  roll: number | null
  text: string
}

/**
 * Hit points gained for one level: the average of the hit die (rounded up, the standard), a roll
 * (optionally re-rolling 1s) or the maximum, plus the Constitution modifier; at least 1.
 */
export function levelUpHp(die: number, constitution: number, rule: LevelUpHpParams | null, rng?: Rng): LevelUpHp {
  const con = abilityMod(constitution)
  const mode = rule?.mode ?? 'average'
  let base: number
  let rolled: number | null = null
  if (mode === 'max') base = die
  else if (mode === 'rolled') {
    rolled = roll(`1d${die}`, { rng }).total
    if (rolled === 1 && rule?.rerollOnes) rolled = roll(`1d${die}`, { rng }).total
    base = rolled
  } else base = Math.floor(die / 2) + 1
  const gain = Math.max(1, base + con)
  const how = mode === 'max' ? `d${die} maximum ${die}` : mode === 'rolled' ? `d${die} rolled ${rolled}` : `d${die} average ${base}`
  return { gain, roll: rolled, text: `${how} ${con >= 0 ? '+' : '−'} CON ${Math.abs(con)}` }
}
