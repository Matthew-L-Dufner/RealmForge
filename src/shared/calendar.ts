/**
 * In-game calendars. Time is stored as whole minutes since the start of year 0
 * (`campaigns.game_time`), so advancing time is plain addition and any calendar can
 * render it. Years are >= 0.
 */

export interface CalendarMonth {
  name: string
  /** Days in a common year (0 for a leap-only day such as Shieldmeet). */
  days: number
  /** Extra days in a leap year (February, Shieldmeet). */
  leapDays?: number
  /** A festival day outside the months and weeks (Harptos holidays). */
  intercalary?: boolean
}

export const LEAP_RULES = ['none', 'every4', 'gregorian'] as const
export type LeapRule = (typeof LEAP_RULES)[number]

export interface CalendarConfig {
  preset: 'harptos' | 'gregorian' | 'custom'
  name: string
  months: CalendarMonth[]
  /** Weekday names (Harptos: the ten days of a tenday). */
  weekdays: string[]
  /** `continuous`: weeks run across months (Gregorian). `perMonth`: every month starts a new week (Harptos tendays). */
  weekMode: 'continuous' | 'perMonth'
  /** Weekday of day 0 (continuous weeks only). */
  weekdayOffset: number
  leapRule: LeapRule
  /** Printed after the year, e.g. "DR". */
  yearSuffix: string
  /** Time the campaign starts at, in minutes (used when a campaign has no time yet). */
  start: number
  /**
   * Days added to the clock's day count before it is read as a date (and taken off when a date
   * becomes a day count). Renaming today's date (`redateCalendar`, a calendar import) sets it, so
   * the date changes without time passing; 0 or missing = none.
   */
  dayOffset?: number
}

export const MINUTES_PER_DAY = 1440

export interface CalendarDate {
  year: number
  monthIndex: number
  /** 1-based day of the month. */
  day: number
  /** 0-based day of the year. */
  dayOfYear: number
  /** Weekday index, or null on intercalary days. */
  weekday: number | null
  /** Minutes since midnight. */
  minuteOfDay: number
}

export function isLeapYear(cal: CalendarConfig, year: number): boolean {
  if (cal.leapRule === 'every4') return year % 4 === 0
  if (cal.leapRule === 'gregorian') return year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0)
  return false
}

export function monthLength(cal: CalendarConfig, monthIndex: number, year: number): number {
  const m = cal.months[monthIndex]
  if (!m) return 0
  return m.days + (isLeapYear(cal, year) ? (m.leapDays ?? 0) : 0)
}

export function yearLength(cal: CalendarConfig, year: number): number {
  let n = 0
  for (let i = 0; i < cal.months.length; i++) n += monthLength(cal, i, year)
  return Math.max(1, n)
}

/** Days from day 0 to the first day of `year`. */
export function daysBeforeYear(cal: CalendarConfig, year: number): number {
  const common = yearLength({ ...cal, leapRule: 'none' }, 0)
  const extra = cal.months.reduce((s, m) => s + (m.leapDays ?? 0), 0)
  if (year <= 0) return 0
  let leaps = 0
  if (cal.leapRule === 'every4') leaps = Math.floor((year - 1) / 4) + 1
  else if (cal.leapRule === 'gregorian') leaps = Math.floor((year - 1) / 4) - Math.floor((year - 1) / 100) + Math.floor((year - 1) / 400) + 1
  return year * common + leaps * extra
}

export function dayToDate(cal: CalendarConfig, absDay: number, minuteOfDay = 0): CalendarDate {
  const d = Math.max(0, Math.floor(absDay) + (cal.dayOffset ?? 0))
  // Estimate the year, then correct.
  const avg = yearLength({ ...cal, leapRule: 'none' }, 0) + (cal.leapRule === 'none' ? 0 : cal.months.reduce((s, m) => s + (m.leapDays ?? 0), 0) / 4)
  let year = Math.max(0, Math.floor(d / avg))
  while (year > 0 && daysBeforeYear(cal, year) > d) year--
  while (daysBeforeYear(cal, year + 1) <= d) year++
  const dayOfYear = d - daysBeforeYear(cal, year)
  let rest = dayOfYear
  let monthIndex = 0
  for (; monthIndex < cal.months.length; monthIndex++) {
    const len = monthLength(cal, monthIndex, year)
    if (rest < len) break
    rest -= len
  }
  if (monthIndex >= cal.months.length) monthIndex = cal.months.length - 1
  const month = cal.months[monthIndex]
  const day = rest + 1
  let weekday: number | null = null
  const wl = cal.weekdays.length
  if (wl > 0 && !month?.intercalary) {
    weekday = cal.weekMode === 'perMonth' ? (day - 1) % wl : (((d + cal.weekdayOffset) % wl) + wl) % wl
  }
  return { year, monthIndex, day, dayOfYear, weekday, minuteOfDay }
}

