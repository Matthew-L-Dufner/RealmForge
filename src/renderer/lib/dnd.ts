/** Pure 5e rules helpers (no DOM/React): ability mods, CR/XP, HP math, conditions. */
import type { AbilityKey } from '@shared/statblock'

export function abilityMod(score: number): number {
  return Math.floor((score - 10) / 2)
}

export function fmtMod(n: number): string {
  return n >= 0 ? `+${n}` : `−${Math.abs(n)}`
}

export function fmtScore(score: number): string {
  return `${score} (${fmtMod(abilityMod(score))})`
}

/** Challenge rating → XP and proficiency bonus (DMG / 2024 MM). */
export const CR_TABLE: { cr: string; xp: number; pb: number }[] = [
  { cr: '0', xp: 10, pb: 2 },
  { cr: '1/8', xp: 25, pb: 2 },
  { cr: '1/4', xp: 50, pb: 2 },
  { cr: '1/2', xp: 100, pb: 2 },
  { cr: '1', xp: 200, pb: 2 },
  { cr: '2', xp: 450, pb: 2 },
  { cr: '3', xp: 700, pb: 2 },
  { cr: '4', xp: 1100, pb: 2 },
  { cr: '5', xp: 1800, pb: 3 },
  { cr: '6', xp: 2300, pb: 3 },
  { cr: '7', xp: 2900, pb: 3 },
  { cr: '8', xp: 3900, pb: 3 },
  { cr: '9', xp: 5000, pb: 4 },
  { cr: '10', xp: 5900, pb: 4 },
  { cr: '11', xp: 7200, pb: 4 },
  { cr: '12', xp: 8400, pb: 4 },
  { cr: '13', xp: 10000, pb: 5 },
  { cr: '14', xp: 11500, pb: 5 },
  { cr: '15', xp: 13000, pb: 5 },
  { cr: '16', xp: 15000, pb: 5 },
  { cr: '17', xp: 18000, pb: 6 },
  { cr: '18', xp: 20000, pb: 6 },
  { cr: '19', xp: 22000, pb: 6 },
  { cr: '20', xp: 25000, pb: 6 },
  { cr: '21', xp: 33000, pb: 7 },
  { cr: '22', xp: 41000, pb: 7 },
  { cr: '23', xp: 50000, pb: 7 },
  { cr: '24', xp: 62000, pb: 7 },
  { cr: '25', xp: 75000, pb: 8 },
  { cr: '26', xp: 90000, pb: 8 },
  { cr: '27', xp: 105000, pb: 8 },
  { cr: '28', xp: 120000, pb: 8 },
  { cr: '29', xp: 135000, pb: 9 },
  { cr: '30', xp: 155000, pb: 9 }
]

/** Numeric value of a CR string ("1/4" → 0.25). NaN if unparseable. */
export function crValue(cr: string): number {
  const s = cr.trim()
  const frac = /^(\d+)\s*\/\s*(\d+)$/.exec(s)
  if (frac) return Number(frac[1]) / Number(frac[2])
  return /^\d+(\.\d+)?$/.test(s) ? Number(s) : NaN
}

export function crInfo(cr: string): { xp: number; pb: number } | null {
  const v = crValue(cr)
  const row = CR_TABLE.find((r) => crValue(r.cr) === v)
  return row ? { xp: row.xp, pb: row.pb } : null
}

/* -------------------------------- HP math ------------------------------- */

export type HpChange =
  | { kind: 'damage'; amount: number }
  | { kind: 'heal'; amount: number }
  | { kind: 'temp'; amount: number }
  | { kind: 'set'; amount: number }

/**
 * Parses quick HP input: `-14` / `14` damage, `+8` heal, `t5` temp HP, `=30` set.
 * Sums such as `-7-7` or `-3+5` are added up; the first sign decides damage vs healing.
 */
export function parseHpInput(raw: string): HpChange | null {
  const s = raw.replace(/\s+/g, '').toLowerCase()
  if (!s) return null
  const temp = /^(?:t|temp)(\d+)$/.exec(s)
  if (temp) return { kind: 'temp', amount: Number(temp[1]) }
  const set = /^=(\d+)$/.exec(s)
  if (set) return { kind: 'set', amount: Number(set[1]) }
  if (!/^[+-]?\d+([+-]\d+)*$/.test(s)) return null
  const terms = s.match(/[+-]?\d+/g) ?? []
  const total = terms.reduce((acc, t) => acc + Number(t), 0)
  const startsWithPlus = s.startsWith('+')
  // A bare number means damage; the sign of the first term decides heal vs damage.
  const signed = startsWithPlus || s.startsWith('-') ? total : -total
  if (signed === 0) return { kind: 'damage', amount: 0 }
  return signed > 0 ? { kind: 'heal', amount: signed } : { kind: 'damage', amount: -signed }
}

export interface HpState {
  hpCurrent: number
  hpMax: number
  hpTemp: number
}

