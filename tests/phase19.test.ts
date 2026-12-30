/**
 * Phase 19: world and campaign side by side: the world calendar (each campaign with its own
 * today, or its own calendar), the world's default game rules, World History (storage, links,
 * dates, import from bundles, documents and notes) and campaign files that carry them.
 * Synthetic settings only.
 */
import fs from 'node:fs'
import path from 'node:path'
import Database from 'better-sqlite3'
import { drizzle } from 'drizzle-orm/better-sqlite3'
import { afterEach, describe, expect, it } from 'vitest'
import type { WorldDb } from '../src/main/db/client'
import { bundledMigrations, runMigrations } from '../src/main/db/migrate'
import * as repo from '../src/main/db/repo'
import * as schema from '../src/main/db/schema'
import { applyBundle } from '../src/main/services/bundleImporter'
import { buildCampaignPackage, importCampaignPackage } from '../src/main/services/campaignPackage'
import { analyzeDocument } from '../src/renderer/lib/docAnalyzer'
import { historyFromBlocks, historyNoteEntry, isTimelineDocument, splitTimelineSections } from '../src/renderer/lib/historyText'
import { fromReview, historyDateText, toReview, type ExistingNames } from '../src/renderer/lib/importReview'
import { notesToBundle } from '../src/renderer/lib/notesImport'
import { campaignCalendar, harptos, normalizeCalendar, sameCalendar, withoutDayOffset, type CalendarConfig } from '../src/shared/calendar'
import { markdownToDocBlocks } from '../src/shared/docText'
import {
  compareToDate,
  eraOf,
  formatHistoryDate,
  historyInMonth,
  historyOnDate,
  normalizeHistoryDates,
  sortHistory,
  type HistoryEventRecord
} from '../src/shared/history'
import { emptyBundle, normalizeBundle } from '../src/shared/importBundle'
import type { RichDoc } from '../src/shared/richtext'
import { makeTempDir, removeDir } from './helpers'

interface World {
  dir: string
  sqlite: Database.Database
  db: WorldDb
}
const open: World[] = []
const raw: Database.Database[] = []

function makeWorld(name = 'Testland'): World {
  const dir = makeTempDir('rf-p19-')
  for (const f of ['maps', 'tokens', 'handouts']) fs.mkdirSync(path.join(dir, f))
  const sqlite = new Database(':memory:')
  sqlite.pragma('foreign_keys = ON')
  runMigrations(sqlite)
  const db = drizzle(sqlite, { schema })
  repo.ensureWorldRow(db, name)
  const w = { dir, sqlite, db }
  open.push(w)
  return w
}

afterEach(() => {
  for (const w of open.splice(0)) {
    w.sqlite.close()
    removeDir(w.dir)
  }
  for (const d of raw.splice(0)) d.close()
})

/** A small synthetic calendar: two months of 30 days, a three-day week. */
function testCalendar(name = 'Test Reckoning'): CalendarConfig {
  return normalizeCalendar({
    preset: 'custom',
    name,
    months: [
      { name: 'Firstmonth', days: 30 },
      { name: 'Secondmonth', days: 30 }
    ],
    weekdays: ['Oneday', 'Twoday', 'Threeday'],
    weekMode: 'continuous',
    weekdayOffset: 0,
    leapRule: 'none',
    yearSuffix: 'TR',
    start: 0
  })
}

const linkTo = (kind: string, id: string, label: string): RichDoc =>
  ({ type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'wikiLink', attrs: { kind, id, label } }] }] }) as RichDoc

let n = 0
function rec(p: Partial<HistoryEventRecord> & { title: string }): HistoryEventRecord {
  n++
  return {
    id: p.id ?? `h${n}`,
    worldId: 'w',
    content: null as unknown as RichDoc,
    sortOrder: 0,
    createdAt: n,
    updatedAt: n,
    ...p,
    ...normalizeHistoryDates(p)
  }
}

/* ------------------------------ migration ------------------------------ */

