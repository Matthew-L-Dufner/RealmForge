import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import Database from 'better-sqlite3'
import { drizzle } from 'drizzle-orm/better-sqlite3'
import { afterEach, describe, expect, it } from 'vitest'
import type { WorldDb } from '../src/main/db/client'
import { runMigrations } from '../src/main/db/migrate'
import * as repo from '../src/main/db/repo'
import * as schema from '../src/main/db/schema'
import { applyBundle, importedCalendar } from '../src/main/services/bundleImporter'
import { readImportFile } from '../src/main/services/importFiles'
import { calendarFromBlocks, isCalendarDocument, splitCalendarSections } from '../src/renderer/lib/calendarText'
import { analyzeDocument } from '../src/renderer/lib/docAnalyzer'
import { fromReview, reviewSummary, toReview } from '../src/renderer/lib/importReview'
import { notesToBundle } from '../src/renderer/lib/notesImport'
import {
  customCalendar,
  dateToDay,
  dateToMinutes,
  dayToDate,
  harptos,
  MINUTES_PER_DAY,
  minutesToDate,
  normalizeCalendar,
  redateCalendar,
  withWeekdayAt,
  type CalendarConfig
} from '../src/shared/calendar'
import { calendarSummary, isCalendarFile, leapRuleFrom, readCalendar } from '../src/shared/calendarImport'
import { markdownToDocBlocks } from '../src/shared/docText'
import { mergeBundles, normalizeBundle } from '../src/shared/importBundle'

/* All calendars here are made up for the tests. */

const velmoran = (): CalendarConfig => ({
  ...customCalendar(),
  name: 'Velmoran Reckoning',
  months: [
    { name: 'Frostmoon', days: 30 },
    { name: 'Thawmoon', days: 30 },
    { name: 'Lanternfast', days: 1, intercalary: true },
    { name: 'Seedmoon', days: 30, leapDays: 1 }
  ],
  weekdays: ['Moonday', 'Tirsday', 'Wendday', 'Thorday', 'Freyday'],
  weekMode: 'continuous',
  weekdayOffset: 0,
  leapRule: 'every4',
  yearSuffix: 'AC',
  start: 0
})

describe('re-dating a calendar', () => {
  it('dayOffset shifts dates both ways without moving time', () => {
    const cal = { ...velmoran(), dayOffset: 40 }
    for (const abs of [0, 1, 59, 400, 9999]) {
      const d = dayToDate(cal, abs)
      expect(dateToDay(cal, d.year, d.monthIndex, d.day)).toBe(abs)
    }
    expect(dayToDate(cal, 0)).toMatchObject(dayToDate(velmoran(), 40))
  })

  it('redateCalendar gives the campaign clock the date asked for, and keeps the time of day', () => {
    const cal = velmoran()
    const minutes = dateToMinutes(cal, 12, 1, 5, 14 * 60 + 30)
    const next = redateCalendar(cal, minutes, 1024, 3, 20)
    const now = minutesToDate(next, minutes)
    expect(now).toMatchObject({ year: 1024, monthIndex: 3, day: 20, minuteOfDay: 14 * 60 + 30 })
    // A day later is still a day later.
    expect(minutesToDate(next, minutes + MINUTES_PER_DAY)).toMatchObject({ year: 1024, monthIndex: 3, day: 21 })
    // Re-dating to the date it already shows drops the offset.
    const back = redateCalendar(next, minutes, 12, 1, 5)
    expect(back.dayOffset).toBeUndefined()
  })

  it('withWeekdayAt puts today on the chosen weekday', () => {
    const cal = velmoran()
    const minutes = dateToMinutes(cal, 3, 0, 9, 600)
    for (let wd = 0; wd < cal.weekdays.length; wd++) expect(minutesToDate(withWeekdayAt(cal, minutes, wd), minutes).weekday).toBe(wd)
  })

  it('normalizeCalendar keeps a sane dayOffset and drops nonsense', () => {
    expect(normalizeCalendar({ ...velmoran(), dayOffset: 12 }).dayOffset).toBe(12)
    expect(normalizeCalendar({ ...velmoran(), dayOffset: -12 }).dayOffset).toBe(-12)
    expect(normalizeCalendar({ ...velmoran(), dayOffset: 0 }).dayOffset).toBeUndefined()
    expect(normalizeCalendar({ ...velmoran(), dayOffset: 'x' as unknown as number }).dayOffset).toBeUndefined()
    expect(normalizeCalendar({ ...velmoran(), dayOffset: 1e12 }).dayOffset).toBeUndefined()
  })
})

