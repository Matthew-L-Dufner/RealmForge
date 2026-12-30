import Database from 'better-sqlite3'
import { drizzle } from 'drizzle-orm/better-sqlite3'
import fs from 'node:fs'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import type { WorldDb } from '../src/main/db/client'
import { bundledMigrations, runMigrations } from '../src/main/db/migrate'
import * as repo from '../src/main/db/repo'
import * as schema from '../src/main/db/schema'
import { checkHandoutImage } from '../src/main/ipc/table'
import {
  customCalendar,
  dateToMinutes,
  dayToDate,
  formatDate,
  formatSpan,
  formatTime,
  gregorian,
  harptos,
  isLeapYear,
  minutesToDate,
  normalizeCalendar,
  yearLength
} from '../src/shared/calendar'
import { healthOf, isPlayerFrame } from '../src/shared/playerView'
import { fakePng, makeTempDir, removeDir } from './helpers'

let sqlite: Database.Database
let db: WorldDb
let c1: string
let c2: string

beforeEach(() => {
  sqlite = new Database(':memory:')
  sqlite.pragma('foreign_keys = ON')
  runMigrations(sqlite)
  db = drizzle(sqlite, { schema })
  repo.ensureWorldRow(db, 'Faerûn')
  c1 = repo.createCampaign(db, { name: 'Lost Mine' }).id
  c2 = repo.createCampaign(db, { name: 'Strahd' }).id
})
afterEach(() => sqlite.close())

const insertMap = (name = 'M') =>
  repo.insertMap(db, {
    name, parentMapId: null, kind: 'image', imagePath: 'maps/m.png', width: 1000, height: 800, gridType: 'square', gridVisible: true,
    gridSize: 50, gridOffsetX: 0, gridOffsetY: 0, gridColor: '#fff', gridOpacity: 0.2, distancePerCell: 5, distanceUnit: 'ft', vtt: null
  })

describe('phase 4 migration', () => {
  it('upgrades a Phase 3 database: campaigns get an empty calendar and time', () => {
    const old = new Database(':memory:')
    old.pragma('foreign_keys = ON')
    const all = bundledMigrations()
    runMigrations(old, all.slice(0, 4))
    old.exec(`INSERT INTO worlds (id, name) VALUES ('w', 'World'); INSERT INTO campaigns (id, world_id, name) VALUES ('c', 'w', 'Camp');`)
    expect(runMigrations(old, all)).toEqual(['0004_phase4_table', '0005_phase5_shops', '0006_phase6_tracker', '0007_timeline_saves', '0008_saves_portability', '0009_phase9_spellcasting', '0010_phase10_party_knowledge', '0011_phase12_xp_shares', '0012_phase14_lore_reactions', '0013_phase15_house_rules', '0014_phase16_variant_rules', '0015_phase17_species_overlays', '0016_phase18_gathering', '0017_phase19_world_calendar', '0018_phase20_crafting', '0019_map_layers', '0020_marker_versions', '0021_map_floors', '0022_map_media', '0023_wall_vision'])
    const odb = drizzle(old, { schema })
    // The calendar column stays empty (it follows the world calendar, Harptos by default).
    expect(old.prepare(`SELECT calendar, game_time AS gameTime FROM campaigns WHERE id = 'c'`).get()).toEqual({ calendar: null, gameTime: null })
    expect(repo.getCampaign(odb, 'c')).toMatchObject({ ownCalendar: false, gameTime: null, calendar: { preset: 'harptos' } })
    expect(repo.listSessions(odb, 'c')).toEqual([])
    old.close()
  })
})