describe('migration 0017', () => {
  function oldWorld() {
    const db = new Database(':memory:')
    raw.push(db)
    db.pragma('foreign_keys = ON')
    const all = bundledMigrations()
    runMigrations(db, all.slice(0, 17))
    db.prepare(`INSERT INTO worlds (id, name) VALUES ('w', 'W')`).run()
    return { db, all }
  }
  const insertCampaign = (db: Database.Database, id: string, calendar: CalendarConfig | null, rules: string, lastOpened: number | null, created: number) =>
    db
      .prepare(`INSERT INTO campaigns (id, world_id, name, calendar, rules, last_opened_at, created_at) VALUES (?, 'w', ?, ?, ?, ?, ?)`)
      .run(id, id, calendar ? JSON.stringify(calendar) : null, rules, lastOpened, created)

  it('gives the world the calendar and rules of the most recently played campaign; the others keep theirs', () => {
    const { db, all } = oldWorld()
    const custom = testCalendar()
    insertCampaign(db, 'recent', { ...custom, dayOffset: 3 }, '5e', 200, 1)
    insertCampaign(db, 'default', null, '5.5e', 100, 2)
    insertCampaign(db, 'same', custom, '3.5e', null, 3)
    insertCampaign(db, 'other', testCalendar('Other Reckoning'), '5.5e', 50, 4)
    expect(runMigrations(db, all)).toEqual(['0017_phase19_world_calendar', '0018_phase20_crafting', '0019_map_layers', '0020_marker_versions', '0021_map_floors', '0022_map_media', '0023_wall_vision'])
    const w = drizzle(db, { schema }) as unknown as WorldDb
    const world = repo.worldFields(w)
    expect(world.calendar.name).toBe('Test Reckoning')
    expect(world.calendar.dayOffset).toBeUndefined()
    expect(world.rules).toBe('5e')

    const recent = repo.getCampaign(w, 'recent')!
    expect(recent.ownCalendar).toBe(false)
    expect(recent.calendar.name).toBe('Test Reckoning')
    expect(recent.calendar.dayOffset).toBe(3)
    expect(recent.rules).toBe('5e')
    // A campaign on the default calendar keeps the Calendar of Harptos as its own.
    const dflt = repo.getCampaign(w, 'default')!
    expect(dflt.ownCalendar).toBe(true)
    expect(dflt.calendar.preset).toBe('harptos')
    // The same calendar as the world's: it follows the world from now on.
    const same = repo.getCampaign(w, 'same')!
    expect(same.ownCalendar).toBe(false)
    expect(same.calendar.dayOffset).toBeUndefined()
    expect(same.rules).toBe('3.5e')
    expect(repo.getCampaign(w, 'other')!).toMatchObject({ ownCalendar: true, calendar: { name: 'Other Reckoning' } })
    const rows = db.prepare(`SELECT id, calendar, day_offset AS dayOffset FROM campaigns ORDER BY created_at`).all() as { id: string; calendar: string | null; dayOffset: number }[]
    expect(rows.map((r) => [r.id, r.calendar === null, r.dayOffset])).toEqual([
      ['recent', true, 3],
      ['default', false, 0],
      ['same', true, 0],
      ['other', false, 0]
    ])
    expect(rows.every((r) => !r.calendar || !('dayOffset' in JSON.parse(r.calendar)))).toBe(true)
    expect(repo.listHistory(w)).toEqual([])
  })

  it('keeps a world of default-calendar campaigns on the default calendar', () => {
    const { db, all } = oldWorld()
    insertCampaign(db, 'a', null, '5.5e', 10, 1)
    insertCampaign(db, 'b', null, '5e', null, 2)
    runMigrations(db, all)
    const w = drizzle(db, { schema }) as unknown as WorldDb
    expect(repo.getWorldRow(w)!.calendar).toBeNull()
    expect(repo.worldFields(w).rules).toBe('5.5e')
    expect(repo.listCampaigns(w).map((c) => [c.name, c.ownCalendar, c.calendar.preset])).toEqual([
      ['a', false, 'harptos'],
      ['b', false, 'harptos']
    ])
  })
})

/* ---------------------------- world calendar ---------------------------- */

