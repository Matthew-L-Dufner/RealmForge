/**
 * RealmForge dice engine.
 *
 * Supported notation (case-insensitive, whitespace ignored):
 *   d20, 3d6, d%, 4dF            basic dice (count defaults to 1; d% = d100; dF = Fudge -1/0/+1)
 *   2d20kh1, 4d6k3, 2d20kl1      keep highest / lowest  (k = kh)
 *   4d6dl1, 3d8dh1               drop lowest / highest
 *   3d6!                         exploding dice (reroll and add on max; capped)
 *   1d20+5, 2d6+1d4-2            arithmetic chains of dice terms and constants
 *   adv / dis keywords           "adv+5", "d20+3 dis" — the first 1d20 becomes 2d20kh1 / 2d20kl1
 *                                 (a d20 is added if the expression has none)
 */

export type Rng = () => number

export type RollMode = 'normal' | 'advantage' | 'disadvantage'

export interface DieRoll {
  value: number
  kept: boolean
  exploded?: boolean
}

export interface DiceTerm {
  kind: 'dice'
  sign: 1 | -1
  count: number
  /** Number of faces; 0 means Fudge dice (dF). */
  sides: number
  keep?: { which: 'highest' | 'lowest'; n: number }
  drop?: { which: 'highest' | 'lowest'; n: number }
  explode: boolean
}

export interface ConstantTerm {
  kind: 'constant'
  sign: 1 | -1
  value: number
}

export type Term = DiceTerm | ConstantTerm

export interface ParsedExpression {
  terms: Term[]
  mode: RollMode
}

export interface DiceTermResult extends DiceTerm {
  notation: string
  rolls: DieRoll[]
  subtotal: number
}

export interface ConstantTermResult extends ConstantTerm {
  notation: string
}

export type TermResult = DiceTermResult | ConstantTermResult

export interface RollResult {
  input: string
  /** Normalised notation after applying adv/dis (e.g. "2d20kh1+5"). */
  notation: string
  mode: RollMode
  total: number
  terms: TermResult[]
  /** Natural 20 / natural 1 on a kept d20 (only meaningful for single-d20 checks). */
  critical: 'success' | 'failure' | null
}

export class DiceSyntaxError extends Error {
  constructor(
    message: string,
    public readonly position: number
  ) {
    super(message)
    this.name = 'DiceSyntaxError'
  }
}

export const MAX_DICE = 1000
export const MAX_SIDES = 10000
const MAX_EXPLOSIONS = 100

const defaultRng: Rng = () => {
  const c = globalThis.crypto
  if (c?.getRandomValues) {
    const buf = new Uint32Array(1)
    c.getRandomValues(buf)
    return buf[0]! / 0x1_0000_0000
  }
  return Math.random()
}

/* ------------------------------- parsing ------------------------------- */

