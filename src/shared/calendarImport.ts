/**
 * Calendars from files: a RealmForge calendar (in a bundle's `calendar`, or a JSON file of its
 * own), a Fantasy-Calendar export and a Simple Calendar (Foundry VTT) export. Everything becomes
 * a `CalendarConfig`, plus the date it is "now" in the file and the events it holds. Parts
 * RealmForge doesn't model (moons, seasons, days that aren't 24 hours…) are left out with a warning.
 */
import { dateToDay, dateToMinutes, LEAP_RULES, normalizeCalendar, type CalendarConfig, type CalendarMonth, type LeapRule } from './calendar'
import type { BundleEvent } from './importBundle'

/** A date in the calendar it belongs to (month index 0-based, day 1-based). */
export interface CalendarToday {
  year: number
  monthIndex: number
  day: number
  /** Minutes since midnight, when the file gives a time. */
  minuteOfDay: number | null
}

/** A bundle's calendar: it replaces the open campaign's calendar when imported. */
export interface BundleCalendar {
  calendar: CalendarConfig
  /** Today's date in this calendar: importing renames the campaign's today to it (no time passes). */
  today: CalendarToday | null
  /**
   * `world` (default): the world calendar every campaign follows (the open campaign follows it too);
   * `campaign`: only the open campaign's own calendar.
   */
  scope?: 'world' | 'campaign'
}

export type CalendarSource = 'realmforge' | 'fantasy-calendar' | 'simple-calendar' | 'document'

export const CALENDAR_SOURCE_LABEL: Record<CalendarSource, string> = {
  realmforge: 'RealmForge calendar',
  'fantasy-calendar': 'Fantasy-Calendar export',
  'simple-calendar': 'Simple Calendar (Foundry VTT) export',
  document: 'calendar in a document'
}

export interface CalendarRead extends BundleCalendar {
  source: CalendarSource
  /** Events and holidays the file holds (month names in the new calendar). */
  events: BundleEvent[]
  warnings: string[]
}

type Obj = Record<string, unknown>
const isObj = (v: unknown): v is Obj => typeof v === 'object' && v !== null && !Array.isArray(v)
const arr = (v: unknown): unknown[] => (Array.isArray(v) ? v : [])
const text = (v: unknown, max = 200): string => (typeof v === 'string' ? v.trim().slice(0, max) : typeof v === 'number' && Number.isFinite(v) ? String(v) : '')
const int = (v: unknown, fallback: number): number => {
  const n = typeof v === 'string' ? Number(v.trim()) : Number(v)
  return Number.isFinite(n) ? Math.round(n) : fallback
}
const truthy = (v: unknown) => v === true || v === 1 || (typeof v === 'string' && /^(?:true|yes|y|1|on)$/i.test(v.trim()))
const ENTITIES: Record<string, string> = { nbsp: ' ', amp: '&', lt: '<', gt: '>', quot: '"', '#39': "'" }
/**
 * An event description written in HTML → plain text: tags are removed until none are left ("<<b>script>"
 * leaves no "<script" behind), stray angle brackets go, then entities are decoded in one pass (so "&amp;lt;"
 * stays "&lt;").
 */