describe('the world calendar', () => {
  it('reads a campaign calendar from the world calendar and the campaign’s own today', () => {
    const world = testCalendar()
    expect(campaignCalendar(world, null, 0)).toEqual(withoutDayOffset(world))
    expect(campaignCalendar(world, null, 12).dayOffset).toBe(12)
    expect(campaignCalendar(world, harptos(), 0).preset).toBe('harptos')
    expect(campaignCalendar(null, null, 0).preset).toBe('harptos')
    expect(sameCalendar({ ...world, dayOffset: 5 }, world)).toBe(true)
    expect(sameCalendar(world, null)).toBe(false)
    expect(sameCalendar(harptos(), null)).toBe(true)
  })

  it('sends calendar edits of a following campaign to the world and keeps each campaign’s today', () => {
    const { db } = makeWorld()
    const a = repo.createCampaign(db, { name: 'A' })
    const b = repo.createCampaign(db, { name: 'B' })
    expect(a.ownCalendar).toBe(false)
    repo.updateCampaign(db, a.id, { calendar: { ...testCalendar(), name: 'Shared Reckoning' } })
    expect(repo.worldFields(db).calendar.name).toBe('Shared Reckoning')
    expect(repo.getCampaign(db, b.id)!.calendar.name).toBe('Shared Reckoning')

    // Renaming today in A moves A's date only.
    const renamed = repo.updateCampaign(db, a.id, { calendar: { ...repo.getCampaign(db, a.id)!.calendar, dayOffset: 10 } })
    expect(renamed.calendar.dayOffset).toBe(10)
    expect(repo.getCampaign(db, b.id)!.calendar.dayOffset).toBeUndefined()
    expect(repo.getWorldRow(db)!.calendar!.dayOffset).toBeUndefined()

    // A keeps its own calendar: its edits stay in A.
    const own = repo.updateCampaign(db, a.id, { ownCalendar: true })
    expect(own.ownCalendar).toBe(true)
    expect(own.calendar.name).toBe('Shared Reckoning')
    repo.updateCampaign(db, a.id, { calendar: { ...own.calendar, name: 'A Reckoning' } })
    expect(repo.getCampaign(db, a.id)!.calendar.name).toBe('A Reckoning')
    expect(repo.worldFields(db).calendar.name).toBe('Shared Reckoning')
    expect(repo.getCampaign(db, b.id)!.calendar.name).toBe('Shared Reckoning')

    // Back to the world's calendar; its today stays.
    const back = repo.updateCampaign(db, a.id, { ownCalendar: false })
    expect(back.ownCalendar).toBe(false)
    expect(back.calendar.name).toBe('Shared Reckoning')
    expect(back.calendar.dayOffset).toBe(10)
  })

  it('stores the world calendar without a day offset', () => {
    const { db } = makeWorld()
    repo.updateWorldRow(db, { calendar: { ...testCalendar(), dayOffset: 4 } })
    expect(repo.getWorldRow(db)!.calendar!.dayOffset).toBeUndefined()
    expect(repo.worldFields(db).calendar.name).toBe('Test Reckoning')
  })
})

describe('the world’s default game rules', () => {
  it('starts new campaigns on the world’s rules unless told otherwise', () => {
    const { db } = makeWorld()
    expect(repo.worldFields(db).rules).toBe('5.5e')
    repo.updateWorldRow(db, { rules: '3.5e' })
    expect(repo.createCampaign(db, { name: 'Old school' }).rules).toBe('3.5e')
    expect(repo.createCampaign(db, { name: 'Modern', rules: '5e' }).rules).toBe('5e')
    expect(() => repo.updateWorldRow(db, { rules: '4e' as never })).toThrow(/Unknown game rules/)
  })
})

/* ----------------------------- world history ----------------------------- */