describe('calendar files', () => {
  it('reads a RealmForge calendar on its own, with today by month name and time', () => {
    const raw = {
      name: 'Isles Count',
      months: [{ name: 'Wavecrest', days: 45 }, { name: 'Saltwind', days: 45, leapDays: 1 }, 'Driftmoon (44)', { name: 'Tidefeast', days: 1, festival: true }],
      weekdays: ['Oarday', 'Netday', 'Sailday'],
      leapRule: 'every4',
      yearSuffix: 'IR',
      today: { year: 310, month: 'Saltwind', day: 12, time: '18:45' }
    }
    expect(isCalendarFile(raw)).toBe(true)
    const r = readCalendar(raw)!
    expect(r.source).toBe('realmforge')
    expect(r.calendar.months).toEqual([
      { name: 'Wavecrest', days: 45 },
      { name: 'Saltwind', days: 45, leapDays: 1 },
      { name: 'Driftmoon', days: 44 },
      { name: 'Tidefeast', days: 1, intercalary: true }
    ])
    expect(r.calendar.leapRule).toBe('every4')
    expect(r.today).toEqual({ year: 310, monthIndex: 1, day: 12, minuteOfDay: 18 * 60 + 45 })
    expect(minutesToDate(r.calendar, r.calendar.start)).toMatchObject({ year: 310, monthIndex: 1, day: 12 })
    expect(r.warnings).toEqual([])
  })

  it('reads a Fantasy-Calendar export: months, leap days, week, first day, era, today and events', () => {
    const raw = {
      name: 'Velmoran Reckoning',
      static_data: {
        year_data: {
          first_day: 3,
          overflow: true,
          global_week: ['Moonday', 'Tirsday', 'Wendday', 'Thorday', 'Freyday', 'Starday'],
          timespans: [
            { name: 'Frostmoon', type: 'month', interval: 1, offset: 0, length: 30 },
            { name: 'Thawmoon', type: 'month', interval: 1, offset: 0, length: 30 },
            { name: 'Lanternfast', type: 'intercalary', interval: 1, offset: 0, length: 1 },
            { name: 'Seedmoon', type: 'month', interval: 1, offset: 0, length: 31 }
          ],
          leap_days: [{ name: 'Leap', intercalary: false, timespan: 3, interval: '4', offset: 0 }]
        },
        moons: [{ name: 'Pale' }],
        clock: { enabled: true, hours: 24, minutes: 60 },
        eras: [{ name: 'After Crossing', abbreviation: 'AC' }],
        settings: { year_zero_exists: false },
        event_data: {
          events: [
            { name: 'Founding Day', description: '<p>The city <b>celebrates</b>.</p>', data: { date: [], conditions: [['Month', '0', ['3']], ['&&'], ['Day', '0', ['12']]] } },
            { name: 'The Treaty', description: '', data: { date: [1020, 1, 7], conditions: [['Year', '0', ['1020']], ['&&'], ['Month', '0', ['1']], ['&&'], ['Day', '0', ['7']]] } },
            { name: 'Every full moon', description: '', data: { date: [], conditions: [['Moons', '0', ['0', '2']]] } }
          ]
        }
      },
      dynamic_data: { year: 1024, timespan: 1, day: 3, hour: 9, minute: 15 }
    }
    expect(isCalendarFile(raw)).toBe(true)
    const r = readCalendar(raw)!
    expect(r.source).toBe('fantasy-calendar')
    expect(r.calendar.months).toEqual([
      { name: 'Frostmoon', days: 30 },
      { name: 'Thawmoon', days: 30 },
      { name: 'Lanternfast', days: 1, intercalary: true },
      { name: 'Seedmoon', days: 31, leapDays: 1 }
    ])
    expect(r.calendar.leapRule).toBe('every4')
    expect(r.calendar.yearSuffix).toBe('AC')
    // first_day 3 → year 1 starts on Wendday.
    expect(dayToDate(r.calendar, dateToDay(r.calendar, 1, 0, 1)).weekday).toBe(2)
    expect(r.today).toEqual({ year: 1024, monthIndex: 1, day: 3, minuteOfDay: 9 * 60 + 15 })
    expect(r.events).toEqual([
      { title: 'Founding Day', year: null, month: 'Seedmoon', day: 12, yearly: true, notes: 'The city celebrates.' },
      { title: 'The Treaty', year: 1020, month: 'Thawmoon', day: 7, yearly: false, notes: '' }
    ])
    expect(r.warnings.join(' ')).toMatch(/1 moon/)
    expect(r.warnings.join(' ')).toMatch(/1 event/)
  })

  it('turns HTML event descriptions into plain text', () => {
    const fc = (description: string) => ({
      static_data: {
        year_data: { global_week: ['A', 'B'], timespans: [{ name: 'Wavecrest', length: 20 }] },
        event_data: { events: [{ name: 'Tide Feast', description, data: { date: [1, 0, 4], conditions: [] } }] }
      },
      dynamic_data: { year: 1, timespan: 0, day: 1 }
    })
    const notes = (description: string) => readCalendar(fc(description))!.events[0]!.notes
    expect(notes('<p>Boats &amp; nets</p><p>Line two<br>three</p>')).toBe('Boats & nets\nLine two\nthree')
    // Nested tags leave no tag behind, and stray brackets go.
    expect(notes('<<b>script>alert(1)<</b>/script>')).toBe('alert(1)')
    expect(notes('x <<b>y')).toBe('x y')
    // Entities are decoded once: "&amp;lt;" is the text "&lt;", not "<".
    expect(notes('a &amp;lt; b &lt; c &quot;d&quot; &#39;e&#39;&nbsp;f')).toBe('a &lt; b < c "d" \'e\' f')
  })

  it('reads intercalary leap days as a festival day that comes only in leap years', () => {
    const raw = {
      static_data: {
        year_data: {
          global_week: ['A', 'B'],
          timespans: [
            { name: 'Wavecrest', length: 20 },
            { name: 'Saltwind', length: 20 }
          ],
          leap_days: [{ name: 'Tide Day', intercalary: true, timespan: 0, interval: '400,!100,4' }]
        }
      }
    }
    const r = readCalendar(raw)!
    expect(r.calendar.months.map((m) => m.name)).toEqual(['Wavecrest', 'Tide Day', 'Saltwind'])
    expect(r.calendar.months[1]).toEqual({ name: 'Tide Day', days: 0, leapDays: 1, intercalary: true })
    expect(r.calendar.leapRule).toBe('gregorian')
  })

  it('reads a Simple Calendar export with a 0-based current date', () => {
    const raw = {
      exportVersion: 2,
      calendars: [
        {
          name: 'Isles Count',
          currentDate: { year: 310, month: 2, day: 4, seconds: 3600 * 7 },
          months: [
            { name: 'Wavecrest', numberOfDays: 30, numberOfLeapYearDays: 30, intercalary: false },
            { name: 'Saltwind', numberOfDays: 30, numberOfLeapYearDays: 31, intercalary: false },
            { name: 'Driftmoon', numberOfDays: 30, numberOfLeapYearDays: 30, intercalary: false },
            { name: 'Tidefeast', numberOfDays: 1, numberOfLeapYearDays: 1, intercalary: true }
          ],
          weekdays: [{ name: 'Oarday' }, { name: 'Netday' }, { name: 'Sailday' }],
          leapYear: { rule: 'custom', customMod: 4 },
          year: { postfix: ' IR', firstWeekday: 1 },
          time: { hoursInDay: 24, minutesInHour: 60 },
          moons: []
        }
      ],
      notes: { cal1: [{ title: 'x' }] }
    }
    expect(isCalendarFile(raw)).toBe(true)
    const r = readCalendar(raw)!
    expect(r.source).toBe('simple-calendar')
    expect(r.calendar.months[1]).toEqual({ name: 'Saltwind', days: 30, leapDays: 1 })
    expect(r.calendar.months[3]).toMatchObject({ intercalary: true })
    expect(r.calendar.yearSuffix).toBe('IR')
    expect(r.calendar.leapRule).toBe('every4')
    expect(r.today).toEqual({ year: 310, monthIndex: 2, day: 5, minuteOfDay: 7 * 60 })
    expect(dayToDate(r.calendar, dateToDay(r.calendar, 0, 0, 1)).weekday).toBe(1)
    expect(r.warnings.join(' ')).toMatch(/1 note/)
  })

  it('leap rules from stated intervals', () => {
    expect(leapRuleFrom('every4')).toEqual({ rule: 'every4', exact: true })
    expect(leapRuleFrom('4')).toEqual({ rule: 'every4', exact: true })
    expect(leapRuleFrom('400,!100,4')).toEqual({ rule: 'gregorian', exact: true })
    expect(leapRuleFrom('')).toEqual({ rule: 'none', exact: true })
    expect(leapRuleFrom('5')).toEqual({ rule: 'every4', exact: false })
  })

  it('is not fooled by bundles with months in them', () => {
    expect(isCalendarFile({ wiki: [{ title: 'Frostmoon' }], months: ['a', 'b'] })).toBe(false)
    expect(isCalendarFile({ months: ['a', 'b'] })).toBe(false)
    expect(isCalendarFile({ months: ['a', 'b'], weekdays: ['x'] })).toBe(true)
  })

  it('reads a calendar JSON file as a bundle with the calendar and its events', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'rf-cal-file-'))
    try {
      const file = path.join(dir, 'isles.json')
      fs.writeFileSync(file, JSON.stringify({ name: 'Isles Count', months: [{ name: 'Wavecrest', days: 40 }, { name: 'Saltwind', days: 40 }], weekdays: ['Oarday', 'Netday'] }))
      const read = readImportFile(file)
      expect(read.kind).toBe('bundle')
      if (read.kind !== 'bundle') return
      expect(read.bundle.calendar?.calendar.name).toBe('Isles Count')
      expect(read.warnings.join(' ')).toMatch(/RealmForge calendar/)
    } finally {
      fs.rmSync(dir, { recursive: true, force: true })
    }
  })
})