export function dateToDay(cal: CalendarConfig, year: number, monthIndex: number, day: number): number {
  let n = daysBeforeYear(cal, Math.max(0, year))
  for (let i = 0; i < monthIndex && i < cal.months.length; i++) n += monthLength(cal, i, year)
  return n + Math.max(0, day - 1) - (cal.dayOffset ?? 0)
}

/**
 * The calendar with today (the clock at `minutes`) renamed to the given date: the clock and every
 * stored time stay as they are, only the dates they read as move (events keep their distance from today).
 */
export function redateCalendar(cal: CalendarConfig, minutes: number, year: number, monthIndex: number, day: number): CalendarConfig {
  const plain = { ...cal, dayOffset: 0 }
  const target = dateToDay(plain, Math.max(0, year), Math.max(0, Math.min(cal.months.length - 1, monthIndex)), Math.max(1, day))
  const offset = target - Math.floor(Math.max(0, minutes) / MINUTES_PER_DAY)
  const next = { ...cal }
  if (offset) next.dayOffset = offset
  else delete next.dayOffset
  return next
}

/** The calendar with its weeks shifted so the day at `minutes` falls on `weekday` (continuous weeks). */
export function withWeekdayAt(cal: CalendarConfig, minutes: number, weekday: number): CalendarConfig {
  const wl = cal.weekdays.length
  if (!wl) return cal
  const now = minutesToDate(cal, minutes)
  const calendarDay = dateToDay({ ...cal, dayOffset: 0 }, now.year, now.monthIndex, now.day)
  return { ...cal, weekdayOffset: (((weekday - calendarDay) % wl) + wl) % wl }
}

export function minutesToDate(cal: CalendarConfig, minutes: number): CalendarDate {
  const m = Math.max(0, Math.floor(minutes))
  return dayToDate(cal, Math.floor(m / MINUTES_PER_DAY), m % MINUTES_PER_DAY)
}

export function dateToMinutes(cal: CalendarConfig, year: number, monthIndex: number, day: number, minuteOfDay = 0): number {
  return dateToDay(cal, year, monthIndex, day) * MINUTES_PER_DAY + minuteOfDay
}

function ordinal(n: number): string {
  const s = n % 100 >= 11 && n % 100 <= 13 ? 'th' : (['th', 'st', 'nd', 'rd'][n % 10] ?? 'th')
  return `${n}${s}`
}

export function formatYear(cal: CalendarConfig, year: number): string {
  return cal.yearSuffix ? `${year} ${cal.yearSuffix}` : String(year)
}

/** "16 Mirtul 1492 DR", "Midsummer, 1492 DR", "Monday, 3 March 2025". */
export function formatDate(cal: CalendarConfig, date: CalendarDate, opts: { weekday?: boolean } = {}): string {
  const month = cal.months[date.monthIndex]
  const year = formatYear(cal, date.year)
  if (!month) return year
  if (month.intercalary && monthLength(cal, date.monthIndex, date.year) <= 1) return `${month.name}, ${year}`
  const base = `${date.day} ${month.name} ${year}`
  // Per-month weeks (Harptos tendays) have ordinal day names that just repeat the date.
  if (opts.weekday && date.weekday !== null && cal.weekMode === 'continuous') {
    const wd = cal.weekdays[date.weekday]
    if (wd) return `${wd}, ${base}`
  }
  return base
}