describe('World History storage', () => {
  it('keeps only the date parts each kind uses, links entries and cleans up after deletes', () => {
    const { db } = makeWorld()
    const page = repo.createWikiPage(db, { title: 'Highkeep', type: 'location' })
    const era = repo.createHistoryEvent(db, { title: 'Age of Ash', kind: 'era', year: 1201, endYear: 1240, month: 2, day: 4 })
    expect(era).toMatchObject({ kind: 'era', precision: 'year', year: 1201, endYear: 1240, month: null, day: null })
    const holiday = repo.createHistoryEvent(db, { title: 'Lantern Night', kind: 'holiday', year: 900, month: 1, day: 15 })
    expect(holiday).toMatchObject({ precision: 'day', year: null, month: 1, day: 15 })
    // A day without a month is dated to the year.
    expect(repo.createHistoryEvent(db, { title: 'A day', precision: 'day', year: 5, day: 3 })).toMatchObject({ precision: 'year', day: null })
    // Only eras can date an event.
    expect(repo.createHistoryEvent(db, { title: 'Bad era', precision: 'era', eraId: holiday.id }).eraId).toBeNull()
    const inEra = repo.createHistoryEvent(db, { title: 'First song', precision: 'era', eraId: era.id })
    expect(inEra).toMatchObject({ precision: 'era', eraId: era.id, year: null })
    const fall = repo.createHistoryEvent(db, { title: 'The Fall', year: 1210, content: linkTo('wiki', page.id, 'Highkeep') })
    expect(repo.listBacklinks(db, { kind: 'wiki', id: page.id }, null)).toEqual([{ kind: 'history', id: fall.id }])

    // A handout made from an entry keeps its text when the entry goes.
    const handout = repo.createHandout(db, { title: 'The Fall', kind: 'text', text: '1210 TR', entityKind: 'history', entityId: fall.id })
    repo.deleteHistoryEvent(db, fall.id)
    expect(repo.listBacklinks(db, { kind: 'wiki', id: page.id }, null)).toEqual([])
    expect(repo.getHandout(db, handout.id)).toMatchObject({ entityKind: null, entityId: null, text: '1210 TR' })

    // An era that becomes an event no longer dates the events in it.
    repo.updateHistoryEvent(db, era.id, { kind: 'event' })
    expect(repo.getHistoryEvent(db, inEra.id)!.eraId).toBeNull()
    repo.deleteHistoryEvent(db, era.id)
    expect(repo.listHistory(db).map((h) => h.title).sort()).toEqual(['A day', 'Bad era', 'First song', 'Lantern Night'])
  })
})

describe('World History dates', () => {
  const cal = harptos()
  const era = rec({ id: 'era', title: 'Age of Ash', kind: 'era', year: 1201, endYear: 1240 })
  const open = rec({ id: 'open', title: 'Age of Embers', kind: 'era', year: 1300 })
  const inEra = rec({ title: 'First song', precision: 'era', eraId: 'era' })
  const day = rec({ title: 'The Fall', precision: 'day', year: 1210, month: 6, day: 15 })
  const month = rec({ title: 'The Thaw', precision: 'month', year: 1210, month: 3 })
  const year = rec({ title: 'Long War', precision: 'year', year: 1205, endYear: 1208 })
  const holiday = rec({ title: 'Lantern Night', kind: 'holiday', month: 0, day: 15 })
  const all = [holiday, day, open, inEra, month, era, year]

  it('sorts eras before their events, undated events after their era starts and holidays last', () => {
    expect(sortHistory(all).map((e) => e.title)).toEqual(['Age of Ash', 'First song', 'Long War', 'The Thaw', 'The Fall', 'Age of Embers', 'Lantern Night'])
  })

  it('writes dates in the calendar’s terms', () => {
    expect(formatHistoryDate(day, cal)).toBe('15 Mirtul 1210 DR')
    expect(formatHistoryDate(month, cal)).toBe('Ches 1210 DR')
    expect(formatHistoryDate(year, cal)).toBe('1205–1208 DR')
    expect(formatHistoryDate(era, cal)).toBe('1201–1240 DR')
    expect(formatHistoryDate(open, cal)).toBe('1300 DR onward')
    expect(formatHistoryDate(inEra, cal, all)).toBe('During Age of Ash')
    expect(formatHistoryDate(holiday, cal)).toBe('Every year, 15 Hammer')
  })

  it('finds an event’s era and where a date falls against an entry', () => {
    expect(eraOf(day, all)?.id).toBe('era')
    expect(eraOf(inEra, all)?.id).toBe('era')
    expect(eraOf(rec({ title: 'Late', year: 1350 }), all)?.id).toBe('open')
    expect(historyOnDate(day, { year: 1210, monthIndex: 6, day: 15 })).toBe(true)
    expect(historyOnDate(holiday, { year: 5, monthIndex: 0, day: 15 })).toBe(true)
    expect(historyInMonth(month, 1210, 3)).toBe(true)
    expect(compareToDate(era, { year: 1100, monthIndex: 0, day: 1 })).toBe(-1)
    expect(compareToDate(era, { year: 1220, monthIndex: 0, day: 1 })).toBe(0)
    expect(compareToDate(day, { year: 1210, monthIndex: 6, day: 20 })).toBe(1)
    expect(compareToDate(open, { year: 5000, monthIndex: 0, day: 1 })).toBe(0)
    expect(compareToDate(holiday, { year: 1, monthIndex: 0, day: 1 })).toBeNull()
  })
})

