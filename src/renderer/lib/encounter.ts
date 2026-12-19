/** Pure combat helpers (no DOM/React): encounter difficulty, initiative order and turn timers. */
import type { Combatant, CombatCondition, EncounterRules } from '@shared/domain'
import type { ConcentrationParams, InitiativeParams, MonsterHpMode } from '@shared/houseRules'
import type { StatBlock } from '@shared/statblock'
import { roll, type Rng } from './diceEngine'
import { abilityMod, crInfo } from './dnd'
import { DIFFICULTY_35, difficultyTier35, encounterLevel, partyLevel35, treasureForEl, xpShares35 } from './rules35'

/* ------------------------------ Difficulty ------------------------------ */

/** 2024 DMG: XP budget per character by level — [low, moderate, high]. */
export const XP_BUDGET_2024: readonly (readonly [number, number, number])[] = [
  [50, 75, 100],
  [100, 150, 200],
  [150, 225, 400],
  [250, 375, 500],
  [500, 750, 1100],
  [600, 1000, 1400],
  [750, 1300, 1700],
  [1000, 1700, 2100],
  [1300, 2000, 2600],
  [1600, 2300, 3100],
  [1900, 2900, 4100],
  [2200, 3700, 4700],
  [2600, 4200, 5400],
  [2900, 4900, 6200],
  [3300, 5400, 7800],
  [3800, 6100, 9800],
  [4500, 7200, 11700],
  [5000, 8700, 14200],
  [5500, 10700, 17200],
  [6400, 13200, 22000]
]

/** 2014 DMG: XP thresholds per character by level — [easy, medium, hard, deadly]. */
export const XP_THRESHOLDS_2014: readonly (readonly [number, number, number, number])[] = [
  [25, 50, 75, 100],
  [50, 100, 150, 200],
  [75, 150, 225, 400],
  [125, 250, 375, 500],
  [250, 500, 750, 1100],
  [300, 600, 900, 1400],
  [350, 750, 1100, 1700],
  [450, 900, 1400, 2100],
  [550, 1100, 1600, 2400],
  [600, 1200, 1900, 2800],
  [800, 1600, 2400, 3600],
  [1000, 2000, 3000, 4500],
  [1100, 2200, 3400, 5100],
  [1250, 2500, 3800, 5700],
  [1400, 2800, 4300, 6400],
  [1600, 3200, 4800, 7200],
  [2000, 3900, 5900, 8800],
  [2100, 4200, 6300, 9500],
  [2400, 4900, 7300, 10900],
  [2800, 5700, 8500, 12700]
]

const MULTIPLIER_STEPS = [0.5, 1, 1.5, 2, 2.5, 3, 4, 5] as const

/** 2014 DMG encounter multiplier for the number of monsters, adjusted for party size. */
export function encounterMultiplier(monsters: number, partySize: number): number {
  if (monsters <= 0) return 1
  let step = monsters === 1 ? 1 : monsters === 2 ? 2 : monsters <= 6 ? 3 : monsters <= 10 ? 4 : monsters <= 14 ? 5 : 6
  if (partySize > 0 && partySize < 3) step += 1
  else if (partySize >= 6) step -= 1
  return MULTIPLIER_STEPS[Math.max(0, Math.min(MULTIPLIER_STEPS.length - 1, step))]!
}

const clampLevel = (level: number) => Math.max(1, Math.min(20, Math.round(level) || 1))

export interface Difficulty {
  rules: EncounterRules
  /** Sum of the monsters' XP. */
  baseXp: number
  /** XP compared with the thresholds (2014: × multiplier). */
  adjustedXp: number
  multiplier: number
  thresholds: { label: string; xp: number }[]
  /** Highest threshold reached ('Trivial' below the first). */
  rating: string
  /** −1 = below the first threshold; thresholds.length − 1 = top tier. */
  tier: number
  /** Adjusted XP goes past the top threshold. */
  overBudget: boolean
  /** 3.5e only (`thresholds` is then empty and the XP fields hold the party's total award). */
  d35?: Difficulty35
}

export interface Difficulty35 {
  /** Encounter level from the enemies' CRs (fractional below 1); null without enemies with a CR. */
  el: number | null
  /** Party level the EL is compared with (average, adjusted for party size). */
  partyLevel: number
  /** Each character's XP for defeating every enemy, in the order of the levels given. */
  xpEach: number[]
  /** Suggested treasure for the encounter level, in gp. */
  treasureGp: number
}