/** Applies an HP change: damage drains temp HP first; healing caps at max; temp HP doesn't stack. */
/**
 * `tempCap` (house rule): temporary hit points stack up to this many instead of keeping the
 * larger amount; a single larger grant still applies.
 */
export function applyHpChange(state: HpState, change: HpChange, opts: { tempCap?: number | null } = {}): Pick<HpState, 'hpCurrent' | 'hpTemp'> {
  const { hpCurrent, hpMax, hpTemp } = state
  switch (change.kind) {
    case 'damage': {
      const fromTemp = Math.min(hpTemp, change.amount)
      return { hpTemp: hpTemp - fromTemp, hpCurrent: Math.max(0, hpCurrent - (change.amount - fromTemp)) }
    }
    case 'heal':
      return { hpTemp, hpCurrent: Math.min(hpMax, Math.max(0, hpCurrent) + change.amount) }
    case 'temp': {
      const cap = opts.tempCap ?? null
      return { hpCurrent, hpTemp: cap === null ? Math.max(hpTemp, change.amount) : Math.max(hpTemp, change.amount, Math.min(cap, hpTemp + change.amount)) }
    }
    case 'set':
      return { hpTemp, hpCurrent: Math.max(0, Math.min(hpMax, change.amount)) }
  }
}

export function describeHpChange(change: HpChange): string {
  switch (change.kind) {
    case 'damage':
      return `${change.amount} damage`
    case 'heal':
      return `healed ${change.amount}`
    case 'temp':
      return `${change.amount} temp HP`
    case 'set':
      return `HP set to ${change.amount}`
  }
}

/* ------------------------------- Conditions ------------------------------ */

export const CONDITIONS = [
  'Blinded',
  'Charmed',
  'Deafened',
  'Frightened',
  'Grappled',
  'Incapacitated',
  'Invisible',
  'Paralyzed',
  'Petrified',
  'Poisoned',
  'Prone',
  'Restrained',
  'Stunned',
  'Unconscious',
  'Concentrating'
] as const

export const MAX_EXHAUSTION = 6

const EXHAUSTION_2014 = [
  'Disadvantage on ability checks',
  'Speed halved',
  'Disadvantage on attack rolls and saving throws',
  'Hit point maximum halved',
  'Speed reduced to 0'
]

/**
 * What a level of exhaustion does. 2024 rules: each level gives −2 to d20 tests and −5 ft.
 * speed; 2014 rules: the effects of the levels add up. Level 6 is death.
 */
export function exhaustionEffect(level: number, mode: '2014' | '2024' = '2024'): string {
  if (level <= 0) return 'No exhaustion'
  if (level >= MAX_EXHAUSTION) return 'Level 6: death'
  if (mode === '2014') return EXHAUSTION_2014.slice(0, level).join('; ')
  return `−${level * 2} to d20 tests, −${level * 5} ft. speed`
}

export const ABILITY_SHORT: Record<AbilityKey, string> = {
  str: 'STR',
  dex: 'DEX',
  con: 'CON',
  int: 'INT',
  wis: 'WIS',
  cha: 'CHA'
}

/* -------------------------- Rollable stat block text ------------------------- */

export type TextSegment = { text: string } | { text: string; roll: string }

/**
 * Splits stat block text into plain text and rollable parts:
 * attack bonuses ("+9 to hit", "Attack Roll: +4") become d20 rolls and
 * damage like "12 (2d6 + 5)" becomes a roll of "2d6+5".
 */
export function splitRollable(text: string): TextSegment[] {
  const re = /(\b\d+\s*\((\d+d\d+(?:\s*[+−-]\s*\d+)?)\))|((?:Attack Roll:\s*|^|\s)([+-]\d+)(?=\s+to hit|,\s*(?:reach|range)))/g
  const out: TextSegment[] = []
  let last = 0
  for (const m of text.matchAll(re)) {
    const idx = m.index ?? 0
    if (m[1] && m[2]) {
      if (idx > last) out.push({ text: text.slice(last, idx) })
      out.push({ text: m[1], roll: m[2].replace(/\s+/g, '').replace('−', '-') })
      last = idx + m[1].length
    } else if (m[3] && m[4]) {
      const bonusStart = idx + m[3].length - m[4].length
      if (bonusStart > last) out.push({ text: text.slice(last, bonusStart) })
      out.push({ text: m[4], roll: `1d20${m[4]}` })
      last = bonusStart + m[4].length
    }
  }
  if (last < text.length) out.push({ text: text.slice(last) })
  return out
}

/** Total character level from a class string: "Fighter 3 / Rogue 2" → 5. Null if no levels are given. */
export function levelFromClasses(classes: string): number | null {
  const levels = [...classes.matchAll(/(?:^|[^\d])(\d{1,2})(?!\d)/g)].map((m) => Number(m[1]))
  const total = levels.reduce((a, b) => a + b, 0)
  return total > 0 && total <= 30 ? total : null
}