/* --------------------------------- import --------------------------------- */

describe('World History in bundles', () => {
  it('reads history, timeline, eras and holidays with their aliases', () => {
    const { bundle, warnings } = normalizeBundle({
      history: [{ title: 'The Fall', year: '1210 TR', month: 'Secondmonth', day: 15, content: 'Fire on [[Highkeep]].' }],
      timeline: [{ name: 'Founding', date: 'Year 5' }],
      eras: [{ name: 'Age of Ash', start: 1201, end: 1240 }],
      holidays: [{ title: 'Lantern Night', month: 'Firstmonth', day: 15 }, { title: 'No day', month: 'Firstmonth' }],
      worldHistory: [{ title: 'First song', type: 'event', era: 'Age of Ash' }, { title: 'Harvest', type: 'festival', date: { month: 2, day: 1 } }]
    })
    expect(warnings).toEqual(['Skipped holiday "No day": it needs a month and a day.'])
    expect(bundle.history.map((h) => [h.kind, h.title, h.precision, h.year, h.endYear, h.month, h.day, h.era])).toEqual([
      ['event', 'The Fall', 'day', 1210, null, 'Secondmonth', 15, ''],
      ['event', 'Founding', 'year', 5, null, '', null, ''],
      ['event', 'First song', 'era', null, null, '', null, 'Age of Ash'],
      ['holiday', 'Harvest', 'day', null, null, '2', 1, ''],
      ['era', 'Age of Ash', 'year', 1201, 1240, '', null, ''],
      ['holiday', 'Lantern Night', 'day', null, null, 'Firstmonth', 15, '']
    ])
  })

  it('writes eras first, dates entries in the world calendar and links them, on the World Hub too', () => {
    const w = makeWorld()
    repo.updateWorldRow(w.db, { calendar: testCalendar() })
    const page = repo.createWikiPage(w.db, { title: 'Highkeep', type: 'location' })
    const bundle = emptyBundle('History')
    bundle.history = [
      { title: 'First song', kind: 'event', precision: 'era', year: null, month: '', day: null, endYear: null, era: 'Age of Ash', content: '' },
      { title: 'The Fall', kind: 'event', precision: 'day', year: 1210, month: 'Secondmonth', day: 15, endYear: null, era: '', content: 'Fire on [[Highkeep]].' },
      { title: 'The Thaw', kind: 'event', precision: 'month', year: 1211, month: 'Thawmonth', day: null, endYear: null, era: '', content: '' },
      { title: 'Lantern Night', kind: 'holiday', precision: 'day', year: null, month: '1', day: 15, endYear: null, era: '', content: '' },
      { title: 'Age of Ash', kind: 'era', precision: 'year', year: 1201, month: '', day: null, endYear: 1240, era: '', content: '' }
    ]
    const result = applyBundle(w.db, w.dir, null, bundle)
    expect(result.counts.history).toBe(5)
    expect(result.warnings).toEqual(['"The Thaw": month "Thawmonth" is not in the Test Reckoning calendar, so it is dated to the year.'])
    const byTitle = new Map(repo.listHistory(w.db).map((h) => [h.title, h]))
    const era = byTitle.get('Age of Ash')!
    expect(byTitle.get('First song')).toMatchObject({ precision: 'era', eraId: era.id })
    expect(byTitle.get('The Fall')).toMatchObject({ precision: 'day', year: 1210, month: 1, day: 15 })
    expect(byTitle.get('The Thaw')).toMatchObject({ precision: 'year', year: 1211, month: null })
    expect(byTitle.get('Lantern Night')).toMatchObject({ kind: 'holiday', month: 0, day: 15 })
    expect(repo.listBacklinks(w.db, { kind: 'wiki', id: page.id }, null)).toEqual([{ kind: 'history', id: byTitle.get('The Fall')!.id }])

    // Importing the same entries again adds nothing.
    const again = applyBundle(w.db, w.dir, null, bundle)
    expect(again.counts.history).toBe(0)
    expect(again.warnings.filter((x) => x.includes('already has'))).toHaveLength(5)
  })
})