/** Difficulty of fighting `monsterXp` (one entry per enemy) with a party of the given levels. */
export function encounterDifficulty(rules: EncounterRules, partyLevels: number[], monsterXp: number[]): Difficulty {
  const baseXp = monsterXp.reduce((a, b) => a + b, 0)
  let thresholds: { label: string; xp: number }[]
  let multiplier = 1
  if (rules === '2014') {
    const sums = [0, 0, 0, 0]
    for (const lvl of partyLevels) XP_THRESHOLDS_2014[clampLevel(lvl) - 1]!.forEach((v, i) => (sums[i]! += v))
    thresholds = ['Easy', 'Medium', 'Hard', 'Deadly'].map((label, i) => ({ label, xp: sums[i]! }))
    multiplier = encounterMultiplier(monsterXp.filter((x) => x > 0).length || monsterXp.length, partyLevels.length)
  } else {
    const sums = [0, 0, 0]
    for (const lvl of partyLevels) XP_BUDGET_2024[clampLevel(lvl) - 1]!.forEach((v, i) => (sums[i]! += v))
    thresholds = ['Low', 'Moderate', 'High'].map((label, i) => ({ label, xp: sums[i]! }))
  }
  const adjustedXp = Math.round(baseXp * multiplier)
  let tier = -1
  if (partyLevels.length > 0) thresholds.forEach((t, i) => adjustedXp >= t.xp && (tier = i))
  const top = thresholds[thresholds.length - 1]!
  const overBudget = partyLevels.length > 0 && rules === '2024' && adjustedXp > top.xp
  const rating = partyLevels.length === 0 ? 'No party' : tier < 0 ? 'Trivial' : thresholds[tier]!.label
  return { rules, baseXp, adjustedXp, multiplier, thresholds, rating, tier, overBudget }
}

/**
 * Difficulty of fighting `enemies` with a party of the given levels under any encounter rules:
 * 2014 / 2024 compare the enemies' XP with the thresholds, 3.5e compares the encounter level
 * from their CRs with the party level.
 */
export function combatDifficulty(rules: EncounterRules, partyLevels: number[], enemies: Pick<Combatant, 'xp' | 'cr'>[]): Difficulty {
  if (rules !== '3.5e') return encounterDifficulty(rules, partyLevels, enemies.map((e) => e.xp))
  const crs = enemies.map((e) => e.cr)
  const el = encounterLevel(crs)
  const partyLevel = partyLevel35(partyLevels)
  const xpEach = xpShares35(partyLevels, crs)
  const total = xpEach.reduce((a, b) => a + b, 0)
  const tier = partyLevels.length && el !== null ? difficultyTier35(el, partyLevel) : -1
  const rating = partyLevels.length === 0 ? 'No party' : el === null ? 'No enemies' : DIFFICULTY_35[tier]!
  return {
    rules,
    baseXp: total,
    adjustedXp: total,
    multiplier: 1,
    thresholds: [],
    rating,
    tier,
    overBudget: false,
    d35: { el, partyLevel, xpEach, treasureGp: treasureForEl(el) }
  }
}

/* ------------------------------- Combatants ------------------------------ */

export function newId(): string {
  return globalThis.crypto.randomUUID()
}

export function blankCombatant(patch: Partial<Combatant> & Pick<Combatant, 'name' | 'kind'>): Combatant {
  return {
    id: newId(),
    refId: null,
    initiative: null,
    initiativeBonus: 0,
    ac: 10,
    hpMax: 10,
    hpCurrent: 10,
    hpTemp: 0,
    xp: 0,
    cr: null,
    ally: false,
    conditions: [],
    concentration: null,
    legendaryMax: 0,
    legendaryUsed: 0,
    hidden: false,
    defeated: false,
    stats: null,
    notes: '',
    ...patch
  }
}

/** The highest a hit point formula can roll ("5d8 + 5" → 45); null if it isn't a plain formula. */
export function maxOfFormula(formula: string): number | null {
  const f = formula.replace(/\s+/g, '').replace(/[−–]/g, '-')
  if (!/^[+-]?(\d*d\d+|\d+)([+-](\d*d\d+|\d+))*$/i.test(f)) return null
  let total = 0
  for (const m of f.matchAll(/([+-]?)(\d*)d(\d+)|([+-]?)(\d+)/gi)) {
    if (m[3]) total += (m[1] === '-' ? -1 : 1) * (m[2] ? Number(m[2]) : 1) * Number(m[3])
    else if (m[5]) total += (m[4] === '-' ? -1 : 1) * Number(m[5])
  }
  return total
}