export function parseDice(input: string): ParsedExpression {
  let src = input.toLowerCase()
  let mode: RollMode = 'normal'

  const kw = /\b(advantage|adv|disadvantage|dis)\b/g
  const modes = [...src.matchAll(kw)].map((m) => (m[1]!.startsWith('adv') ? 'advantage' : 'disadvantage'))
  if (modes.length > 0) {
    if (new Set(modes).size > 1) mode = 'normal' // advantage + disadvantage cancel out (PHB)
    else mode = modes[0] as RollMode
    src = src.replace(kw, ' ')
  }

  const s = src.replace(/\s+/g, '')
  // Tidy leftovers from keyword removal like "adv+5" → "+5" or "d20+adv" → "d20+"
  const text = modes.length > 0 ? s.replace(/^\++/, '').replace(/\++$/, '') : s
  if (text.length === 0) {
    if (modes.length > 0) return applyMode({ terms: [], mode }, mode)
    throw new DiceSyntaxError('Empty expression', 0)
  }

  let pos = 0
  const terms: Term[] = []
  const peek = () => text[pos]
  const readInt = (): number | null => {
    const start = pos
    while (pos < text.length && /[0-9]/.test(text[pos]!)) pos++
    return pos > start ? parseInt(text.slice(start, pos), 10) : null
  }

  let sign: 1 | -1 = 1
  if (peek() === '-') {
    sign = -1
    pos++
  } else if (peek() === '+') pos++

  for (;;) {
    const termStart = pos
    const n = readInt()
    if (peek() === 'd') {
      pos++
      const count = n ?? 1
      let sides: number
      if (peek() === '%') {
        pos++
        sides = 100
      } else if (peek() === 'f') {
        pos++
        sides = 0
      } else {
        const v = readInt()
        if (v === null) throw new DiceSyntaxError('Expected number of sides after "d"', pos)
        if (v < 1) throw new DiceSyntaxError('Dice must have at least 1 side', termStart)
        sides = v
      }
      if (count < 1) throw new DiceSyntaxError('Dice count must be at least 1', termStart)
      if (count > MAX_DICE) throw new DiceSyntaxError(`Too many dice (max ${MAX_DICE})`, termStart)
      if (sides > MAX_SIDES) throw new DiceSyntaxError(`Too many sides (max ${MAX_SIDES})`, termStart)

      const term: DiceTerm = { kind: 'dice', sign, count, sides, explode: false }
      // modifiers
      for (;;) {
        const rest = text.slice(pos)
        const m = /^(kh|kl|k|dh|dl)(\d+)?/.exec(rest)
        if (m) {
          pos += m[0].length
          const amount = m[2] ? parseInt(m[2], 10) : 1
          const op = m[1]!
          if (term.keep || term.drop) throw new DiceSyntaxError('Only one keep/drop modifier per term', pos)
          if (op === 'kh' || op === 'k') term.keep = { which: 'highest', n: amount }
          else if (op === 'kl') term.keep = { which: 'lowest', n: amount }
          else if (op === 'dh') term.drop = { which: 'highest', n: amount }
          else term.drop = { which: 'lowest', n: amount }
          continue
        }
        if (peek() === '!') {
          pos++
          if (term.sides <= 1) throw new DiceSyntaxError('Cannot explode dice with fewer than 2 sides', pos)
          term.explode = true
          continue
        }
        break
      }
      terms.push(term)
    } else if (n !== null) {
      terms.push({ kind: 'constant', sign, value: n })
    } else {
      throw new DiceSyntaxError(`Unexpected "${peek() ?? 'end of input'}"`, pos)
    }

    if (pos >= text.length) break
    const op = peek()
    if (op === '+') sign = 1
    else if (op === '-') sign = -1
    else throw new DiceSyntaxError(`Unexpected "${op}"`, pos)
    pos++
    if (pos >= text.length) throw new DiceSyntaxError('Expression ends with an operator', pos)
  }

  return applyMode({ terms, mode }, mode)
}

function applyMode(parsed: ParsedExpression, mode: RollMode): ParsedExpression {
  if (mode === 'normal') return parsed
  const terms = parsed.terms.map((t) => ({ ...t }))
  const idx = terms.findIndex((t) => t.kind === 'dice' && t.sides === 20 && t.count === 1 && !t.keep && !t.drop)
  const advTerm: DiceTerm = {
    kind: 'dice',
    sign: 1,
    count: 2,
    sides: 20,
    keep: { which: mode === 'advantage' ? 'highest' : 'lowest', n: 1 },
    explode: false
  }
  if (idx >= 0) {
    const existing = terms[idx] as DiceTerm
    terms[idx] = { ...advTerm, sign: existing.sign, explode: existing.explode }
  } else {
    terms.unshift(advTerm)
  }
  return { terms, mode }
}

/* ------------------------------- notation ------------------------------ */

export function termNotation(t: Term): string {
  if (t.kind === 'constant') return String(t.value)
  let s = `${t.count}d${t.sides === 0 ? 'F' : t.sides === 100 ? '%' : t.sides}`
  if (t.explode) s += '!'
  if (t.keep) s += `${t.keep.which === 'highest' ? 'kh' : 'kl'}${t.keep.n}`
  if (t.drop) s += `${t.drop.which === 'highest' ? 'dh' : 'dl'}${t.drop.n}`
  return s
}

export function toNotation(terms: Term[]): string {
  return terms
    .map((t, i) => {
      const n = termNotation(t)
      if (i === 0) return t.sign === -1 ? `-${n}` : n
      return `${t.sign === -1 ? '-' : '+'}${n}`
    })
    .join('')
}

/* ------------------------------- rolling ------------------------------- */

function rollDie(sides: number, rng: Rng): number {
  if (sides === 0) return Math.floor(rng() * 3) - 1 // Fudge: -1, 0, +1
  return Math.floor(rng() * sides) + 1
}

