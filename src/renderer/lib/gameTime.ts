/** Pure helpers for the Calendar page: durations, the month grid and events on a day. */
import type { CalendarEventRecord } from '@shared/domain'
import { dateToDay, dayToDate, monthLength, MINUTES_PER_DAY, type CalendarConfig } from '@shared/calendar'

/**
 * Parses a duration such as "90", "45m", "2h", "1d 4h", "3 days", "1h30" or "10 min" into minutes.
 * A bare number means minutes. Returns null for anything else.
 */
export function parseDuration(raw: string): number | null {
  const s = raw.trim().toLowerCase()
  if (!s) return null
  if (/^\d+$/.test(s)) return Number(s)
  const re = /(\d+(?:\.\d+)?)\s*(tendays?|days?|d|hours?|hrs?|h|minutes?|mins?|m|weeks?|w)?/g
  let total = 0
  let matched = ''
  let lastUnit = ''
  for (const m of s.matchAll(re)) {
    if (!m[0].trim()) continue
    const n = Number(m[1])
    const unit = m[2] ?? (lastUnit === 'h' ? 'm' : '')
    if (!unit) return null
    const u = unit[0] === 't' ? 't' : unit[0]!
    lastUnit = u
    total += n * (u === 'd' ? MINUTES_PER_DAY : u === 'h' ? 60 : u === 'w' ? 7 * MINUTES_PER_DAY : u === 't' ? 10 * MINUTES_PER_DAY : 1)
    matched += m[0]
  }
  if (matched.replace(/\s+/g, '') !== s.replace(/[\s,]+|and/g, '')) return null
  return total > 0 ? Math.round(total) : null
}

export interface MonthCell {
  /** Absolute day number. */
  day: number
  /** Day of the month (1-based). */
  date: number
}

export interface MonthGrid {
  /** Columns in the grid (weekday count, or 7 for calendars without weekdays). */
  columns: number
  /** Leading empty cells before day 1. */
  lead: number
  cells: MonthCell[]
  intercalary: boolean
}

export function monthGrid(cal: CalendarConfig, year: number, monthIndex: number): MonthGrid {
  const len = monthLength(cal, monthIndex, year)
  const first = dateToDay(cal, year, monthIndex, 1)
  const month = cal.months[monthIndex]
  const columns = cal.weekdays.length || 7
  let lead = 0
  if (!month?.intercalary && cal.weekdays.length > 0 && cal.weekMode === 'continuous') {
    lead = dayToDate(cal, first).weekday ?? 0
  }
  const cells = Array.from({ length: len }, (_, i) => ({ day: first + i, date: i + 1 }))
  return { columns, lead, cells, intercalary: !!month?.intercalary }
}

/** Step to the previous / next month that has days this year (skips Shieldmeet in common years). */
export function stepMonth(cal: CalendarConfig, year: number, monthIndex: number, dir: 1 | -1): { year: number; monthIndex: number } {
  let y = year
  let m = monthIndex
  for (let i = 0; i < cal.months.length * 2; i++) {
    m += dir
    if (m >= cal.months.length) {
      m = 0
      y++
    } else if (m < 0) {
      m = cal.months.length - 1
      y = Math.max(0, y - 1)
    }
    if (monthLength(cal, m, y) > 0) return { year: y, monthIndex: m }
  }
  return { year, monthIndex }
}

/** Events that fall on an absolute day: one-offs on that day, yearly ones on the same month and day. */
export function eventsOn(cal: CalendarConfig, events: CalendarEventRecord[], day: number): CalendarEventRecord[] {
  const d = dayToDate(cal, day)
  return events.filter((e) => {
    if (e.day === day) return true
    if (!e.yearly || e.day > day) return false
    const o = dayToDate(cal, e.day)
    return o.monthIndex === d.monthIndex && o.day === d.day
  })
}

/** Upcoming events within `withinDays` after `fromDay` (inclusive), soonest first. */
export function upcomingEvents(cal: CalendarConfig, events: CalendarEventRecord[], fromDay: number, withinDays: number) {
  const out: { day: number; event: CalendarEventRecord }[] = []
  for (let d = fromDay; d <= fromDay + withinDays; d++) for (const e of eventsOn(cal, events, d)) out.push({ day: d, event: e })
  return out
}