/** Starting hit points for a stat block: its average, a roll of its hit dice, or their maximum. */
export function monsterHp(stats: Pick<StatBlock, 'hp' | 'hpFormula'>, mode: MonsterHpMode, rng?: Rng): number {
  if (mode === 'average' || !stats.hpFormula.trim()) return stats.hp
  if (mode === 'max') return Math.max(1, maxOfFormula(stats.hpFormula) ?? stats.hp)
  try {
    return Math.max(1, roll(stats.hpFormula.replace(/\s+/g, '').replace(/[−–]/g, '-'), { rng }).total)
  } catch {
    return stats.hp
  }
}

/**
 * A monster combatant from a stat block. `hp` picks average (the default), rolled or maximum
 * hit points (`rollHp` is the older switch for rolled).
 */
export function combatantFromStats(
  name: string,
  stats: StatBlock,
  opts: { refId?: string | null; rollHp?: boolean; hp?: MonsterHpMode; rng?: Rng } = {}
): Combatant {
  const hp = monsterHp(stats, opts.hp ?? (opts.rollHp ? 'rolled' : 'average'), opts.rng)
  return blankCombatant({
    kind: opts.refId ? 'creature' : 'custom',
    refId: opts.refId ?? null,
    name,
    // 3.5e blocks print the initiative modifier (Improved Initiative etc.); 5e uses the Dex modifier.
    initiativeBonus: stats.d35 ? stats.d35.init : abilityMod(stats.abilities.dex),
    ac: stats.ac,
    hpMax: hp,
    hpCurrent: hp,
    // 3.5e XP depends on each character's level (see combatDifficulty), not on the monster alone.
    xp: stats.d35 ? 0 : (crInfo(stats.cr)?.xp ?? 0),
    cr: stats.cr,
    legendaryMax: stats.legendaryActions.length > 0 ? stats.legendaryCount || 3 : 0,
    stats: structuredClone(stats)
  })
}

/** Names for `count` new copies of `base`: "Goblin" stays as is for one, else "Goblin 1", "Goblin 2"… after existing ones. */
export function copyNames(base: string, count: number, existing: string[]): string[] {
  if (count === 1 && !existing.some((n) => n === base || n.startsWith(`${base} `))) return [base]
  const re = new RegExp(`^${base.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')} (\\d+)$`)
  let n = existing.reduce((max, name) => Math.max(max, Number(re.exec(name)?.[1] ?? 0)), 0)
  // An unnumbered existing copy counts as #1.
  if (n === 0 && existing.includes(base)) n = 1
  return Array.from({ length: count }, () => `${base} ${++n}`)
}

/* ------------------------------- Initiative ------------------------------ */

/** Highest initiative first; ties go to the higher bonus, then PCs, then name. Unrolled entries go last. */
export function sortByInitiative(list: Combatant[]): Combatant[] {
  return [...list].sort((a, b) => {
    if (a.initiative === null || b.initiative === null) {
      if (a.initiative === b.initiative) return a.name.localeCompare(b.name, undefined, { numeric: true })
      return a.initiative === null ? 1 : -1
    }
    return (
      b.initiative - a.initiative ||
      b.initiativeBonus - a.initiativeBonus ||
      Number(b.kind === 'pc') - Number(a.kind === 'pc') ||
      a.name.localeCompare(b.name, undefined, { numeric: true })
    )
  })
}

export function rollInitiative(bonus: number, rng?: Rng): number {
  return roll(`1d20${bonus >= 0 ? '+' : ''}${bonus}`, { rng }).total
}

/** "Goblin 3" → "goblin": copies of one creature share a type. */
const typeKey = (c: Combatant) => (c.kind === 'creature' && c.refId ? `ref:${c.refId}` : `name:${c.name.replace(/\s+\d+$/, '').trim().toLowerCase()}`)
const sideOf = (c: Combatant) => (c.kind === 'pc' || c.ally ? 'party' : 'enemies')

/**
 * Rolls initiative by the initiative rule. Without one (or "each creature rolls") every
 * creature rolls its own; by type, copies of a creature share one roll (joining a roll one of
 * them already has); by side, the party (PCs and allies) and the enemies each roll one d20,
 * re-rolled on a tie. PCs keep what their players rolled unless `pcs` is set, except by side,
 * where the whole party shares the roll. `all` rolls again for everyone it covers.
 */
