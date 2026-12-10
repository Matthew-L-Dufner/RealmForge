/** Pure random-table helpers (no DOM/React): ranges, paste import and rolling with nested tables. */
import type { RandomTableRecord, TableEntry } from '@shared/domain'
import { diceStats, roll, validateDice, type Rng } from './diceEngine'

export interface EntryRange {
  entry: TableEntry
  min: number
  max: number
}

/** Die implied by the weights: "1d<total>". */
export function defaultDice(entries: TableEntry[]): string {
  const total = entries.reduce((s, e) => s + Math.max(0, e.weight), 0)
  return total > 0 ? `1d${total}` : ''
}

/** The die the table rolls: its own `dice`, or 1d(total weight). */
export function tableDice(table: Pick<RandomTableRecord, 'dice' | 'entries'>): string {
  const own = table.dice.trim()
  return own && validateDice(own) === null ? own : defaultDice(table.entries)
}

/** Each entry's range on the die, starting at the die's minimum (e.g. 2 for 2d6). */
export function tableRanges(table: Pick<RandomTableRecord, 'dice' | 'entries'>): EntryRange[] {
  const dice = tableDice(table)
  let next = dice ? diceStats(dice).min : 1
  const out: EntryRange[] = []
  for (const entry of table.entries) {
    const w = Math.max(0, Math.round(entry.weight))
    if (w === 0) continue
    out.push({ entry, min: next, max: next + w - 1 })
    next += w
  }
  return out
}

/** Warning when the die doesn't cover the entries exactly. */
export function rangeMismatch(table: Pick<RandomTableRecord, 'dice' | 'entries'>): string | null {
  const dice = tableDice(table)
  if (!dice || table.entries.length === 0) return null
  const { min, max } = diceStats(dice)
  const ranges = tableRanges(table)
  const last = ranges[ranges.length - 1]
  if (!last) return null
  const span = max - min + 1
  const covered = last.max - min + 1
  if (covered === span) return null
  return covered < span
    ? `Entries cover ${covered} of the ${span} results on ${dice}; higher rolls use the last entry.`
    : `Entries cover ${covered} results but ${dice} only has ${span}; the last entries can't come up.`
}

export function formatRange(r: Pick<EntryRange, 'min' | 'max'>): string {
  return r.min === r.max ? String(r.min) : `${r.min}–${r.max}`
}

/* --------------------------------- Import -------------------------------- */

const RANGE_LINE = /^\s*(\d{1,4})(?:\s*[-–—]\s*(\d{1,4}))?\s*(?:[.:|),;\t]\s*|\s+)(.+)$/
const DIE_HEADER = /^\s*(\d*d\d+)\b/i

/**
 * Parses pasted text into entries: one entry per line. Lines may start with a roll range
 * ("1-4 Goblins", "05–10: Orcs", "7,Ogre", "00 | Dragon"), which becomes the entry's weight.
 * A first line like "d8 | Result" sets the die. Blank lines are skipped.
 */
export function parseTableText(text: string): { entries: TableEntry[]; dice: string } {
  const lines = text.split(/\r?\n/).map((l) => l.trim()).filter(Boolean)
  let dice = ''
  const first = lines[0]
  if (first && DIE_HEADER.test(first) && !RANGE_LINE.test(first)) {
    dice = DIE_HEADER.exec(first)![1]!.toLowerCase()
    if (dice.startsWith('d')) dice = `1${dice}`
    lines.shift()
  }
  const entries: TableEntry[] = []
  for (const line of lines) {
    const m = RANGE_LINE.exec(line)
    if (m) {
      const lo = toRoll(m[1]!)
      const hi = m[2] ? toRoll(m[2]) : lo
      entries.push({ id: globalThis.crypto.randomUUID(), weight: Math.max(1, Math.abs(hi - lo) + 1), text: clean(m[3]!) })
    } else {
      entries.push({ id: globalThis.crypto.randomUUID(), weight: 1, text: clean(line) })
    }
  }
  return { entries, dice }
}

/** "00" on a d100 means 100. */
function toRoll(s: string): number {
  return /^0+$/.test(s) ? 10 ** s.length : Number(s)
}

/** Strips CSV quotes and a leading bullet. */
function clean(s: string): string {
  let t = s.trim().replace(/^[-*•]\s+/, '')
  if (t.length >= 2 && t.startsWith('"') && t.endsWith('"')) t = t.slice(1, -1).replace(/""/g, '"')
  return t
}

/* --------------------------------- Rolling -------------------------------- */

export interface TableRollResult {
  tableId: string
  tableName: string
  dice: string
  roll: number
  /** The entry's raw text. */
  entryText: string
  /** Text with inline dice and nested tables resolved. */
  text: string
  /** Rolls made inside the entry, in order. */
  details: string[]
}

export const MAX_TABLE_DEPTH = 5

/**
 * Rolls on a table. Entry text can contain `{2d6}` (rolled inline) and `{@Other table}`
 * (rolled on that table by name, up to MAX_TABLE_DEPTH levels deep).
 */
export function rollTable(
  table: RandomTableRecord,
  findTable: (name: string) => RandomTableRecord | undefined,
  rng?: Rng,
  depth = 0,
  seen: string[] = []
): TableRollResult {
  const dice = tableDice(table)
  const ranges = tableRanges(table)
  const base = { tableId: table.id, tableName: table.name, dice }
  if (!dice || ranges.length === 0) return { ...base, roll: 0, entryText: '', text: '(empty table)', details: [] }
  const value = roll(dice, { rng }).total
  const hit = ranges.find((r) => value >= r.min && value <= r.max) ?? (value < ranges[0]!.min ? ranges[0]! : ranges[ranges.length - 1]!)
  const details: string[] = []
  const text = resolveInline(hit.entry.text, findTable, rng, depth, [...seen, table.id], details)
  return { ...base, roll: value, entryText: hit.entry.text, text, details }
}

function resolveInline(
  text: string,
  findTable: (name: string) => RandomTableRecord | undefined,
  rng: Rng | undefined,
  depth: number,
  seen: string[],
  details: string[]
): string {
  return text.replace(/\{([^{}]+)\}/g, (whole, inner: string) => {
    const token = inner.trim()
    if (token.startsWith('@')) {
      const name = token.slice(1).trim()
      const nested = findTable(name)
      if (!nested) return `[no table “${name}”]`
      if (depth + 1 > MAX_TABLE_DEPTH || seen.includes(nested.id)) return `[${nested.name}: too deep]`
      const r = rollTable(nested, findTable, rng, depth + 1, seen)
      details.push(`${nested.name}: ${r.roll} → ${r.text}`, ...r.details)
      return r.text
    }
    if (validateDice(token) !== null) return whole
    const r = roll(token, { rng })
    details.push(`${token}: ${r.total}`)
    return String(r.total)
  })
}

/** Case-insensitive lookup by name. */
export function tableFinder(tables: RandomTableRecord[]): (name: string) => RandomTableRecord | undefined {
  return (name) => {
    const n = name.trim().toLowerCase()
    return tables.find((t) => t.name.trim().toLowerCase() === n)
  }
}
