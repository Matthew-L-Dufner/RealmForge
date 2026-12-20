/**
 * World History: dated events shared by every campaign in a world. Dates are written in the
 * world calendar's terms (year, month index, day) rather than minutes, because an event may be
 * known only to the month, the year or the era it happened in.
 */
import type { CalendarConfig, CalendarDate } from './calendar'
import { formatYear, monthLength } from './calendar'
import type { RichDoc } from './richtext'

/** `event`: something that happened; `era`: a span of years; `holiday`: a day that comes every year. */
export const HISTORY_KINDS = ['event', 'era', 'holiday'] as const
export type HistoryKind = (typeof HISTORY_KINDS)[number]

/** How exactly an event is dated: to the day, the month, the year, or only its era. */
export const HISTORY_PRECISIONS = ['day', 'month', 'year', 'era'] as const
export type HistoryPrecision = (typeof HISTORY_PRECISIONS)[number]

export interface HistoryEventRecord {
  id: string
  worldId: string
  kind: HistoryKind
  title: string
  /** Events only (eras are dated by years, holidays by month and day). */
  precision: HistoryPrecision
  /** Event year, or the first year of an era. */
  year: number | null
  /** Month index (day and month precision, holidays). */
  month: number | null
  /** Day of the month, 1-based (day precision, holidays). */
  day: number | null
  /** Last year of an era (null = still going) or of an event that lasted years. */
  endYear: number | null
  /** The era an event is dated to when its year is unknown (precision `era`). */
  eraId: string | null
  content: RichDoc
  sortOrder: number
  createdAt: number
  updatedAt: number
}

type HistoryEditable = 'kind' | 'title' | 'precision' | 'year' | 'month' | 'day' | 'endYear' | 'eraId' | 'content' | 'sortOrder'
export type HistoryEventCreate = Pick<HistoryEventRecord, 'title'> & Partial<Pick<HistoryEventRecord, HistoryEditable>>
export type HistoryEventPatch = Partial<Pick<HistoryEventRecord, HistoryEditable>>

export const HISTORY_KIND_LABEL: Record<HistoryKind, string> = { event: 'Event', era: 'Era', holiday: 'Holiday' }
export const HISTORY_PRECISION_LABEL: Record<HistoryPrecision, string> = {
  day: 'On a day',
  month: 'In a month',
  year: 'In a year',
  era: 'Only its era'
}

const MAX_YEAR = 10_000_000

function intOrNull(v: unknown, min: number, max: number): number | null {
  if (v === null || v === undefined || v === '') return null
  const n = Math.round(Number(v))
  return Number.isFinite(n) ? Math.max(min, Math.min(max, n)) : null
}

/**
 * Cleans an entry so every kind carries only the date parts it uses: an event to the year has no
 * month or day, an era has a start year and maybe an end year, a holiday a month and a day.
 */
export function normalizeHistoryDates<T extends Partial<Pick<HistoryEventRecord, 'kind' | 'precision' | 'year' | 'month' | 'day' | 'endYear' | 'eraId'>>>(
  e: T
): Pick<HistoryEventRecord, 'kind' | 'precision' | 'year' | 'month' | 'day' | 'endYear' | 'eraId'> {
  const kind: HistoryKind = (HISTORY_KINDS as readonly string[]).includes(e.kind ?? '') ? e.kind! : 'event'
  let precision: HistoryPrecision = (HISTORY_PRECISIONS as readonly string[]).includes(e.precision ?? '') ? e.precision! : 'year'
  let year = intOrNull(e.year, -MAX_YEAR, MAX_YEAR)
  let month = intOrNull(e.month, 0, 59)
  let day = intOrNull(e.day, 1, 1000)
  let endYear = intOrNull(e.endYear, -MAX_YEAR, MAX_YEAR)
  let eraId = typeof e.eraId === 'string' && e.eraId ? e.eraId : null
  if (kind === 'era') {
    precision = 'year'
    month = day = null
    eraId = null
  } else if (kind === 'holiday') {
    precision = 'day'
    year = endYear = null
    eraId = null
    month ??= 0
    day ??= 1
  } else {
    if (precision === 'era') year = month = day = endYear = null
    else eraId = null
    if (precision === 'year') month = day = null
    if (precision === 'month') day = null
    if (precision !== 'era' && year === null) precision = 'era'
    if ((precision === 'day' || precision === 'month') && month === null) precision = 'year'
    if (precision === 'day' && day === null) precision = 'month'
    if (precision !== 'year') endYear = null
  }
  if (endYear !== null && year !== null && endYear < year) endYear = year
  return { kind, precision, year, month, day, endYear, eraId }
}

/** The era an event falls in: its own era, else the latest-starting era whose years cover it. */
export function eraOf(e: HistoryEventRecord, all: HistoryEventRecord[]): HistoryEventRecord | null {
  if (e.kind !== 'event') return null
  if (e.eraId) return all.find((x) => x.id === e.eraId && x.kind === 'era') ?? null
  if (e.year === null) return null
  let best: HistoryEventRecord | null = null
  for (const era of all) {
    if (era.kind !== 'era' || era.year === null || era.year > e.year) continue
    if (era.endYear !== null && era.endYear < e.year) continue
    if (!best || (best.year ?? 0) < era.year) best = era
  }
  return best
}