describe('World History from documents', () => {
  const md = `# Testland Notes

## Highkeep
Highkeep is a fortress town in the hills.

## Timeline
- Year 5 — the founding of [[Highkeep]]. The first walls rose.
- 1210 TR: The Fall of Highkeep. A dragon came.
- 15 Secondmonth 1211: The Great Fire
- Firstmonth 1212: A long thaw
- 1201–1240: The Age of Ash
- 1250 – 1255: The Long Siege
- 50 BC: Old Kings
The kings ruled from the coast.

### The Age of Embers (1300 TR – present)
The current age.
- The rise of the guilds
- 1310 TR: Coronation of the Queen

## History of the Elves
The elves came from the west long ago, and little else is known about them.
`

  it('reads timeline sections into eras and events and leaves the rest of the document alone', () => {
    const result = analyzeDocument(markdownToDocBlocks(md), 'notes.md')
    expect(result.bundle.wiki.map((p) => [p.title, p.type])).toEqual([
      ['Highkeep', 'location'],
      ['History of the Elves', 'lore']
    ])
    expect(result.bundle.history.map((h) => [h.kind, h.title, h.precision, h.year, h.endYear, h.month, h.day, h.era])).toEqual([
      ['event', 'The founding of Highkeep', 'year', 5, null, '', null, ''],
      ['event', 'The Fall of Highkeep', 'year', 1210, null, '', null, ''],
      ['event', 'The Great Fire', 'day', 1211, null, 'Secondmonth', 15, ''],
      ['event', 'A long thaw', 'month', 1212, null, 'Firstmonth', null, ''],
      ['era', 'The Age of Ash', 'year', 1201, 1240, '', null, ''],
      ['event', 'The Long Siege', 'year', 1250, 1255, '', null, ''],
      ['event', 'Old Kings', 'year', -50, null, '', null, ''],
      ['era', 'The Age of Embers', 'year', 1300, null, '', null, ''],
      ['event', 'The rise of the guilds', 'era', null, null, '', null, 'The Age of Embers'],
      ['event', 'Coronation of the Queen', 'year', 1310, null, '', null, '']
    ])
    const byTitle = new Map(result.bundle.history.map((h) => [h.title, h]))
    // A link in a title moves into the entry's text, so the page still shows it.
    expect(byTitle.get('The founding of Highkeep')!.content).toBe('[[Highkeep]]\n\nThe first walls rose.')
    expect(byTitle.get('Old Kings')!.content).toBe('The kings ruled from the coast.')
    expect(byTitle.get('The Age of Embers')!.content).toBe('The current age.')
  })

  it('leaves prose about history alone and reads a whole timeline document', () => {
    const prose = splitTimelineSections(markdownToDocBlocks('## Timeline\nThe years blur together; nobody kept records.\n'))
    expect(prose.history).toEqual([])
    expect(prose.rest).toHaveLength(2)
    const blocks = markdownToDocBlocks('# Chronology of Testland\n\n| Year | Event |\n|---|---|\n| 1210 TR | The Fall | A dragon came |\n| 1211 | Fire |\n')
    expect(isTimelineDocument(blocks, 'x.md')).toBe(true)
    const doc = analyzeDocument(blocks, 'x.md')
    expect(doc.bundle.wiki).toEqual([])
    expect(doc.bundle.history.map((h) => [h.title, h.year, h.content])).toEqual([
      ['The Fall', 1210, 'A dragon came'],
      ['Fire', 1211, '']
    ])
  })

  it('does not read list numbers, chapters or prose as dates', () => {
    const read = historyFromBlocks(markdownToDocBlocks('1. Gather the party\n2. Chapter 3: The road\nIn 1210 the town grew.\n12. Something'))
    expect(read.history).toEqual([])
    const era = historyFromBlocks(markdownToDocBlocks('## The Quiet Age\n- 400: First silence\n- 420: Last silence\n'))
    expect(era.history.map((h) => [h.kind, h.title, h.year, h.endYear])).toEqual([
      ['era', 'The Quiet Age', 400, 420],
      ['event', 'First silence', 400, null],
      ['event', 'Last silence', 420, null]
    ])
  })
})