describe('calendars in documents', () => {
  const listDoc = `# The Velmoran Reckoning

The year has twelve months of thirty days, plus a festival day.

## Months of the Year
1. Frostmoon (30 days) - deep winter
2. Thawmoon (30 days)
3. Seedmoon (30 days)
4. Lanternfast (1 day, festival between months)
5. Rainmoon: 30 days
6. Bloomtide — 31 days (32 in leap years)

## Days of the Week
Days of the week: Moonday, Tirsday, Wendday, Thorday, Freyday, Starday, Sunday

Leap years come every fourth year.

The current date is the 3rd of Thawmoon, 1024 AC.

## Holidays
- Founding Day: 12th of Seedmoon. The city celebrates its founding.
- Lantern Night (Bloomtide 20) — lanterns float on the river.
`

  it('reads months, festival days, leap days, the week, today and holidays from a list', () => {
    const r = calendarFromBlocks(markdownToDocBlocks(listDoc))!
    expect(r.source).toBe('document')
    // A leading article is dropped from the name.
    expect(r.calendar.name).toBe('Velmoran Reckoning')
    expect(r.calendar.months).toEqual([
      { name: 'Frostmoon', days: 30 },
      { name: 'Thawmoon', days: 30 },
      { name: 'Seedmoon', days: 30 },
      { name: 'Lanternfast', days: 1, intercalary: true },
      { name: 'Rainmoon', days: 30 },
      { name: 'Bloomtide', days: 31, leapDays: 1 }
    ])
    expect(r.calendar.weekdays).toHaveLength(7)
    expect(r.calendar.leapRule).toBe('every4')
    expect(r.calendar.yearSuffix).toBe('AC')
    expect(r.today).toMatchObject({ year: 1024, monthIndex: 1, day: 3 })
    expect(r.events.map((e) => [e.title, e.month, e.day, e.yearly])).toEqual([
      ['Founding Day', 'Seedmoon', 12, true],
      ['Lantern Night', 'Bloomtide', 20, true]
    ])
  })

  it('reads a month table and weeks that restart each month', () => {
    const r = calendarFromBlocks(
      markdownToDocBlocks(`# Calendar
| # | Month | Days | Season |
|---|---|---|---|
| 1 | Hammerfall | 28 | Winter |
| 2 | Iceweald | 28 | Winter |
| 3 | Greenmarch | 28 | Spring |

## The Week
- Firstday
- Midday
- Restday
- Marketday

Each month starts a new week.
`)
    )!
    expect(r.calendar.months.map((m) => [m.name, m.days])).toEqual([
      ['Hammerfall', 28],
      ['Iceweald', 28],
      ['Greenmarch', 28]
    ])
    expect(r.calendar.weekdays).toEqual(['Firstday', 'Midday', 'Restday', 'Marketday'])
    expect(r.calendar.weekMode).toBe('perMonth')
  })

  it('reads "N months of M days" with a list of names', () => {
    const r = calendarFromBlocks(markdownToDocBlocks('# Calendar of the Isles\nThere are 4 months of 45 days each.\n- Wavecrest\n- Saltwind\n- Driftmoon\n- Stormtide\n'))!
    expect(r.calendar.months.map((m) => m.days)).toEqual([45, 45, 45, 45])
    expect(r.warnings.join(' ')).toMatch(/week/i)
  })

  it('needs at least two months', () => {
    expect(calendarFromBlocks(markdownToDocBlocks('# Calendar\nWe use the usual one.\n'))).toBeNull()
  })

  it('splits a calendar section out of another document, and the rest is analyzed as before', () => {
    const md = `# Town of Brackwater
Brackwater is a small fishing town on the coast.
## Calendar
1. Firstmonth (40 days)
2. Secondmonth (40 days)
3. Thirdmonth (40 days)
Days of the week: Aday, Bday, Cday, Dday, Eday
## Old Hal
Old Hal is a fisherman who runs the docks.
`
    const blocks = markdownToDocBlocks(md)
    const split = splitCalendarSections(blocks)
    expect(split.calendar?.calendar.months).toHaveLength(3)
    expect(split.rest.some((b) => /Firstmonth/.test(b.text))).toBe(false)
    expect(isCalendarDocument(blocks, 'brackwater.md')).toBe(false)

    const { bundle, notes } = analyzeDocument(blocks, 'brackwater.md')
    expect(bundle.calendar?.calendar.months.map((m) => m.name)).toEqual(['Firstmonth', 'Secondmonth', 'Thirdmonth'])
    expect(notes.some((n) => n.kind === 'calendar')).toBe(true)
    expect(bundle.wiki.some((p) => /Firstmonth/.test(JSON.stringify(p)) && p.type !== 'lore')).toBe(false)
  })

  it('a calendar document becomes the calendar plus a lore page with its text', () => {
    const blocks = markdownToDocBlocks(listDoc)
    expect(isCalendarDocument(blocks, 'reckoning.md')).toBe(true)
    const { bundle } = analyzeDocument(blocks, 'reckoning.md')
    expect(bundle.calendar?.calendar.name).toBe('Velmoran Reckoning')
    expect(bundle.events.map((e) => e.title)).toEqual(['Founding Day', 'Lantern Night'])
    expect(bundle.wiki).toHaveLength(1)
    expect(bundle.wiki[0]).toMatchObject({ type: 'lore', tags: ['calendar'] })
    expect(bundle.creatures).toHaveLength(0)
  })

  it('a calendar note in a notes folder sets the calendar', () => {
    const { bundle } = notesToBundle([{ path: 'World/Calendar.md', text: listDoc }, { path: 'World/Places/Brackwater.md', text: 'A fishing town.' }], 'Vault')
    expect(bundle.calendar?.calendar.months).toHaveLength(6)
    expect(bundle.events.map((e) => e.title)).toContain('Founding Day')
  })
})