function rollTerm(t: DiceTerm, rng: Rng): DiceTermResult {
  const rolls: DieRoll[] = []
  let explosions = 0
  for (let i = 0; i < t.count; i++) {
    let v = rollDie(t.sides, rng)
    rolls.push({ value: v, kept: true })
    while (t.explode && v === t.sides && explosions < MAX_EXPLOSIONS) {
      explosions++
      v = rollDie(t.sides, rng)
      rolls.push({ value: v, kept: true, exploded: true })
    }
  }

  const order = rolls.map((r, i) => ({ r, i })).sort((a, b) => a.r.value - b.r.value || a.i - b.i)
  const discard = new Set<number>()
  if (t.keep) {
    const n = Math.min(t.keep.n, rolls.length)
    const keepIdx =
      t.keep.which === 'highest' ? order.slice(order.length - n).map((o) => o.i) : order.slice(0, n).map((o) => o.i)
    const keepSet = new Set(keepIdx)
    rolls.forEach((_, i) => {
      if (!keepSet.has(i)) discard.add(i)
    })
  } else if (t.drop) {
    const n = Math.min(t.drop.n, rolls.length)
    const dropIdx =
      t.drop.which === 'highest' ? order.slice(order.length - n).map((o) => o.i) : order.slice(0, n).map((o) => o.i)
    dropIdx.forEach((i) => discard.add(i))
  }
  rolls.forEach((r, i) => {
    r.kept = !discard.has(i)
  })

  const subtotal = rolls.reduce((sum, r) => (r.kept ? sum + r.value : sum), 0)
  return { ...t, notation: termNotation(t), rolls, subtotal }
}

export function rollParsed(parsed: ParsedExpression, input: string, rng: Rng = defaultRng): RollResult {
  const terms: TermResult[] = parsed.terms.map((t) =>
    t.kind === 'dice' ? rollTerm(t, rng) : { ...t, notation: termNotation(t) }
  )
  const total = terms.reduce((sum, t) => sum + t.sign * (t.kind === 'dice' ? t.subtotal : t.value), 0)

  let critical: RollResult['critical'] = null
  const d20s = terms.filter((t): t is DiceTermResult => t.kind === 'dice' && t.sides === 20)
  if (d20s.length === 1 && d20s[0]!.sign === 1) {
    const kept = d20s[0]!.rolls.filter((r) => r.kept)
    if (kept.length === 1) {
      if (kept[0]!.value === 20) critical = 'success'
      else if (kept[0]!.value === 1) critical = 'failure'
    }
  }

  return { input, notation: toNotation(parsed.terms), mode: parsed.mode, total, terms, critical }
}

/** Parses and rolls an expression. Throws DiceSyntaxError on invalid input. */
export function roll(input: string, options: { rng?: Rng; mode?: RollMode } = {}): RollResult {
  let parsed = parseDice(input)
  if (options.mode && options.mode !== 'normal' && parsed.mode === 'normal') {
    parsed = applyMode(parsed, options.mode)
  }
  return rollParsed(parsed, input, options.rng)
}

/** Non-throwing validation helper for input fields. */
export function validateDice(input: string): string | null {
  try {
    parseDice(input)
    return null
  } catch (e) {
    return e instanceof Error ? e.message : 'Invalid expression'
  }
}

/** Human-readable breakdown, e.g. "2d20kh1 [17, (4)] + 5 = 22". Dropped dice are in parentheses. */
export function formatRoll(r: RollResult): string {
  const parts = r.terms.map((t, i) => {
    const op = i === 0 ? (t.sign === -1 ? '-' : '') : t.sign === -1 ? ' - ' : ' + '
    if (t.kind === 'constant') return `${op}${t.value}`
    const dice = t.rolls.map((d) => (d.kept ? String(d.value) : `(${d.value})`)).join(', ')
    return `${op}${t.notation} [${dice}]`
  })
  return `${parts.join('')} = ${r.total}`
}

/** Min / max / average of an expression (ignores explosions beyond one face). */
export function diceStats(input: string): { min: number; max: number; average: number } {
  const parsed = parseDice(input)
  let min = 0
  let max = 0
  let average = 0
  for (const t of parsed.terms) {
    if (t.kind === 'constant') {
      min += t.sign * t.value
      max += t.sign * t.value
      average += t.sign * t.value
      continue
    }
    const kept = t.keep ? Math.min(t.keep.n, t.count) : t.drop ? Math.max(0, t.count - t.drop.n) : t.count
    const lo = t.sides === 0 ? -1 : 1
    const hi = t.sides === 0 ? 1 : t.sides
    const avg = t.sides === 0 ? 0 : (t.sides + 1) / 2
    const tMin = kept * lo
    const tMax = kept * hi
    if (t.sign === 1) {
      min += tMin
      max += tMax
    } else {
      min -= tMax
      max -= tMin
    }
    average += t.sign * kept * avg
  }
  return { min, max, average }
}