describe('calendar maths', () => {
  it('Harptos: festivals, Shieldmeet every 4 years, tendays per month', () => {
    const cal = harptos()
    expect(yearLength(cal, 1491)).toBe(365)
    expect(yearLength(cal, 1492)).toBe(366)
    expect(isLeapYear(cal, 1492)).toBe(true)
    const start = minutesToDate(cal, cal.start)
    expect(formatDate(cal, start)).toBe('1 Hammer 1492 DR')
    expect(formatTime(start.minuteOfDay)).toBe('08:00')
    // 30 days later: Midwinter (no weekday), then 1 Alturiak.
    const midwinter = dayToDate(cal, Math.floor(cal.start / 1440) + 30)
    expect(formatDate(cal, midwinter)).toBe('Midwinter, 1492 DR')
    expect(midwinter.weekday).toBeNull()
    const alturiak = dayToDate(cal, Math.floor(cal.start / 1440) + 31)
    expect(formatDate(cal, alturiak, { weekday: true })).toBe('1 Alturiak 1492 DR')
    // Shieldmeet exists in 1492 but not in 1493.
    const shieldmeet = dateToMinutes(cal, 1492, 10, 1)
    expect(formatDate(cal, minutesToDate(cal, shieldmeet))).toBe('Shieldmeet, 1492 DR')
    const after1493 = minutesToDate(cal, dateToMinutes(cal, 1493, 9, 1) + 1440)
    expect(formatDate(cal, after1493)).toBe('1 Eleasis 1493 DR')
  })

  it('Gregorian: leap years and weekdays match the real calendar', () => {
    const cal = gregorian()
    expect(isLeapYear(cal, 2000)).toBe(true)
    expect(isLeapYear(cal, 1900)).toBe(false)
    expect(isLeapYear(cal, 2024)).toBe(true)
    expect(formatDate(cal, minutesToDate(cal, dateToMinutes(cal, 2024, 0, 1)), { weekday: true })).toBe('Monday, 1 January 2024')
    expect(formatDate(cal, minutesToDate(cal, dateToMinutes(cal, 2024, 1, 29)), { weekday: true })).toBe('Thursday, 29 February 2024')
    expect(formatDate(cal, minutesToDate(cal, dateToMinutes(cal, 2026, 11, 10)), { weekday: true })).toBe('Thursday, 10 December 2026')
    // Round trip across many years.
    for (const y of [0, 1, 99, 100, 400, 1999, 2400]) {
      const m = dateToMinutes(cal, y, 11, 31, 23 * 60 + 59)
      expect(minutesToDate(cal, m)).toMatchObject({ year: y, monthIndex: 11, day: 31, minuteOfDay: 23 * 60 + 59 })
      expect(minutesToDate(cal, m + 1)).toMatchObject({ year: y + 1, monthIndex: 0, day: 1, minuteOfDay: 0 })
    }
  })

  it('normalizes edited calendars and formats spans', () => {
    const cal = normalizeCalendar({ ...customCalendar(), months: [{ name: ' ', days: -3 }], weekdays: ['', ' A '] })
    expect(cal.months).toEqual([{ name: 'Month', days: 1 }])
    expect(cal.weekdays).toEqual(['A'])
    expect(normalizeCalendar(null).preset).toBe('harptos')
    expect(formatSpan(90)).toBe('1 hour, 30 minutes')
    expect(formatSpan(1440 * 2 + 180)).toBe('2 days, 3 hours')
  })
})

describe('player view', () => {
  it('describes creature health and validates frames', () => {
    expect(healthOf(10, 10)).toBe('unhurt')
    expect(healthOf(6, 10)).toBe('hurt')
    expect(healthOf(5, 10)).toBe('bloodied')
    expect(healthOf(0, 10)).toBe('down')
    expect(isPlayerFrame({ scene: { kind: 'blank', message: '' }, initiative: null, clock: null })).toBe(true)
    expect(isPlayerFrame({ scene: { kind: 'evil' } })).toBe(false)
    expect(isPlayerFrame(null)).toBe(false)
  })
})

describe('map state (fog of war, party token)', () => {
  it('is per campaign and map, cleans fog shapes and cascades with the map', () => {
    const m = insertMap()
    expect(repo.getMapState(db, c1, m.id)).toMatchObject({ fogEnabled: false, fog: [], partyX: null })
    const s = repo.updateMapState(db, c1, m.id, {
      fogEnabled: true,
      fog: [
        { mode: 'reveal', type: 'rect', points: [10.123, 20, 100, 50] },
        { mode: 'hide', type: 'stroke', points: [1, 2, 3, NaN], radius: 0 },
        { mode: 'bogus' as 'hide', type: 'rect', points: [] }
      ]
    })
    expect(s.fog).toEqual([
      { mode: 'reveal', type: 'rect', points: [10.1, 20, 100, 50] },
      { mode: 'hide', type: 'stroke', points: [1, 2, 3], radius: 1 }
    ])
    repo.updateMapState(db, c1, m.id, { partyX: 5, partyY: 6 })
    expect(repo.getMapState(db, c1, m.id)).toMatchObject({ fogEnabled: true, partyX: 5, partyY: 6 })
    expect(repo.getMapState(db, c2, m.id).fogEnabled).toBe(false)
    repo.deleteMap(db, m.id)
    expect(sqlite.prepare('SELECT count(*) AS n FROM map_states').get()).toEqual({ n: 0 })
  })
})