export function rollInitiatives(
  combatants: Combatant[],
  rule: InitiativeParams | null,
  opts: { all?: boolean; pcs?: boolean; rng?: Rng } = {}
): { combatants: Combatant[]; rolled: number } {
  const grouping = rule?.grouping ?? 'individual'
  const { rng } = opts
  const covers = (c: Combatant) => (grouping === 'side' || opts.pcs || c.kind !== 'pc') && (opts.all || c.initiative === null)
  let rolled = 0
  if (grouping === 'side') {
    if (!combatants.some(covers)) return { combatants, rolled: 0 }
    const d20 = () => roll('1d20', { rng }).total
    let party = d20()
    let enemies = d20()
    for (let i = 0; i < 20 && party === enemies; i++) {
      party = d20()
      enemies = d20()
    }
    const sides = { party, enemies }
    return {
      combatants: combatants.map((c) => {
        if (!covers(c)) return c
        rolled++
        return { ...c, initiative: sides[sideOf(c)] }
      }),
      rolled
    }
  }
  const shared = new Map<string, number>()
  if (grouping === 'byType' && !opts.all) for (const c of combatants) if (c.kind !== 'pc' && c.initiative !== null && !shared.has(typeKey(c))) shared.set(typeKey(c), c.initiative)
  return {
    combatants: combatants.map((c) => {
      if (!covers(c)) return c
      rolled++
      if (grouping !== 'byType' || c.kind === 'pc') return { ...c, initiative: rollInitiative(c.initiativeBonus, rng) }
      const key = typeKey(c)
      if (!shared.has(key)) shared.set(key, rollInitiative(c.initiativeBonus, rng))
      return { ...c, initiative: shared.get(key)! }
    }),
    rolled
  }
}

export interface TurnState {
  round: number
  turnId: string | null
  combatants: Combatant[]
}

export interface ExpiredCondition {
  combatant: string
  condition: string
}

const active = (c: Combatant) => !c.defeated

/** Starts combat at round 1 with the highest initiative. Unrolled combatants keep their place at the end. */
export function startCombat(combatants: Combatant[]): TurnState {
  const sorted = sortByInitiative(combatants).map((c) => ({ ...c, legendaryUsed: 0 }))
  const first = sorted.find(active) ?? null
  return { round: 1, turnId: first?.id ?? null, combatants: sorted }
}

/** Counts down the combatant's timed conditions at the end of its turn. */
export function tickConditions(conditions: CombatCondition[]): { kept: CombatCondition[]; expired: string[] } {
  const kept: CombatCondition[] = []
  const expired: string[] = []
  for (const c of conditions) {
    if (c.rounds === null) kept.push(c)
    else if (c.rounds <= 1) expired.push(c.name)
    else kept.push({ ...c, rounds: c.rounds - 1 })
  }
  return { kept, expired }
}

/** A combatant whose turn starts: legendary actions and action pips come back, a delay is over. */
function startTurn(c: Combatant): Combatant {
  const out: Combatant = { ...c, legendaryUsed: 0 }
  if (c.spent?.length) out.spent = []
  if (c.delayed) out.delayed = false
  return out
}

/**
 * Ends the current turn and moves to the next combatant still in the fight.
 * The ending combatant's condition timers tick down (unless `tick: false`, for a delayed turn);
 * the next one regains its legendary actions and action pips. A combatant that acted after a
 * delay hands the turn on as if it had come after the one it waited for.
 */
export function nextTurn(state: TurnState, opts: { tick?: boolean } = {}): TurnState & { expired: ExpiredCondition[] } {
  const order = sortByInitiative(state.combatants)
  const expired: ExpiredCondition[] = []
  const current = order.find((c) => c.id === state.turnId)
  const tick = opts.tick ?? true
  let combatants = order.map((c) => {
    if (c.id !== state.turnId) return c
    let out = c
    if (tick) {
      const { kept, expired: gone } = tickConditions(c.conditions)
      for (const name of gone) expired.push({ combatant: c.name, condition: name })
      out = { ...out, conditions: kept }
    }
    if (out.resumeAfter) out = { ...out, resumeAfter: null }
    return out
  })
  const resume = current?.resumeAfter && order.some((c) => c.id === current.resumeAfter) ? current.resumeAfter : state.turnId
  const idx = order.findIndex((c) => c.id === resume)
  let round = Math.max(1, state.round)
  let next: Combatant | undefined
  for (let step = 1; step <= order.length; step++) {
    const i = (Math.max(idx, -1) + step) % order.length
    if (idx >= 0 && i <= idx) round = Math.max(1, state.round) + 1
    const candidate = combatants[i]
    if (candidate && active(candidate)) {
      next = candidate
      break
    }
  }
  if (!next) return { round, turnId: null, combatants, expired }
  combatants = combatants.map((c) => (c.id === next!.id ? startTurn(c) : c))
  return { round, turnId: next.id, combatants, expired }
}