function stripHtml(s: string): string {
  let out = s.replace(/<br\s*\/?>|<\/p>/gi, '\n')
  for (let prev = ''; prev !== out; ) {
    prev = out
    out = out.replace(/<[^<>]*>/g, '')
  }
  return out
    .replace(/[<>]/g, '')
    .replace(/&(nbsp|amp|lt|gt|quot|#39);/g, (_, e: string) => ENTITIES[e] ?? '')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
}

/* --------------------------------- detection -------------------------------- */

export const isFantasyCalendar = (raw: unknown): raw is Obj =>
  isObj(raw) && isObj(raw.static_data) && isObj(raw.static_data.year_data) && Array.isArray(raw.static_data.year_data.timespans)

/** The calendar object inside a Simple Calendar export (v2: `calendars[0]`; v1: the settings themselves). */
function simpleCalendarOf(raw: unknown): Obj | null {
  if (!isObj(raw)) return null
  const one = Array.isArray(raw.calendars) ? raw.calendars.find(isObj) : raw
  if (!one) return null
  const months = arr(one.months ?? one.monthSettings)
  return months.some((m) => isObj(m) && 'numberOfDays' in m) ? one : null
}

export const isSimpleCalendar = (raw: unknown): boolean => simpleCalendarOf(raw) !== null

const BUNDLE_KEYS = ['wiki', 'creatures', 'quests', 'tables', 'maps', 'characters', 'encounters', 'handouts', 'houseRules', 'overlays']

/** A RealmForge calendar on its own: `{ months: [...], weekdays, … }` (or `{ calendar: {...} }` with nothing else). */
function nativeCalendarOf(raw: unknown): Obj | null {
  if (!isObj(raw)) return null
  if (BUNDLE_KEYS.some((k) => Array.isArray(raw[k]) && (raw[k] as unknown[]).length)) return null
  if (isObj(raw.calendar)) return raw.calendar
  const months = arr(raw.months)
  const monthLike = months.length > 0 && months.every((m) => typeof m === 'string' || (isObj(m) && typeof m.name === 'string'))
  const calendarish = 'weekdays' in raw || 'leapRule' in raw || 'yearSuffix' in raw || raw.format === 'realmforge.calendar' || months.some((m) => isObj(m) && 'days' in m)
  return monthLike && calendarish ? raw : null
}

/** Is this JSON a calendar (any supported format), rather than a bundle? */
export function isCalendarFile(raw: unknown): boolean {
  return isFantasyCalendar(raw) || isSimpleCalendar(raw) || nativeCalendarOf(raw) !== null
}

/** Reads any supported calendar JSON (a bundle's `calendar` value, or a whole file). */
export function readCalendar(raw: unknown): CalendarRead | null {
  if (isFantasyCalendar(raw)) return readFantasyCalendar(raw)
  const simple = simpleCalendarOf(raw)
  if (simple) return readSimpleCalendar(simple, raw as Obj)
  const native = nativeCalendarOf(raw) ?? (isObj(raw) && Array.isArray(raw.months) ? raw : null)
  return native ? readNativeCalendar(native) : null
}

/* ------------------------------ shared helpers ------------------------------ */

/** Leap rule from a stated interval: "4", "every 4 years", Fantasy-Calendar's "400,!100,4". */
export function leapRuleFrom(v: unknown): { rule: LeapRule; exact: boolean } {
  if (typeof v === 'string' && (LEAP_RULES as readonly string[]).includes(v)) return { rule: v as LeapRule, exact: true }
  const s = String(v ?? '').toLowerCase()
  if (!s.trim() || /^(?:0|none|no|never|false)$/.test(s.trim())) return { rule: 'none', exact: true }
  if (/gregorian/.test(s) || (/400/.test(s) && /100/.test(s) && /\b4\b/.test(s))) return { rule: 'gregorian', exact: true }
  const n = /(\d+)/.exec(s)
  if (n && Number(n[1]) === 4 && !/,/.test(s)) return { rule: 'every4', exact: true }
  return { rule: n ? 'every4' : 'none', exact: false }
}

function finish(cal: CalendarConfig, today: CalendarToday | null): CalendarConfig {
  const out = normalizeCalendar(cal)
  out.preset = 'custom'
  if (today) out.start = dateToMinutes(out, today.year, today.monthIndex, today.day, today.minuteOfDay ?? 8 * 60)
  else if (!cal.start) out.start = dateToMinutes(out, 1, 0, 1, 8 * 60)
  return out
}

/** A date checked against the calendar (null when it isn't in it). */
function checkToday(cal: CalendarConfig, year: number, monthIndex: number, day: number, minuteOfDay: number | null): CalendarToday | null {
  const m = cal.months[monthIndex]
  if (!m || !(year >= 0) || !(day >= 1) || day > Math.max(1, m.days + (m.leapDays ?? 0))) return null
  return { year, monthIndex, day, minuteOfDay: minuteOfDay !== null && minuteOfDay >= 0 && minuteOfDay < 1440 ? minuteOfDay : null }
}

/** A bundle event's month: the month's name if no other month has it, else its number. */
function monthRef(cal: CalendarConfig, monthIndex: number): string {
  const name = cal.months[monthIndex]?.name ?? ''
  return name && cal.months.filter((m) => m.name.toLowerCase() === name.toLowerCase()).length === 1 ? name : String(monthIndex + 1)
}

function weekdayIndex(weekdays: string[], v: unknown): number | null {
  if (typeof v === 'number' || /^\s*\d+\s*$/.test(String(v ?? ''))) {
    const n = int(v, -1)
    return n >= 1 && n <= weekdays.length ? n - 1 : null
  }
  const s = text(v).toLowerCase()
  if (!s) return null
  const i = weekdays.findIndex((w) => w.toLowerCase() === s || w.toLowerCase().startsWith(s))
  return i >= 0 ? i : null
}

/** weekdayOffset that puts `weekday` on the first day of `year`. */
function offsetFor(cal: CalendarConfig, year: number, weekday: number): number {
  const wl = cal.weekdays.length
  if (!wl) return 0
  const day = dateToDay({ ...cal, dayOffset: 0 }, year, 0, 1)
  return (((weekday - day) % wl) + wl) % wl
}

/* --------------------------------- RealmForge -------------------------------- */

/** Null when it has no months (there is no calendar to use then). */
function readNativeCalendar(raw: Obj): CalendarRead | null {
  const warnings: string[] = []
  const months: CalendarMonth[] = []
  for (const m of arr(raw.months)) {
    if (typeof m === 'string') {
      // "Hammer (30)" / "Hammer: 30 days" / "Hammer"
      const hit = /^(.+?)\s*(?:[(:,–—-]\s*)?(\d{1,3})?\s*(?:days?)?\)?\s*$/i.exec(m.trim())
      if (hit?.[1]) months.push({ name: hit[1].trim(), days: hit[2] ? Number(hit[2]) : 30 })
      continue
    }
    if (!isObj(m)) continue
    const name = text(m.name, 60)
    if (!name) continue
    const days = int(m.days ?? m.length ?? m.numberOfDays, 30)
    const leap = int(m.leapDays ?? m.leap, 0)
    months.push({
      name,
      days: Math.max(0, days),
      ...(leap > 0 ? { leapDays: leap } : {}),
      ...(truthy(m.intercalary ?? m.festival ?? m.holiday) ? { intercalary: true } : {})
    })
  }
  const weekdays = arr(raw.weekdays ?? raw.weekDays ?? raw.days).map((w) => text(isObj(w) ? w.name : w, 40)).filter(Boolean)
  const leap = leapRuleFrom(raw.leapRule ?? raw.leapYears ?? raw.leapYear)
  if (!leap.exact) warnings.push(`Leap years: “${text(raw.leapRule ?? raw.leapYears ?? raw.leapYear)}” was read as every 4 years; check it on the Calendar page.`)
  const perMonth = raw.weekMode === 'perMonth' || truthy(raw.perMonthWeeks ?? raw.weeksRestartEachMonth)
  const cal: CalendarConfig = {
    preset: 'custom',
    name: text(raw.name ?? raw.title, 80) || 'Imported calendar',
    months,
    weekdays,
    weekMode: perMonth ? 'perMonth' : 'continuous',
    weekdayOffset: Math.max(0, int(raw.weekdayOffset, 0)),
    leapRule: leap.rule,
    yearSuffix: text(raw.yearSuffix ?? raw.era ?? raw.yearAbbreviation, 20),
    start: Math.max(0, int(raw.start, 0))
  }
  let today: CalendarToday | null = null
  const t = raw.today ?? raw.currentDate ?? raw.current
  if (isObj(t)) {
    const year = int(t.year, NaN)
    // A RealmForge bundle's own `today` has a 0-based monthIndex; hand-written files name the month.
    const monthIndex = typeof t.monthIndex === 'number' ? (t.monthIndex >= 0 && t.monthIndex < months.length ? Math.floor(t.monthIndex) : null) : monthIndexOf(cal, t.month)
    const minute =
      typeof t.minuteOfDay === 'number'
        ? Math.floor(t.minuteOfDay)
        : typeof t.time === 'string' && /^\d{1,2}:\d{2}$/.test(t.time.trim())
          ? Number(t.time.split(':')[0]) * 60 + Number(t.time.split(':')[1])
          : null
    if (monthIndex !== null) today = checkToday(cal, year, monthIndex, int(t.day, NaN), minute)
    if (!today) warnings.push('Today’s date in the calendar was left out: it isn’t a date in this calendar.')
  }
  const first = raw.firstWeekday ?? raw.firstDayOfYear1
  if (first !== undefined && cal.weekMode === 'continuous') {
    const wd = weekdayIndex(weekdays, first)
    if (wd !== null) cal.weekdayOffset = offsetFor(cal, 1, wd)
  }
  if (!months.length) return null
  return { source: 'realmforge', calendar: finish(cal, today), today, events: [], warnings }
}

/** Month index from a name (or unambiguous prefix) or a 1-based number. */
export function monthIndexOf(cal: CalendarConfig, v: unknown): number | null {
  if (typeof v === 'number' || /^\s*\d{1,2}\s*$/.test(String(v ?? ''))) {
    const n = int(v, 0) - 1
    return n >= 0 && n < cal.months.length ? n : null
  }
  const s = text(v, 60).toLowerCase()
  if (!s) return null
  const exact = cal.months.findIndex((m) => m.name.toLowerCase() === s)
  if (exact >= 0) return exact
  const starts = cal.months.map((m, i) => [m.name.toLowerCase(), i] as const).filter(([n]) => n.startsWith(s))
  return starts.length === 1 ? starts[0]![1] : null
}

/* ------------------------------ Fantasy-Calendar ----------------------------- */

function readFantasyCalendar(raw: Obj): CalendarRead {
  const warnings: string[] = []
  const stat = raw.static_data as Obj
  const yd = stat.year_data as Obj
  const months: CalendarMonth[] = []
  /** Fantasy-Calendar timespan index → month index here. */
  const indexOf = new Map<number, number>()
  let skippedWeeks = 0
  let rareMonths = 0
  arr(yd.timespans).forEach((t, i) => {
    if (!isObj(t)) return
    const name = text(t.name, 60) || `Month ${i + 1}`
    const length = Math.max(0, int(t.length, 30))
    const interval = Math.max(1, int(t.interval, 1))
    indexOf.set(i, months.length)
    if (Array.isArray(t.week) && t.week.length) skippedWeeks++
    const intercalary = t.type === 'intercalary'
    if (interval === 4) months.push({ name, days: 0, leapDays: length, ...(intercalary ? { intercalary: true } : {}) })
    else {
      if (interval > 1) rareMonths++
      months.push({ name, days: length, ...(intercalary ? { intercalary: true } : {}) })
    }
  })
  if (rareMonths) warnings.push(`${rareMonths} month${rareMonths === 1 ? '' : 's'} that only come every few years are counted every year here.`)
  if (skippedWeeks) warnings.push(`${skippedWeeks} month${skippedWeeks === 1 ? ' has its' : 's have their'} own week; RealmForge uses the same week in every month.`)

  // Leap days: each adds a day to its month, or (an intercalary leap day) a festival day after it.
  const rules: LeapRule[] = []
  let inexact = 0
  const inserted: { after: number; month: CalendarMonth }[] = []
  for (const l of arr(yd.leap_days)) {
    if (!isObj(l)) continue
    const target = indexOf.get(int(l.timespan, 0))
    if (target === undefined) continue
    const rule = leapRuleFrom(l.interval)
    rules.push(rule.rule)
    if (!rule.exact) inexact++
    if (truthy(l.intercalary)) inserted.push({ after: target, month: { name: text(l.name, 60) || 'Leap day', days: 0, leapDays: 1, intercalary: true } })
    else months[target]!.leapDays = (months[target]!.leapDays ?? 0) + 1
  }
  for (const ins of inserted.sort((a, b) => b.after - a.after)) {
    months.splice(ins.after + 1, 0, ins.month)
    for (const [k, v] of indexOf) if (v > ins.after) indexOf.set(k, v + 1)
  }
  const hasLeapMonths = months.some((m) => m.days === 0 && (m.leapDays ?? 0) > 0)
  let leapRule: LeapRule = rules[0] ?? (hasLeapMonths ? 'every4' : 'none')
  if (new Set(rules).size > 1) {
    leapRule = rules.includes('gregorian') ? 'gregorian' : 'every4'
    warnings.push('The leap days follow different rules; they all use one rule here. Check them on the Calendar page.')
  } else if (inexact) warnings.push('A leap year rule RealmForge doesn’t have was read as every 4 years; check it on the Calendar page.')

  const weekdays = arr(yd.global_week).map((w) => text(w, 40)).filter(Boolean)
  const cal: CalendarConfig = {
    preset: 'custom',
    name: text(raw.name, 80) || 'Imported calendar',
    months,
    weekdays,
    weekMode: yd.overflow === false ? 'perMonth' : 'continuous',
    weekdayOffset: 0,
    leapRule,
    yearSuffix: '',
    start: 0
  }
  const settings = isObj(stat.settings) ? stat.settings : {}
  const firstYear = truthy(settings.year_zero_exists) ? 0 : 1
  const firstDay = int(yd.first_day, 1)
  if (cal.weekMode === 'continuous' && firstDay >= 1 && firstDay <= weekdays.length) cal.weekdayOffset = offsetFor(cal, firstYear, firstDay - 1)

  const clock = isObj(stat.clock) ? stat.clock : {}
  if ((clock.hours !== undefined && int(clock.hours, 24) !== 24) || (clock.minutes !== undefined && int(clock.minutes, 60) !== 60))
    warnings.push(`Days here have 24 hours of 60 minutes (the file has ${int(clock.hours, 24)} hours of ${int(clock.minutes, 60)} minutes).`)
  const moons = arr(stat.moons).length
  if (moons) warnings.push(`${moons} moon${moons === 1 ? ' isn’t' : 's aren’t'} tracked: RealmForge calendars have no moons yet.`)
  const eras = arr(stat.eras).filter(isObj)
  const era = eras.length === 1 ? text(eras[0]!.abbreviation ?? eras[0]!.name, 20) : ''
  if (era && era.length <= 8) cal.yearSuffix = era

  let today: CalendarToday | null = null
  const dyn = isObj(raw.dynamic_data) ? raw.dynamic_data : null
  if (dyn) {
    const monthIndex = indexOf.get(int(dyn.timespan, 0))
    const minute = dyn.hour !== undefined ? int(dyn.hour, 0) * 60 + int(dyn.minute, 0) : null
    if (monthIndex !== undefined) today = checkToday(cal, int(dyn.year, NaN), monthIndex, int(dyn.day, NaN), minute)
    if (!today) warnings.push('The file’s current date was left out: it isn’t a date RealmForge can show (years before 0?).')
  }

  // Events: one-off dates and yearly "month and day" repeats; other repeat rules are left out.
  const events: BundleEvent[] = []
  let skipped = 0
  const eventData = isObj(stat.event_data) ? stat.event_data : {}
  for (const e of [...arr(raw.events), ...arr(eventData.events)]) {
    if (!isObj(e)) continue
    const title = text(e.name ?? e.title, 200)
    const data = isObj(e.data) ? e.data : {}
    const notes = stripHtml(text(e.description, 4000))
    const date = arr(data.date)
    const conditions = arr(data.conditions)
    const cond = (kind: string) => {
      const c = conditions.find((x) => Array.isArray(x) && x[0] === kind && String(x[1]) === '0')
      return Array.isArray(c) && Array.isArray(c[2]) ? int(c[2][0], NaN) : NaN
    }
    let ev: BundleEvent | null = null
    if (date.length === 3 && conditions.length <= 5) {
      const m = indexOf.get(int(date[1], -1))
      if (m !== undefined) ev = { title, year: int(date[0], NaN) >= 0 ? int(date[0], 0) : null, month: monthRef(cal, m), day: int(date[2], 0), yearly: false, notes }
    } else {
      const month = cond('Month')
      const day = cond('Day')
      const year = cond('Year')
      const plain = conditions.every((x) => Array.isArray(x) && (x[0] === 'Month' || x[0] === 'Day' || x[0] === 'Year' || x[0] === '&&'))
      const m = indexOf.get(month)
      if (plain && m !== undefined && day >= 1) ev = { title, year: Number.isFinite(year) ? year : null, month: monthRef(cal, m), day, yearly: !Number.isFinite(year), notes }
    }
    if (ev && title && ev.day >= 1) events.push(ev)
    else skipped++
  }
  if (skipped) warnings.push(`${skipped} event${skipped === 1 ? '' : 's'} with a repeat rule RealmForge doesn’t have ${skipped === 1 ? 'was' : 'were'} left out.`)
  return { source: 'fantasy-calendar', calendar: finish(cal, today), today, events, warnings }
}

/* ------------------------------- Simple Calendar ------------------------------ */

function readSimpleCalendar(one: Obj, whole: Obj): CalendarRead {
  const warnings: string[] = []
  const months: CalendarMonth[] = []
  for (const m of arr(one.months ?? one.monthSettings)) {
    if (!isObj(m)) continue
    const name = text(m.name, 60) || `Month ${months.length + 1}`
    const days = Math.max(0, int(m.numberOfDays, 30))
    const leap = Math.max(0, int(m.numberOfLeapYearDays, days) - days)
    months.push({ name, days, ...(leap ? { leapDays: leap } : {}), ...(truthy(m.intercalary) ? { intercalary: true } : {}) })
  }
  const weekdays = arr(one.weekdays ?? one.weekdaySettings)
    .map((w) => text(isObj(w) ? w.name : w, 40))
    .filter(Boolean)
  const leapSettings = isObj(one.leapYear) ? one.leapYear : isObj(one.leapYearSettings) ? one.leapYearSettings : {}
  let leapRule: LeapRule = 'none'
  const rule = text(leapSettings.rule ?? one.leapYearRule).toLowerCase()
  if (rule === 'gregorian') leapRule = 'gregorian'
  else if (rule === 'custom') {
    const mod = int(leapSettings.customMod, 0)
    leapRule = mod > 0 ? 'every4' : 'none'
    if (mod > 0 && mod !== 4) warnings.push(`Leap years every ${mod} years were read as every 4 years; RealmForge has no other interval yet.`)
  }
  const year = isObj(one.year) ? one.year : isObj(one.yearSettings) ? one.yearSettings : {}
  const name = text(one.name, 80)
  const cal: CalendarConfig = {
    preset: 'custom',
    name: name && name.toLowerCase() !== 'default' ? name : 'Imported calendar',
    months,
    weekdays,
    weekMode: 'continuous',
    weekdayOffset: 0,
    leapRule,
    yearSuffix: text(year.postfix, 20),
    start: 0
  }
  const firstWeekday = int(year.firstWeekday, -1)
  if (firstWeekday >= 0 && firstWeekday < weekdays.length) cal.weekdayOffset = offsetFor(cal, 0, firstWeekday)
  const time = isObj(one.time) ? one.time : isObj(one.timeSettings) ? one.timeSettings : {}
  if ((time.hoursInDay !== undefined && int(time.hoursInDay, 24) !== 24) || (time.minutesInHour !== undefined && int(time.minutesInHour, 60) !== 60))
    warnings.push(`Days here have 24 hours of 60 minutes (the file has ${int(time.hoursInDay, 24)} hours of ${int(time.minutesInHour, 60)} minutes).`)
  const moons = arr(one.moons ?? one.moonSettings).length
  if (moons) warnings.push(`${moons} moon${moons === 1 ? ' isn’t' : 's aren’t'} tracked: RealmForge calendars have no moons yet.`)
  const notes = isObj(whole.notes) ? Object.values(whole.notes).reduce<number>((n, v) => n + arr(v).length, 0) : 0
  if (notes) warnings.push(`${notes} note${notes === 1 ? ' was' : 's were'} left out; add the ones you need as calendar events.`)

  let today: CalendarToday | null = null
  const cur = isObj(one.currentDate) ? one.currentDate : null
  if (cur) {
    const seconds = int(cur.seconds, -1)
    today = checkToday(cal, int(cur.year, NaN), int(cur.month, -1), int(cur.day, -1) + 1, seconds >= 0 ? Math.floor(seconds / 60) : null)
    if (!today) warnings.push('The file’s current date was left out: it isn’t a date RealmForge can show.')
  }
  return { source: 'simple-calendar', calendar: finish(cal, today), today, events: [], warnings }
}

/** The calendar part of a bundle (`calendar: { …, today }` or any supported calendar export). */
export function normalizeBundleCalendar(raw: unknown): { calendar: BundleCalendar | null; events: BundleEvent[]; warnings: string[] } {
  if (raw === undefined || raw === null) return { calendar: null, events: [], warnings: [] }
  // The bundle's own shape: { calendar: CalendarConfig, today }.
  const own = isObj(raw) && isObj(raw.calendar) && Array.isArray(raw.calendar.months) ? { ...raw.calendar, today: raw.today ?? raw.calendar.today } : raw
  const read = readCalendar(own)
  if (!read || !read.calendar.months.length) return { calendar: null, events: [], warnings: ['The calendar was left out: it has no months.'] }
  const scope = isObj(raw) && (raw.scope === 'campaign' || raw.for === 'campaign') ? 'campaign' : undefined
  return { calendar: { calendar: read.calendar, today: read.today, ...(scope ? { scope } : {}) }, events: read.events, warnings: read.warnings }
}

/** One line about a calendar: "12 months · 7-day week · leap years every 4 years". */
export function calendarSummary(cal: CalendarConfig): string {
  const months = cal.months.filter((m) => !m.intercalary && m.days > 0).length
  const fest = cal.months.length - months
  const year = cal.months.reduce((s, m) => s + m.days, 0)
  return [
    `${months} month${months === 1 ? '' : 's'}`,
    fest && `${fest} festival day${fest === 1 ? '' : 's'}`,
    `${year} days a year`,
    cal.weekdays.length ? `${cal.weekdays.length}-day week` : 'no weekdays',
    cal.leapRule === 'none' ? 'no leap years' : cal.leapRule === 'every4' ? 'leap years every 4 years' : 'Gregorian leap years'
  ]
    .filter(Boolean)
    .join(' · ')
}