describe('World History from notes', () => {
  it('reads dated notes and timeline notes in History/ and Timeline/ folders', () => {
    const notes = [
      { path: 'Vault/History/The Sundering.md', text: '---\nyear: 1024 TR\nmonth: Firstmonth\nday: 3\n---\nThe land broke apart near [[Highkeep]].' },
      { path: 'Vault/History/Age of Ash.md', text: '---\ntype: era\nstart: 1201\nend: 1240\n---\nAn age of fire.' },
      { path: 'Vault/Timeline/Chronicle.md', text: '- 1300 TR: The Crowning\n- 1310 TR: The Flood\n' },
      { path: 'Vault/Festivals/Lantern Night.md', text: '---\ntype: holiday\nmonth: Secondmonth\nday: 15\n---\nLanterns on every door.' },
      { path: 'Vault/History/The Elves.md', text: 'The elves came from the west, and nobody knows when.' },
      { path: 'Vault/Places/Highkeep.md', text: 'A fortress town.' }
    ]
    const { bundle } = notesToBundle(notes, 'Vault')
    expect(bundle.history.map((h) => [h.kind, h.title, h.precision, h.year, h.endYear, h.month, h.day])).toEqual([
      ['event', 'The Sundering', 'day', 1024, null, 'Firstmonth', 3],
      ['era', 'Age of Ash', 'year', 1201, 1240, '', null],
      ['event', 'The Crowning', 'year', 1300, null, '', null],
      ['event', 'The Flood', 'year', 1310, null, '', null],
      ['holiday', 'Lantern Night', 'day', null, null, 'Secondmonth', 15]
    ])
    expect(bundle.history[0]!.content).toBe('The land broke apart near [[Highkeep]].')
    // An undated note in History/ stays a lore page.
    expect(bundle.wiki.map((p) => [p.title, p.type])).toEqual([
      ['The Elves', 'lore'],
      ['Highkeep', 'location']
    ])
  })

  it('dates a note by its title', () => {
    expect(historyNoteEntry('1024 TR - The Sundering', {}, 'x')).toMatchObject({ title: 'The Sundering', year: 1024, precision: 'year' })
    expect(historyNoteEntry('The Sundering', {}, 'x')).toBeNull()
    expect(historyNoteEntry('First song', { era: 'Age of Ash' }, '')).toMatchObject({ precision: 'era', era: 'Age of Ash' })
  })
})