/** House rule: the current combatant delays (no timers tick) and the next one goes. */
export function delayTurn(state: TurnState): TurnState & { expired: ExpiredCondition[] } {
  if (!state.turnId) return { ...state, expired: [] }
  const marked = { ...state, combatants: state.combatants.map((c) => (c.id === state.turnId ? { ...c, delayed: true } : c)) }
  return nextTurn(marked, { tick: false })
}

/**
 * House rule: a delayed combatant acts now, at the end of the current turn. The current turn
 * ends (timers tick); after the delayed one, the order carries on from where it was. Nobody's
 * place in the initiative changes.
 */
export function actNow(state: TurnState, id: string): TurnState & { expired: ExpiredCondition[] } {
  const order = sortByInitiative(state.combatants)
  const who = order.find((c) => c.id === id)
  if (!who?.delayed || id === state.turnId) return { ...state, expired: [] }
  const current = order.find((c) => c.id === state.turnId)
  const resumeAfter = current ? (current.resumeAfter ?? current.id) : null
  const expired: ExpiredCondition[] = []
  const combatants = order.map((c) => {
    if (c.id === state.turnId) {
      const { kept, expired: gone } = tickConditions(c.conditions)
      for (const name of gone) expired.push({ combatant: c.name, condition: name })
      return { ...c, conditions: kept, resumeAfter: null }
    }
    if (c.id === id) return { ...startTurn(c), resumeAfter }
    return c
  })
  return { round: Math.max(1, state.round), turnId: id, combatants, expired }
}

/**
 * Initiative rule "re-roll every round": when `next` (the result of `nextTurn`) starts a new
 * round, everyone rolls again (PCs too) and the round starts with the highest roll.
 */
export function rerollNewRound(prev: TurnState, next: TurnState, rule: InitiativeParams | null, rng?: Rng): TurnState {
  if (!rule?.reroll || next.round <= prev.round || next.turnId === null) return next
  const { combatants } = rollInitiatives(next.combatants, rule, { all: true, pcs: true, rng })
  const order = sortByInitiative(combatants)
  const first = order.find(active)
  if (!first) return next
  return { round: next.round, turnId: first.id, combatants: order.map((c) => (c.id === first.id ? startTurn(c) : c)) }
}

/** Steps back one turn (timers are not restored). */
export function previousTurn(state: TurnState): TurnState {
  const order = sortByInitiative(state.combatants)
  const idx = order.findIndex((c) => c.id === state.turnId)
  if (idx < 0) return state
  let round = state.round
  for (let step = 1; step <= order.length; step++) {
    const i = (idx - step + order.length * 2) % order.length
    if (i >= idx) round = state.round - 1
    if (round < 1) return { ...state, round: 1, combatants: order }
    const candidate = order[i]
    if (candidate && active(candidate)) return { round, turnId: candidate.id, combatants: order }
  }
  return state
}

/**
 * Constitution save DC to keep concentration after taking damage: 10 or half the damage,
 * whichever is higher (2024: max 30), or the concentration rule's formula.
 */
export function concentrationDc(damage: number, rule: ConcentrationParams | null = null): number {
  if (!rule) return Math.min(30, Math.max(10, Math.floor(damage / 2)))
  const dc = Math.max(rule.minimum, Math.floor(damage * rule.fraction) + rule.flat)
  return rule.max === null ? dc : Math.min(rule.max, dc)
}

/** Enemies (not allies or PCs); `defeatedOnly` keeps only those marked defeated. */
export function encounterEnemies(combatants: Combatant[], defeatedOnly = false): Combatant[] {
  return combatants.filter((c) => c.kind !== 'pc' && !c.ally && (!defeatedOnly || c.defeated))
}

/** XP from the enemies (not allies or PCs); `defeatedOnly` counts only those marked defeated. */
export function encounterXp(combatants: Combatant[], defeatedOnly = false): number {
  return combatants
    .filter((c) => c.kind !== 'pc' && !c.ally && (!defeatedOnly || c.defeated))
    .reduce((sum, c) => sum + c.xp, 0)
}
