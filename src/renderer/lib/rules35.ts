/**
 * Pure 3.5e rules helpers (no DOM/React): challenge ratings, encounter levels, encounter
 * difficulty against the party's level, XP awards by character level, level thresholds and
 * treasure per encounter.
 */

/** Numeric value of a 3.5e CR as printed: "1/3" → 0.333, "5 (noble 8)" → 5. NaN if there is none. */
export function cr35Value(cr: string | null | undefined): number {
  const s = String(cr ?? '').trim().replace(/^CR\s*/i, '').replace('½', '1/2')
  const frac = /^(\d+)\s*\/\s*(\d+)/.exec(s)
  if (frac) return Number(frac[2]) ? Number(frac[1]) / Number(frac[2]) : NaN
  const whole = /^\d+(\.\d+)?/.exec(s)
  return whole ? Number(whole[0]) : NaN
}

/** CR choices of the 3.5e editor. */
export const CR_OPTIONS_35 = ['1/10', '1/8', '1/6', '1/4', '1/3', '1/2', ...Array.from({ length: 30 }, (_, i) => String(i + 1))]

/* ----------------------------------- XP ---------------------------------- */

/** Multiplier of the per-level award for a CR `d` steps above (or below) the character's level. */
const STEPS = [1, 1.5, 2, 3, 4, 6, 8, 12] as const

function stepFactor(d: number): number {
  if (d <= -8) return 0
  if (d < 0) return 1 / STEPS[-d]!
  if (d < STEPS.length) return STEPS[d]!
  // Past the printed table the award keeps doubling every two steps.
  const base = d % 2 === 0 ? 6 : 7
  return STEPS[base]! * 2 ** ((d - base) / 2)
}

/**
 * Experience for one monster of `cr` for one character of `level`, before it is divided between
 * the party: 300 × level at the character's own CR, × 1.5, 2, 3, 4, 6, 8, 12 for each step above
 * and the inverse below; nothing 8 or more CRs below. Levels 1–3 use the level 3 row, a CR below
 * the character's level never gives more than 300 × CR, and fractional CRs give that fraction of
 * a CR 1 award.
 */
export function monsterXp35(level: number, cr: string | number): number {
  const value = typeof cr === 'number' ? cr : cr35Value(cr)
  if (!Number.isFinite(value) || value <= 0) return 0
  const lvl = Math.max(3, Math.round(level) || 1)
  if (value < 1) return monsterXp35(level, 1) * value
  const c = Math.round(value)
  const d = c - lvl
  // The printed level 4 row steps up by 4/3, 8/3, 16/3… (not 1.5, 3, 6…) on odd differences.
  let xp = 300 * lvl * (lvl === 4 && d > 0 && d % 2 === 1 ? (stepFactor(d + 1) * 2) / 3 : stepFactor(d))
  if (c < lvl) xp = Math.min(xp, 300 * c)
  return xp
}

/**
 * Each character's share of the XP for defeating `crs`: the award for their own level for every
 * monster, divided by the number of characters who share it.
 */
export function xpShares35(levels: number[], crs: (string | number | null)[]): number[] {
  if (levels.length === 0) return []
  return levels.map((level) => {
    const total = crs.reduce<number>((sum, cr) => sum + (cr === null ? 0 : monsterXp35(level, cr)), 0)
    return Math.round(total / levels.length)
  })
}

/** XP needed to reach each level (index 0 = level 1): 1,000 × the sum of the previous levels. */
export const XP_FOR_LEVEL_35 = Array.from({ length: 20 }, (_, i) => (1000 * i * (i + 1)) / 2)

/* ------------------------------ Encounter level ------------------------------ */

/**
 * Encounter level of a group: every creature adds power 2^(CR/2) (√2 × CR below CR 1), and the
 * EL is the CR of a single creature with the group's total power. Two creatures of a CR are
 * EL CR + 2, four are CR + 4; three CR 1/3 goblins are EL 1. Below 1 the EL is fractional
 * (one CR 1/2 creature is EL 1/2). null for no creatures.
 */