describe('calendars in bundles', () => {
  const cal = () => normalizeCalendar({ ...velmoran(), preset: 'custom' })

  it('normalizeBundle reads the calendar and today, and its events', () => {
    const { bundle, warnings } = normalizeBundle({
      format: 'realmforge',
      version: 1,
      calendar: { calendar: { ...cal(), weekdays: ['Moonday', 'Tirsday'] }, today: { year: 1024, monthIndex: 3, day: 9, minuteOfDay: 600 } }
    })
    expect(warnings).toEqual([])
    expect(bundle.calendar?.calendar.name).toBe('Velmoran Reckoning')
    expect(bundle.calendar?.today).toEqual({ year: 1024, monthIndex: 3, day: 9, minuteOfDay: 600 })
  })

  it('accepts a Fantasy-Calendar export as the bundle calendar', () => {
    const { bundle } = normalizeBundle({
      format: 'realmforge',
      version: 1,
      calendar: { static_data: { year_data: { global_week: ['A', 'B'], timespans: [{ name: 'Wavecrest', length: 10 }, { name: 'Saltwind', length: 10 }] } } }
    })
    expect(bundle.calendar?.calendar.months.map((m) => m.name)).toEqual(['Wavecrest', 'Saltwind'])
  })

  it('leaves out a calendar without months, and a later calendar wins when merging', () => {
    const empty = normalizeBundle({ format: 'realmforge', version: 1, calendar: { calendar: { months: [] } } })
    expect(empty.bundle.calendar).toBeNull()
    expect(empty.warnings.join(' ')).toMatch(/no months/)
    const a = normalizeBundle({ format: 'realmforge', version: 1, calendar: { calendar: cal() } }).bundle
    const b = normalizeBundle({ format: 'realmforge', version: 1, calendar: { calendar: { ...cal(), name: 'Isles Count' } } }).bundle
    expect(mergeBundles('x', [a, b]).calendar?.calendar.name).toBe('Isles Count')
  })

  it('importedCalendar renames today for a running clock and sets the start for a new one', () => {
    const imported = { calendar: cal(), today: { year: 1024, monthIndex: 3, day: 9, minuteOfDay: 600 } }
    const running = harptos().start + 5 * MINUTES_PER_DAY + 77
    const next = importedCalendar(imported, running)
    expect(minutesToDate(next, running)).toMatchObject({ year: 1024, monthIndex: 3, day: 9, minuteOfDay: running % MINUTES_PER_DAY })
    const fresh = importedCalendar(imported, null)
    expect(minutesToDate(fresh, fresh.start)).toMatchObject({ year: 1024, monthIndex: 3, day: 9, minuteOfDay: 600 })
    expect(fresh.dayOffset).toBeUndefined()
  })

  it('shows a calendar row in the review that keeps its new name', () => {
    const { bundle } = normalizeBundle({ format: 'realmforge', version: 1, calendar: { calendar: cal(), today: { year: 1024, monthIndex: 0, day: 2, minuteOfDay: null } } })
    const none = new Set<string>()
    const rows = toReview(bundle, [], { wiki: none, creature: none, quest: none, table: none, map: none, calendar: 'Calendar of Harptos' })
    const row = rows.find((r) => r.kind === 'calendar')!
    expect(row.updates).toBe('Calendar of Harptos')
    expect(reviewSummary(row)).toMatch(/today: 2 Frostmoon 1024/)
    const out = fromReview(rows.map((r) => (r === row ? { ...r, name: 'The Old Count' } : r)), 'x')
    expect(out.calendar?.calendar.name).toBe('The Old Count')
    expect(fromReview(rows.map((r) => ({ ...r, include: false })), 'x').calendar ?? null).toBeNull()
  })

  it('calendarSummary', () => {
    expect(calendarSummary(cal())).toMatch(/3 months/)
  })
})