/** Sort key: eras before the events of their first year; undated events after their era starts. */
function sortKey(e: HistoryEventRecord, all: HistoryEventRecord[]): [number, number, number, number] {
  if (e.kind === 'era') return [e.year ?? Number.MAX_SAFE_INTEGER, -1, 0, e.sortOrder]
  if (e.kind === 'holiday') return [Number.MAX_SAFE_INTEGER, e.month ?? 0, e.day ?? 0, e.sortOrder]
  if (e.precision === 'era') {
    const era = e.eraId ? all.find((x) => x.id === e.eraId) : null
    return [era?.year ?? Number.MAX_SAFE_INTEGER, -0.5, 0, e.sortOrder]
  }
  return [e.year ?? Number.MAX_SAFE_INTEGER, e.month ?? 99, e.day ?? 999, e.sortOrder]
}

/** Events and eras in time order (holidays last, by date in the year). */
export function sortHistory(all: HistoryEventRecord[]): HistoryEventRecord[] {
  const keys = new Map(all.map((e) => [e.id, sortKey(e, all)]))
  return [...all].sort((a, b) => {
    const ka = keys.get(a.id)!
    const kb = keys.get(b.id)!
    for (let i = 0; i < 4; i++) if (ka[i] !== kb[i]) return ka[i]! - kb[i]!
    return a.createdAt - b.createdAt
  })
}

function monthName(cal: CalendarConfig, month: number | null): string {
  if (month === null) return ''
  return cal.months[month]?.name ?? `Month ${month + 1}`
}

/** "15 Mirtul 1371 DR", "Mirtul 1371 DR", "1371 DR", "1201–1210 DR", "Third Age", "every 1 Hammer". */
export function formatHistoryDate(e: HistoryEventRecord, cal: CalendarConfig, all: HistoryEventRecord[] = []): string {
  const y = (n: number) => formatYear(cal, n)
  if (e.kind === 'holiday') {
    const m = cal.months[e.month ?? 0]
    const name = monthName(cal, e.month)
    return m?.intercalary && monthLength(cal, e.month ?? 0, 1) <= 1 ? `Every year, ${name}` : `Every year, ${e.day ?? 1} ${name}`
  }
  if (e.kind === 'era') {
    if (e.year === null) return 'Undated era'
    return e.endYear === null ? `${y(e.year)} onward` : e.endYear === e.year ? y(e.year) : `${e.year}–${y(e.endYear)}`
  }
  if (e.precision === 'era') {
    const era = e.eraId ? all.find((x) => x.id === e.eraId) : null
    return era ? `During ${era.title}` : 'Date unknown'
  }
  if (e.year === null) return 'Date unknown'
  if (e.precision === 'year') return e.endYear !== null && e.endYear !== e.year ? `${e.year}–${y(e.endYear)}` : y(e.year)
  const name = monthName(cal, e.month)
  const m = cal.months[e.month ?? 0]
  if (e.precision === 'month' || (m?.intercalary && monthLength(cal, e.month ?? 0, e.year) <= 1)) return `${name} ${y(e.year)}`
  return `${e.day ?? 1} ${name} ${y(e.year)}`
}

/** Does this entry fall on the given date (a day-dated event, or a holiday every year)? */
export function historyOnDate(e: HistoryEventRecord, date: Pick<CalendarDate, 'year' | 'monthIndex' | 'day'>): boolean {
  if (e.kind === 'holiday') return e.month === date.monthIndex && e.day === date.day
  return e.kind === 'event' && e.precision === 'day' && e.year === date.year && e.month === date.monthIndex && e.day === date.day
}

/** Events dated only to this month of this year. */
export function historyInMonth(e: HistoryEventRecord, year: number, monthIndex: number): boolean {
  return e.kind === 'event' && e.precision === 'month' && e.year === year && e.month === monthIndex
}

/** Where a date falls against an entry: -1 before it, 0 during it, 1 after it (null = can't tell). */
export function compareToDate(e: HistoryEventRecord, date: Pick<CalendarDate, 'year' | 'monthIndex' | 'day'>): -1 | 0 | 1 | null {
  if (e.kind === 'holiday' || e.year === null) return null
  const end = e.endYear ?? (e.kind === 'era' ? Number.MAX_SAFE_INTEGER : e.year)
  if (date.year < e.year) return -1
  if (date.year > end) return 1
  if (e.kind === 'era' || e.precision === 'year' || e.endYear !== null) return 0
  const em = e.month ?? 0
  if (date.year === e.year && date.monthIndex !== em) return date.monthIndex < em ? -1 : 1
  if (e.precision === 'month') return 0
  const ed = e.day ?? 1
  return date.day < ed ? -1 : date.day > ed ? 1 : 0
}