export function formatTime(minuteOfDay: number): string {
  const h = Math.floor(minuteOfDay / 60)
  const m = minuteOfDay % 60
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`
}

/** Rough part of the day for flavour text and the light level hint. */
export function partOfDay(minuteOfDay: number): { label: string; light: 'bright' | 'dim' | 'dark' } {
  const h = minuteOfDay / 60
  if (h < 5) return { label: 'Night', light: 'dark' }
  if (h < 7) return { label: 'Dawn', light: 'dim' }
  if (h < 12) return { label: 'Morning', light: 'bright' }
  if (h < 13) return { label: 'Midday', light: 'bright' }
  if (h < 18) return { label: 'Afternoon', light: 'bright' }
  if (h < 20) return { label: 'Dusk', light: 'dim' }
  if (h < 22) return { label: 'Evening', light: 'dark' }
  return { label: 'Night', light: 'dark' }
}

/** "2 days, 3 hours", "45 minutes". */
export function formatSpan(minutes: number): string {
  const m = Math.abs(Math.round(minutes))
  if (m === 0) return '0 minutes'
  const d = Math.floor(m / MINUTES_PER_DAY)
  const h = Math.floor((m % MINUTES_PER_DAY) / 60)
  const mm = m % 60
  const parts: string[] = []
  if (d) parts.push(`${d} day${d === 1 ? '' : 's'}`)
  if (h) parts.push(`${h} hour${h === 1 ? '' : 's'}`)
  if (mm && !d) parts.push(`${mm} minute${mm === 1 ? '' : 's'}`)
  return parts.join(', ')
}

/** "3rd day of the tenday" style label for per-month weeks. */
export function weekdayLabel(cal: CalendarConfig, date: CalendarDate): string | null {
  if (date.weekday === null) return null
  return cal.weekdays[date.weekday] ?? ordinal(date.weekday + 1)
}

/* -------------------------------- presets -------------------------------- */

const H = (name: string, days = 30): CalendarMonth => ({ name, days })
const FEST = (name: string): CalendarMonth => ({ name, days: 1, intercalary: true })

/** The Calendar of Harptos (Forgotten Realms): 12 months of three tendays plus festival days. */
export function harptos(): CalendarConfig {
  const months: CalendarMonth[] = [
    H('Hammer'),
    FEST('Midwinter'),
    H('Alturiak'),
    H('Ches'),
    H('Tarsakh'),
    FEST('Greengrass'),
    H('Mirtul'),
    H('Kythorn'),
    H('Flamerule'),
    FEST('Midsummer'),
    { name: 'Shieldmeet', days: 0, leapDays: 1, intercalary: true },
    H('Eleasis'),
    H('Eleint'),
    FEST('Highharvestide'),
    H('Marpenoth'),
    H('Uktar'),
    FEST('Feast of the Moon'),
    H('Nightal')
  ]
  const cal: CalendarConfig = {
    preset: 'harptos',
    name: 'Calendar of Harptos',
    months,
    weekdays: Array.from({ length: 10 }, (_, i) => `${ordinal(i + 1)} day`),
    weekMode: 'perMonth',
    weekdayOffset: 0,
    leapRule: 'every4',
    yearSuffix: 'DR',
    start: 0
  }
  cal.start = dateToMinutes(cal, 1492, 0, 1, 8 * 60)
  return cal
}

/** The Gregorian calendar (real-world dates, for modern or historical games). */
export function gregorian(): CalendarConfig {
  const days = [31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31]
  const names = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December']
  const cal: CalendarConfig = {
    preset: 'gregorian',
    name: 'Gregorian',
    months: names.map((name, i) => ({ name, days: days[i]!, ...(i === 1 ? { leapDays: 1 } : {}) })),
    weekdays: ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'],
    weekMode: 'continuous',
    // 1 January of year 0 (proleptic Gregorian) was a Saturday.
    weekdayOffset: 6,
    leapRule: 'gregorian',
    yearSuffix: '',
    start: 0
  }
  cal.start = dateToMinutes(cal, 2025, 0, 1, 8 * 60)
  return cal
}

/** A starting point for a homebrew calendar. */
export function customCalendar(): CalendarConfig {
  const cal: CalendarConfig = {
    preset: 'custom',
    name: 'Custom calendar',
    months: Array.from({ length: 12 }, (_, i) => ({ name: `Month ${i + 1}`, days: 30 })),
    weekdays: ['Firstday', 'Seconday', 'Thirday', 'Fourthday', 'Fifthday', 'Sixthday', 'Seventhday'],
    weekMode: 'continuous',
    weekdayOffset: 0,
    leapRule: 'none',
    yearSuffix: '',
    start: 0
  }
  cal.start = dateToMinutes(cal, 1, 0, 1, 8 * 60)
  return cal
}

export const CALENDAR_PRESETS = { harptos, gregorian, custom: customCalendar } as const

/** Cleans a stored/edited calendar so the maths can't break (no empty calendars, no negative days). */
export function normalizeCalendar(raw: CalendarConfig | null | undefined): CalendarConfig {
  if (!raw || !Array.isArray(raw.months) || raw.months.length === 0) return harptos()
  const months = raw.months
    .map((m) => ({
      name: String(m.name ?? '').trim() || 'Month',
      days: Math.max(0, Math.min(1000, Math.floor(Number(m.days) || 0))),
      ...(m.leapDays ? { leapDays: Math.max(0, Math.min(100, Math.floor(Number(m.leapDays) || 0))) } : {}),
      ...(m.intercalary ? { intercalary: true } : {})
    }))
    .slice(0, 60)
  if (months.every((m) => m.days === 0)) months[0]!.days = 1
  return {
    preset: raw.preset === 'harptos' || raw.preset === 'gregorian' ? raw.preset : 'custom',
    name: String(raw.name ?? '').trim() || 'Calendar',
    months,
    weekdays: (Array.isArray(raw.weekdays) ? raw.weekdays : []).map((w) => String(w).trim()).filter(Boolean).slice(0, 30),
    weekMode: raw.weekMode === 'perMonth' ? 'perMonth' : 'continuous',
    weekdayOffset: Math.max(0, Math.floor(Number(raw.weekdayOffset) || 0)),
    leapRule: (LEAP_RULES as readonly string[]).includes(raw.leapRule) ? raw.leapRule : 'none',
    yearSuffix: String(raw.yearSuffix ?? '').slice(0, 20),
    start: Math.max(0, Math.floor(Number(raw.start) || 0)),
    ...dayOffsetOf(raw.dayOffset)
  }
}

function dayOffsetOf(v: unknown): { dayOffset?: number } {
  const n = Math.round(Number(v))
  return Number.isFinite(n) && n !== 0 && Math.abs(n) <= 100_000_000 ? { dayOffset: n } : {}
}

/** Does a yearly event on (monthIndex, day) fall on this date? */
export function sameDayOfYear(a: { monthIndex: number; day: number }, b: { monthIndex: number; day: number }): boolean {
  return a.monthIndex === b.monthIndex && a.day === b.day
}

/** The calendar without a campaign's day offset (what the world, or a campaign's own calendar, stores). */
export function withoutDayOffset(cal: CalendarConfig): CalendarConfig {
  const { dayOffset: _offset, ...rest } = cal
  return rest
}

/** A campaign's day offset (`campaigns.day_offset`), cleaned. */
export function cleanDayOffset(v: unknown): number {
  return dayOffsetOf(v).dayOffset ?? 0
}

/**
 * The calendar a campaign reads its dates in: its own calendar if it keeps one, else the world's
 * (null = Calendar of Harptos), with the campaign's day offset (its own today).
 */
export function campaignCalendar(world: CalendarConfig | null | undefined, own: CalendarConfig | null | undefined, dayOffset: number): CalendarConfig {
  const base = withoutDayOffset(normalizeCalendar(own ?? world ?? null))
  const offset = cleanDayOffset(dayOffset)
  return offset ? { ...base, dayOffset: offset } : base
}

/** Do two calendars read dates the same way (day offsets aside)? */
export function sameCalendar(a: CalendarConfig | null | undefined, b: CalendarConfig | null | undefined): boolean {
  return JSON.stringify(withoutDayOffset(normalizeCalendar(a ?? null))) === JSON.stringify(withoutDayOffset(normalizeCalendar(b ?? null)))
}