export function encounterLevel(crs: (string | number | null)[]): number | null {
  let power = 0
  for (const cr of crs) {
    const v = typeof cr === 'number' ? cr : cr35Value(cr)
    if (!Number.isFinite(v) || v <= 0) continue
    power += v >= 1 ? 2 ** (v / 2) : Math.SQRT2 * v
  }
  if (power <= 0) return null
  if (power < Math.SQRT2 - 1e-9) return power / Math.SQRT2
  return Math.round(2 * Math.log2(power))
}

/** "1/2" style label for fractional encounter levels. */
export function formatEl(el: number | null): string {
  if (el === null) return '—'
  if (el >= 1) return String(Math.round(el))
  const denominators = [2, 3, 4, 6, 8, 10]
  const best = denominators.reduce((a, b) => (Math.abs(1 / b - el) < Math.abs(1 / a - el) ? b : a))
  return `1/${best}`
}

/** Party level the encounter level is compared with: the average level, −1 for 3 or fewer characters, +1 for 6 or more. */
export function partyLevel35(levels: number[]): number {
  if (levels.length === 0) return 0
  const avg = Math.round(levels.reduce((a, b) => a + b, 0) / levels.length)
  const adjust = levels.length <= 3 ? -1 : levels.length >= 6 ? 1 : 0
  return Math.max(1, avg + adjust)
}

export const DIFFICULTY_35 = ['Easy', 'Challenging', 'Very difficult', 'Overpowering'] as const

/** 0 Easy (EL below the party level), 1 Challenging (equal), 2 Very difficult (1–4 above), 3 Overpowering (5+ above). */
export function difficultyTier35(el: number, partyLevel: number): number {
  const d = el - partyLevel
  return d < 0 ? 0 : d === 0 ? 1 : d <= 4 ? 2 : 3
}

/** Treasure value per encounter by encounter level (SRD 3.5, "Treasure Values per Encounter"). */
export const TREASURE_PER_EL_35 = [300, 600, 900, 1200, 1600, 2000, 2600, 3400, 4500, 5800, 7500, 9800, 13000, 17000, 22000, 28000, 36000, 47000, 61000, 80000] as const

/** Suggested treasure in gp for an encounter level (fractional ELs give that fraction of EL 1). */
export function treasureForEl(el: number | null): number {
  if (el === null || el <= 0) return 0
  if (el < 1) return Math.round(TREASURE_PER_EL_35[0] * el)
  return TREASURE_PER_EL_35[Math.min(20, Math.round(el)) - 1]!
}

/* ------------------------------ Stat blocks ------------------------------ */

export type AttackSegment = { text: string } | { text: string; roll: string }

const dash = (s: string) => s.replace(/[–−]/g, '-').replace(/\s+/g, '')

/**
 * A 3.5e attack line as text with rollable parts: each attack bonus (iteratives too, in
 * "+21/+16/+11 melee") rolls a d20, and damage dice such as "(1d8+12" or "(2d6+7/x3" roll the dice.
 */
export function splitAttack35(text: string): AttackSegment[] {
  const re = /([+–−-]\d+)(?=(?:\/[+–−-]\d+)*\s+(?:melee|ranged))|(\b\d+d\d+(?:\s*[+–−-]\s*\d+(?!d))?)/g
  const out: AttackSegment[] = []
  let last = 0
  for (const m of text.matchAll(re)) {
    const idx = m.index ?? 0
    if (idx > last) out.push({ text: text.slice(last, idx) })
    out.push(m[1] ? { text: m[1], roll: `1d20${dash(m[1])}` } : { text: m[2]!, roll: dash(m[2]!) })
    last = idx + m[0].length
  }
  if (last < text.length) out.push({ text: text.slice(last) })
  return out
}

/** "+5" / "−1" / "—" */
export function fmtBonus35(n: number | null): string {
  if (n === null) return '—'
  return n >= 0 ? `+${n}` : `−${Math.abs(n)}`
}