describe('handouts', () => {
  it('are world or campaign scoped like pins', () => {
    const shared = repo.createHandout(db, { title: ' Map of the Sword Coast ', kind: 'image', imagePath: 'handouts/a.png' })
    const mine = repo.createHandout(db, { title: 'Letter', kind: 'text', text: 'Meet me at dawn.', campaignId: c1 })
    expect(shared.title).toBe('Map of the Sword Coast')
    expect(repo.listHandouts(db, c1).map((h) => h.id)).toEqual([shared.id, mine.id])
    expect(repo.listHandouts(db, c2).map((h) => h.id)).toEqual([shared.id])
    expect(repo.listHandouts(db, null).map((h) => h.id)).toEqual([shared.id])
    expect(repo.campaignHandoutImages(db, c1)).toEqual([])
    expect(repo.setHandoutImage(db, mine.id, 'handouts/b.png')).toMatchObject({ kind: 'image', imagePath: 'handouts/b.png' })
    expect(repo.campaignHandoutImages(db, c1)).toEqual(['handouts/b.png'])
    repo.deleteCampaign(db, c1)
    expect(repo.listHandouts(db, null).map((h) => h.id)).toEqual([shared.id])
    expect(repo.deleteHandout(db, shared.id)?.imagePath).toBe('handouts/a.png')
  })

  it('only accepts real image files', () => {
    const dir = makeTempDir()
    try {
      const png = path.join(dir, 'letter.png')
      fs.writeFileSync(png, fakePng(10, 10))
      const fake = path.join(dir, 'secrets.png')
      fs.writeFileSync(fake, 'not an image at all, just text')
      expect(() => checkHandoutImage(png)).not.toThrow()
      expect(() => checkHandoutImage(fake)).toThrow(/not a PNG/)
      expect(() => checkHandoutImage('relative.png')).toThrow(/absolute/)
      expect(() => checkHandoutImage(dir)).toThrow(/not a file/)
    } finally {
      removeDir(dir)
    }
  })
})

describe('calendar events', () => {
  it('belong to a campaign and sort by day', () => {
    const late = repo.createCalendarEvent(db, c1, { title: 'Festival', day: 545_000, yearly: true })
    const early = repo.createCalendarEvent(db, c1, { title: ' ', day: 544_000.7 })
    expect(early).toMatchObject({ title: 'Event', day: 544_000, yearly: false })
    expect(repo.listCalendarEvents(db, c1).map((e) => e.id)).toEqual([early.id, late.id])
    expect(repo.listCalendarEvents(db, c2)).toEqual([])
    expect(repo.updateCalendarEvent(db, late.id, { day: -5 }).day).toBe(0)
    repo.deleteCalendarEvent(db, late.id)
    expect(repo.listCalendarEvents(db, c1)).toHaveLength(1)
  })
})

describe('sessions and the session log', () => {
  it('number sessions, keep one live session per campaign and log entries', () => {
    const s1 = repo.createSession(db, c1, { title: 'Arrival' })
    const s2 = repo.createSession(db, c1)
    const other = repo.createSession(db, c2)
    expect([s1.number, s2.number, other.number]).toEqual([1, 2, 1])
    expect(s1.prep).toMatchObject({ type: 'doc' })
    expect(repo.listSessions(db, c1).map((s) => s.id)).toEqual([s2.id, s1.id])

    repo.updateSession(db, s1.id, { status: 'live', startedAt: 1 })
    repo.updateSession(db, other.id, { status: 'live' })
    repo.updateSession(db, s2.id, { status: 'live' })
    expect(repo.getSession(db, s1.id)).toMatchObject({ status: 'done' })
    expect(repo.getSession(db, s1.id)!.endedAt).toBeGreaterThan(0)
    expect(repo.getSession(db, s2.id)?.status).toBe('live')
    expect(repo.getSession(db, other.id)?.status).toBe('live')

    const a = repo.addSessionLog(db, { sessionId: s2.id, kind: 'note', text: '  Party reaches Phandalin ', gameTime: 100 })
    const b = repo.addSessionLog(db, { sessionId: s2.id, kind: 'xp', text: 'Awarded 300 XP' })
    expect(a).toMatchObject({ campaignId: c1, text: 'Party reaches Phandalin', gameTime: 100 })
    expect(() => repo.addSessionLog(db, { sessionId: s2.id, kind: 'note', text: '   ' })).toThrow(/empty/)
    expect(repo.updateSessionLog(db, b.id, { text: 'Awarded 350 XP' }).text).toBe('Awarded 350 XP')
    expect(repo.listSessionLog(db, s2.id).map((l) => l.id)).toEqual([a.id, b.id])
    repo.deleteSession(db, s2.id)
    expect(sqlite.prepare('SELECT count(*) AS n FROM session_log').get()).toEqual({ n: 0 })
  })
})