describe('World History in the import review', () => {
  it('lists entries, marks ones the world has and keeps their dates', () => {
    const bundle = emptyBundle('x')
    bundle.history = [
      { title: 'The Fall', kind: 'event', precision: 'day', year: 1210, month: 'Secondmonth', day: 15, endYear: null, era: '', content: 'Fire.' },
      { title: 'Age of Ash', kind: 'era', precision: 'year', year: 1201, month: '', day: null, endYear: 1240, era: '', content: '' }
    ]
    const existing = { wiki: new Set(), creature: new Set(), quest: new Set(), table: new Set(), map: new Set(), history: new Set(['era|age of ash']) } as unknown as ExistingNames
    const rows = toReview(bundle, [], existing)
    expect(rows.map((r) => [r.kind, r.name, r.exists])).toEqual([
      ['history', 'The Fall', false],
      ['history', 'Age of Ash', true]
    ])
    expect(historyDateText(bundle.history[0]!)).toBe('Event · 15 Secondmonth 1210')
    expect(historyDateText(bundle.history[1]!)).toBe('Era · 1201–1240')
    const back = fromReview([{ ...rows[0]!, name: 'The Burning', text: 'Smoke.' }], 'x')
    expect(back.history).toEqual([{ ...bundle.history[0]!, title: 'The Burning', content: 'Smoke.' }])
  })
})

/* ---------------------------- campaign files ---------------------------- */

describe('campaign files and the world calendar', () => {
  function source() {
    const w = makeWorld('Source')
    repo.updateWorldRow(w.db, { calendar: testCalendar(), rules: '5e' })
    const page = repo.createWikiPage(w.db, { title: 'Highkeep', type: 'location' })
    const era = repo.createHistoryEvent(w.db, { title: 'Age of Ash', kind: 'era', year: 1201, endYear: 1240 })
    repo.createHistoryEvent(w.db, { title: 'The Fall', precision: 'era', eraId: era.id, content: linkTo('wiki', page.id, 'Highkeep') })
    const following = repo.createCampaign(w.db, { name: 'Following' })
    repo.updateCampaign(w.db, following.id, { calendar: { ...repo.getCampaign(w.db, following.id)!.calendar, dayOffset: 7 } })
    const own = repo.createCampaign(w.db, { name: 'Own' })
    repo.updateCampaign(w.db, own.id, { ownCalendar: true })
    repo.updateCampaign(w.db, own.id, { calendar: { ...testCalendar('Own Reckoning'), dayOffset: 2 } })
    return { w, page, following, own }
  }

  it('gives a fresh world the file’s world calendar and history; the campaign follows it with its own today', () => {
    const { w, page, following } = source()
    const pkg = buildCampaignPackage(w.db, w.dir, following.id)
    expect(pkg.world.history.map((h) => h.title).sort()).toEqual(['Age of Ash', 'The Fall'])
    expect(pkg.world.wiki.map((p) => p.id)).toContain(page.id)
    const target = makeWorld('Target')
    const copy = importCampaignPackage(target.db, target.dir, pkg)
    expect(repo.worldFields(target.db).calendar.name).toBe('Test Reckoning')
    expect(copy).toMatchObject({ ownCalendar: false, calendar: { name: 'Test Reckoning', dayOffset: 7 } })
    const history = repo.listHistory(target.db)
    expect(history.map((h) => h.title).sort()).toEqual(['Age of Ash', 'The Fall'])
    const fall = history.find((h) => h.title === 'The Fall')!
    expect(fall.eraId).toBe(history.find((h) => h.title === 'Age of Ash')!.id)
    expect(repo.listBacklinks(target.db, { kind: 'wiki', id: page.id }, null)).toEqual([{ kind: 'history', id: fall.id }])
    // A second copy doesn't duplicate the world's history.
    importCampaignPackage(target.db, target.dir, pkg)
    expect(repo.listHistory(target.db)).toHaveLength(2)
  })

  it('keeps a campaign’s own calendar, and the target world’s calendar, when they differ', () => {
    const { w, own } = source()
    const target = makeWorld('Target')
    repo.updateWorldRow(target.db, { calendar: testCalendar('Target Reckoning') })
    repo.createCampaign(target.db, { name: 'Already here' })
    const copy = importCampaignPackage(target.db, target.dir, buildCampaignPackage(w.db, w.dir, own.id))
    expect(repo.worldFields(target.db).calendar.name).toBe('Target Reckoning')
    expect(copy).toMatchObject({ ownCalendar: true, calendar: { name: 'Own Reckoning', dayOffset: 2 } })
  })
})