/* ------------------------------ world database ------------------------------ */

interface World {
  dir: string
  sqlite: Database.Database
  db: WorldDb
}
const opened: World[] = []
function makeWorld(name: string): World {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'rf-calendar-'))
  for (const f of ['maps', 'tokens', 'handouts']) fs.mkdirSync(path.join(dir, f))
  const sqlite = new Database(':memory:')
  sqlite.pragma('foreign_keys = ON')
  runMigrations(sqlite)
  const db = drizzle(sqlite, { schema })
  repo.ensureWorldRow(db, name)
  const w = { dir, sqlite, db }
  opened.push(w)
  return w
}
afterEach(() => {
  for (const w of opened.splice(0)) {
    w.sqlite.close()
    fs.rmSync(w.dir, { recursive: true, force: true })
  }
})

describe('importing a calendar into a campaign', () => {
  it('replaces the calendar, keeps the clock, renames today and dates the events in the new calendar', () => {
    const w = makeWorld('Velmora')
    const campaignId = repo.createCampaign(w.db, { name: 'Salt Roads' }).id
    const before = repo.getCampaign(w.db, campaignId)!
    const clock = normalizeCalendar(before.calendar).start + 3 * MINUTES_PER_DAY + 9 * 60
    repo.updateCampaign(w.db, campaignId, { gameTime: clock })
    const existing = repo.createCalendarEvent(w.db, campaignId, { title: 'Old festival', day: Math.floor(clock / MINUTES_PER_DAY) + 2 })

    const { bundle } = normalizeBundle({
      format: 'realmforge',
      version: 1,
      calendar: { calendar: velmoran(), today: { year: 1024, monthIndex: 1, day: 5, minuteOfDay: null } },
      events: [
        { title: 'Founding Day', month: 'Seedmoon', day: 12, yearly: true },
        { title: 'Harbour fair', month: 'Seedmoon', day: 20 }
      ]
    })
    const result = applyBundle(w.db, w.dir, campaignId, bundle)
    expect(result.counts.calendar).toBe(1)
    // The world calendar's yearly events are the world's holidays; the others are the campaign's.
    expect(result.counts.events).toBe(1)
    expect(result.counts.history).toBe(1)
    expect(repo.listHistory(w.db)).toMatchObject([{ kind: 'holiday', title: 'Founding Day', month: 3, day: 12 }])
    expect(normalizeCalendar(repo.getWorldRow(w.db)!.calendar).name).toBe('Velmoran Reckoning')
    expect(result.worldCalendar?.name).toBe('Velmoran Reckoning')

    const after = repo.getCampaign(w.db, campaignId)!
    expect(after.gameTime).toBe(clock)
    const cal = normalizeCalendar(after.calendar)
    expect(cal.name).toBe('Velmoran Reckoning')
    expect(minutesToDate(cal, clock)).toMatchObject({ year: 1024, monthIndex: 1, day: 5, minuteOfDay: clock % MINUTES_PER_DAY })

    const events = repo.listCalendarEvents(w.db, campaignId)
    const fair = events.find((e) => e.title === 'Harbour fair')!
    expect(dayToDate(cal, fair.day)).toMatchObject({ year: 1024, monthIndex: 3, day: 20 })
    // An event that was two days ahead is still two days ahead.
    expect(events.find((e) => e.id === existing.id)!.day - Math.floor(clock / MINUTES_PER_DAY)).toBe(2)
  })

  it('sets the world calendar on the World Hub, and skips a campaign calendar there with a warning', () => {
    const w = makeWorld('Velmora')
    const { bundle } = normalizeBundle({ format: 'realmforge', version: 1, calendar: { calendar: velmoran(), today: { year: 1024, monthIndex: 0, day: 1, minuteOfDay: null } } })
    const result = applyBundle(w.db, w.dir, null, bundle)
    expect(result.counts.calendar).toBe(1)
    const world = normalizeCalendar(repo.getWorldRow(w.db)!.calendar)
    expect(world.name).toBe('Velmoran Reckoning')
    // New campaigns start on the file's today and follow the world calendar.
    const c = repo.createCampaign(w.db, { name: 'Later' })
    expect(c.ownCalendar).toBe(false)
    expect(minutesToDate(c.calendar, c.calendar.start)).toMatchObject({ year: 1024, monthIndex: 0, day: 1 })

    const own = normalizeBundle({ format: 'realmforge', version: 1, calendar: { calendar: { ...velmoran(), name: 'Other' }, scope: 'campaign' } }).bundle
    const skipped = applyBundle(w.db, w.dir, null, own)
    expect(skipped.counts.calendar).toBe(0)
    expect(skipped.warnings.join(' ')).toMatch(/open one first/)
    expect(normalizeCalendar(repo.getWorldRow(w.db)!.calendar).name).toBe('Velmoran Reckoning')
  })

  it('keeps a campaign-only calendar off the world and the other campaigns', () => {
    const w = makeWorld('Velmora')
    const a = repo.createCampaign(w.db, { name: 'A' }).id
    const b = repo.createCampaign(w.db, { name: 'B' }).id
    const { bundle } = normalizeBundle({ format: 'realmforge', version: 1, calendar: { calendar: velmoran(), scope: 'campaign' }, events: [{ title: 'Founding Day', month: 'Seedmoon', day: 12, yearly: true }] })
    const result = applyBundle(w.db, w.dir, a, bundle)
    expect(result.counts.calendar).toBe(1)
    expect(result.worldCalendar).toBeUndefined()
    expect(repo.getCampaign(w.db, a)).toMatchObject({ ownCalendar: true, calendar: { name: 'Velmoran Reckoning' } })
    expect(repo.getCampaign(w.db, b)).toMatchObject({ ownCalendar: false, calendar: { preset: 'harptos' } })
    expect(repo.getWorldRow(w.db)!.calendar).toBeNull()
    // Its yearly events stay the campaign's.
    expect(result.counts.events).toBe(1)
    expect(repo.listHistory(w.db)).toEqual([])
  })
})
