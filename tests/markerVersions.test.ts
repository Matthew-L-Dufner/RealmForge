/**
 * Phase 23: map markers over time. World pins and zones with dated versions (dates or an era),
 * campaign versions (a copy or a removal), the reads that follow the campaign's day, the past view's
 * simulation, restores and the migration. Synthetic settings only.
 */
import Database from 'better-sqlite3'
import { drizzle } from 'drizzle-orm/better-sqlite3'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import type { WorldDb } from '../src/main/db/client'
import { bundledMigrations, runMigrations } from '../src/main/db/migrate'
import * as repo from '../src/main/db/repo'
import * as schema from '../src/main/db/schema'
import * as timeline from '../src/main/db/timeline'
import { applyBundle, bundleDateIn } from '../src/main/services/bundleImporter'
import { normalizeBundle, readBundleMarkerDate } from '../src/shared/importBundle'
import { areaKeyFor, resourcesAt } from '../src/renderer/lib/gathering'
import { dateToMinutes, harptos } from '../src/shared/calendar'
import type { ZoneRecord } from '../src/shared/domain'
import { defaultGathering, normalizeZoneResources } from '../src/shared/professions'
import {
  campaignVersionOf,
  formatMarkerDate,
  hasWindow,
  inEffectAt,
  mapTimeline,
  markersAt,
  nextChange,
  normalizeMarkerDate,
  routineZones,
  seriesOf,
  seriesVersions,
  splitWindow,
  windowLabel,
  withVersionDefaults,
  type EraSpan,
  type MarkerDate,
  type VersionFields
} from '../src/shared/markerVersions'

const Y = (year: number): MarkerDate => ({ year, month: null, day: null })
const day = (year: number, monthIndex = 0, d = 1) => ({ year, monthIndex, day: d })

let n = 0
function row(p: Partial<VersionFields & { points: number[] }> = {}): VersionFields & { mapId: string; points: number[] } {
  n++
  return {
    id: p.id ?? `r${n}`,
    campaignId: null,
    baseId: null,
    validFrom: null,
    validUntil: null,
    eraId: null,
    removed: false,
    createdAt: n,
    mapId: 'm',
    points: [n, 0, n, 1, n + 1, 1],
    ...p
  }
}

describe('marker dates', () => {
  it('reads years, strings and objects', () => {
    expect(normalizeMarkerDate(1352)).toEqual(Y(1352))
    expect(normalizeMarkerDate(' -40 ')).toEqual(Y(-40))
    expect(normalizeMarkerDate({ year: 1352, month: 3, day: 7 })).toEqual({ year: 1352, month: 3, day: 7 })
    // A day needs a month; nonsense is dropped.
    expect(normalizeMarkerDate({ year: 1352, day: 7 })).toEqual(Y(1352))
    expect(normalizeMarkerDate({ year: 1352, month: -1 })).toEqual(Y(1352))
    expect(normalizeMarkerDate('soon')).toBeNull()
    expect(normalizeMarkerDate(null)).toBeNull()
    expect(normalizeMarkerDate({ year: 1.5 })).toBeNull()
  })

  it('formats dates in the calendar', () => {
    const cal = harptos()
    expect(formatMarkerDate(Y(1352), cal)).toBe('1352 DR')
    expect(formatMarkerDate({ year: 1352, month: 0, day: null }, cal)).toBe(`${cal.months[0]!.name} 1352 DR`)
    expect(formatMarkerDate({ year: 1352, month: 0, day: 3 }, cal)).toBe(`3 ${cal.months[0]!.name} 1352 DR`)
    const eras: EraSpan[] = [{ id: 'e', title: 'The Long Rain', year: 1300, endYear: 1340 }]
    expect(windowLabel(row(), cal, eras)).toBe('Always')
    expect(windowLabel(row({ validFrom: Y(1352) }), cal, eras)).toBe('From 1352 DR')
    expect(windowLabel(row({ validUntil: Y(1352) }), cal, eras)).toBe('Until 1352 DR')
    expect(windowLabel(row({ validFrom: Y(1340), validUntil: Y(1352) }), cal, eras)).toBe('From 1340 DR until 1352 DR')
    expect(windowLabel(row({ eraId: 'e' }), cal, eras)).toBe('During The Long Rain')
  })
})

describe('which version is in effect', () => {
  const eras: EraSpan[] = [
    { id: 'rain', title: 'The Long Rain', year: 1300, endYear: 1340 },
    { id: 'now', title: 'The Now', year: 1341, endYear: null }
  ]

  it('takes from as inclusive and until as the first day gone', () => {
    const r = row({ validFrom: { year: 1350, month: 2, day: null }, validUntil: Y(1352) })
    expect(inEffectAt(r, day(1350, 1, 30), eras)).toBe(false)
    expect(inEffectAt(r, day(1350, 2, 1), eras)).toBe(true)
    expect(inEffectAt(r, day(1351, 11, 30), eras)).toBe(true)
    expect(inEffectAt(r, day(1352, 0, 1), eras)).toBe(false)
    // No day chosen: only versions that start at the beginning.
    expect(inEffectAt(r, null, eras)).toBe(false)
    expect(inEffectAt(row({ validUntil: Y(1352) }), null, eras)).toBe(true)
  })

  it('reads an era as its years, through the end of its last year', () => {
    const r = row({ eraId: 'rain', validFrom: Y(1), validUntil: Y(2) })
    expect(inEffectAt(r, day(1299, 11, 30), eras)).toBe(false)
    expect(inEffectAt(r, day(1300), eras)).toBe(true)
    expect(inEffectAt(r, day(1340, 11, 30), eras)).toBe(true)
    expect(inEffectAt(r, day(1341), eras)).toBe(false)
    expect(inEffectAt(row({ eraId: 'now' }), day(5000), eras)).toBe(true)
    // An era that isn't there (or has no year) leaves the row's own dates.
    expect(inEffectAt(row({ eraId: 'gone', validFrom: Y(10) }), day(5), eras)).toBe(false)
  })

  it('shows one version per series, the campaign copy instead, nothing when removed', () => {
    const wood = row({ id: 'wood', validUntil: Y(1352) })
    const ash = row({ id: 'ash', baseId: 'wood', validFrom: Y(1352) })
    const town = row({ id: 'town' })
    const ownA = row({ id: 'ownA', campaignId: 'A', baseId: 'wood' })
    const goneB = row({ id: 'goneB', campaignId: 'B', baseId: 'town', removed: true })
    const onlyB = row({ id: 'onlyB', campaignId: 'B' })
    const rows = [wood, ash, town, ownA, goneB, onlyB]
    const ids = (campaignId: string | null, at: ReturnType<typeof day> | null) => markersAt(rows, campaignId, at, eras).map((r) => r.id)
    expect(ids(null, day(1351))).toEqual(['wood', 'town'])
    expect(ids(null, day(1352))).toEqual(['ash', 'town'])
    expect(ids(null, null)).toEqual(['wood', 'town'])
    // Campaign A has its own woods, whatever the date.
    expect(ids('A', day(1351))).toEqual(['town', 'ownA'])
    expect(ids('A', day(1360))).toEqual(['town', 'ownA'])
    // Campaign B removed the town and has its own pin; other campaigns' rows never show.
    expect(ids('B', day(1351))).toEqual(['wood', 'onlyB'])
    expect(ids('C', day(1352))).toEqual(['ash', 'town'])
  })

  it('lets the version that starts later win where versions overlap', () => {
    const a = row({ id: 'a', validUntil: Y(1360) })
    const b = row({ id: 'b', baseId: 'a', validFrom: Y(1350) })
    expect(markersAt([a, b], null, day(1355), []).map((r) => r.id)).toEqual(['b'])
    expect(markersAt([a, b], null, day(1340), []).map((r) => r.id)).toEqual(['a'])
  })

  it('lists versions earliest first, finds the next change and the campaign version', () => {
    const a = row({ id: 'a', validUntil: Y(1352) })
    const c = row({ id: 'c', baseId: 'a', validFrom: Y(1360) })
    const b = row({ id: 'b', baseId: 'a', validFrom: Y(1352), validUntil: Y(1360) })
    const own = row({ id: 'own', campaignId: 'A', baseId: 'a' })
    const rows = [c, own, a, b]
    expect(seriesVersions(rows, 'a', []).map((r) => r.id)).toEqual(['a', 'b', 'c'])
    expect(seriesOf(b)).toBe('a')
    expect(nextChange(seriesVersions(rows, 'a', []), day(1351), [])).toEqual(Y(1352))
    expect(nextChange(seriesVersions(rows, 'a', []), day(1352), [])).toEqual(Y(1360))
    expect(nextChange(seriesVersions(rows, 'a', []), day(1360), [])).toBeNull()
    expect(campaignVersionOf(rows, 'a', 'A')?.id).toBe('own')
    expect(campaignVersionOf(rows, 'a', 'B')).toBeNull()
    expect(hasWindow(a)).toBe(true)
    expect(hasWindow(own)).toBe(false)
  })

  it('splits a window only at a date inside it', () => {
    const r = row({ validFrom: Y(1340), validUntil: Y(1360) })
    expect(splitWindow(r, Y(1352), [])).toEqual({
      before: { validFrom: Y(1340), validUntil: Y(1352), eraId: null },
      after: { validFrom: Y(1352), validUntil: Y(1360), eraId: null }
    })
    expect(splitWindow(r, Y(1340), [])).toBeNull()
    expect(splitWindow(r, Y(1360), [])).toBeNull()
    expect(splitWindow(row(), Y(5), [])?.before).toEqual({ validFrom: null, validUntil: Y(5), eraId: null })
    // An era is turned into its dates.
    const e: EraSpan[] = [{ id: 'e', title: 'E', year: 100, endYear: 199 }]
    expect(splitWindow(row({ eraId: 'e' }), Y(150), e)?.after).toEqual({ validFrom: Y(150), validUntil: Y(200), eraId: null })
  })

  it('points every row of a series at the outline shown, for tracker routines', () => {
    const wood = row({ id: 'wood', validUntil: Y(1352), points: [0, 0, 1, 0, 1, 1] })
    const ash = row({ id: 'ash', baseId: 'wood', validFrom: Y(1352), points: [5, 5, 6, 5, 6, 6] })
    const before = routineZones([wood, ash], 'A', day(1351), []).get('m')!
    expect(before).toEqual({ wood: wood.points, ash: wood.points })
    const after = routineZones([wood, ash], 'A', day(1353), []).get('m')!
    expect(after).toEqual({ wood: ash.points, ash: ash.points })
    // A zone the campaign removed has no outline for routines.
    const gone = row({ id: 'gone', campaignId: 'A', baseId: 'wood', removed: true })
    expect(routineZones([wood, ash, gone], 'A', day(1351), []).get('m')).toBeUndefined()
  })

  it('sums up a map over time for the panel', () => {
    const plain = row({ id: 'plain' })
    const wood = row({ id: 'wood', validUntil: Y(1352) })
    const ash = row({ id: 'ash', baseId: 'wood', validFrom: Y(1352) })
    const tower = row({ id: 'tower', validFrom: Y(1360) })
    const bridge = row({ id: 'bridge', validUntil: Y(1400) })
    const ownBridge = row({ id: 'ownBridge', campaignId: 'A', baseId: 'bridge' })
    const goneTown = row({ id: 'goneTown', campaignId: 'A', baseId: 'plain', removed: true })
    const other = row({ id: 'other', campaignId: 'B', baseId: 'wood' })
    const rows = [plain, wood, ash, tower, bridge, ownBridge, goneTown, other]
    const t = mapTimeline(rows, 'A', day(1351), [])
    expect(t.changing.map((s) => [s.key, s.shown?.id, s.next])).toEqual([['wood', 'wood', Y(1352)]])
    expect(t.absent.map((s) => [s.key, s.next])).toEqual([['tower', Y(1360)]])
    expect(t.own.map((r) => r.id)).toEqual(['ownBridge'])
    expect(t.removed.map((r) => r.id)).toEqual(['goneTown'])
    // The World pages: no campaign rows, the bridge is dated too.
    const w = mapTimeline(rows, null, null, [])
    expect(w.changing.map((s) => s.key)).toEqual(['wood', 'bridge'])
    expect(w.own).toEqual([])
  })

  it('counts gathering finds in a zone across its versions', () => {
    const rules = defaultGathering()
    const later = {
      ...row({ id: 'later', baseId: 'first', validFrom: Y(1352) }),
      name: 'Grove',
      points: [0, 0, 100, 0, 100, 100, 0, 100],
      resources: normalizeZoneResources([{ name: 'Moss', profession: 'Herbalism', tier: 'common' }])
    } as unknown as ZoneRecord
    const here = resourcesAt([later], 50, 50, rules)
    expect(here[0]?.zoneId).toBe('first')
    expect(areaKeyFor({ ...rules, escalationArea: 'zone' }, 'sq:1,1', here[0]!.zoneId)).toBe('zone:first')
  })

  it('reads rows from before Phase 23 as plain items', () => {
    const old = { id: 'x', campaignId: null, createdAt: 1 }
    expect(withVersionDefaults(old)).toEqual({ ...old, baseId: null, validFrom: null, validUntil: null, eraId: null, removed: false })
  })
})

describe('markers over time in the world database', () => {
  let sqlite: Database.Database
  let db: WorldDb
  let mapId: string
  let a: string
  let b: string
  const cal = harptos()
  const at = (campaignId: string, year: number) => repo.updateCampaign(db, campaignId, { gameTime: dateToMinutes(cal, year, 0, 1, 8 * 60) })
  const titles = (campaignId: string | null) =>
    repo.listPins(db, mapId, campaignId, campaignId ? repo.campaignDay(db, campaignId) : null).map((p) => p.title)
  const zoneNames = (campaignId: string) => repo.listZones(db, mapId, campaignId, repo.campaignDay(db, campaignId)).map((z) => z.name)

  beforeEach(() => {
    sqlite = new Database(':memory:')
    sqlite.pragma('foreign_keys = ON')
    runMigrations(sqlite)
    db = drizzle(sqlite, { schema })
    repo.ensureWorldRow(db, 'Valdorn')
    a = repo.createCampaign(db, { name: 'Early' }).id
    b = repo.createCampaign(db, { name: 'Late' }).id
    mapId = repo.insertMap(db, {
      name: 'Brindle Vale Map', parentMapId: null, kind: 'image', imagePath: 'maps/m.png', width: 1000, height: 1000, gridType: 'square',
      gridVisible: true, gridSize: 50, gridOffsetX: 0, gridOffsetY: 0, gridColor: '#fff', gridOpacity: 0.2, distancePerCell: 5, distanceUnit: 'ft', vtt: null
    }).id
    at(a, 1340)
    at(b, 1360)
  })
  afterEach(() => sqlite.close())

  it('adds the version columns to pins and zones', () => {
    const names = (t: string) => (sqlite.prepare(`PRAGMA table_info(${t})`).all() as { name: string }[]).map((c) => c.name)
    for (const t of ['map_pins', 'map_zones']) expect(names(t)).toEqual(expect.arrayContaining(['base_id', 'valid_from', 'valid_until', 'era_id', 'removed']))
  })

  it('upgrades a database from the map layers migration', () => {
    const old = new Database(':memory:')
    old.pragma('foreign_keys = ON')
    const all = bundledMigrations()
    runMigrations(old, all.filter((m) => m.name <= '0019_map_layers'))
    const odb = drizzle(old, { schema })
    repo.ensureWorldRow(odb, 'Old')
    // Written as that version did: today's repo also writes later columns (floors).
    const worldId = (old.prepare('SELECT id FROM worlds').get() as { id: string }).id
    const m = { id: 'old-map' }
    old
      .prepare(
        "INSERT INTO maps (id, world_id, name, kind, image_path, width, height, grid_type, created_at, updated_at) VALUES ('old-map', ?, 'Old Map', 'image', 'maps/o.png', 100, 100, 'none', 0, 0)"
      )
      .run(worldId)
    old.prepare("INSERT INTO map_pins (id, map_id, x, y, title, created_at, updated_at) VALUES ('p', ?, 1, 2, 'Old pin', 0, 0)").run(m.id)
    expect(runMigrations(old, all)).toEqual(['0020_marker_versions', '0021_map_floors', '0022_map_media', '0023_wall_vision'])
    const pins = repo.listPins(odb, m.id, null)
    expect(pins).toHaveLength(1)
    expect(pins[0]).toMatchObject({ title: 'Old pin', baseId: null, validFrom: null, validUntil: null, eraId: null, removed: false })
    old.close()
  })

  it('shows each campaign the version of its own date', () => {
    const mill = repo.createPin(db, { mapId, x: 10, y: 10, title: 'Mill', validUntil: Y(1350) } as never)
    expect(mill.validUntil).toEqual(Y(1350))
    const { before, after } = repo.addMarkerVersion(db, 'pin', mill.id, Y(1345))
    expect(before.validUntil).toEqual(Y(1345))
    repo.updatePin(db, after.id, { title: 'Burned mill' })
    const ruin = repo.createPin(db, { mapId, x: 20, y: 20, title: 'Ruin', validFrom: Y(1355) } as never)
    expect(ruin.validFrom).toEqual(Y(1355))
    expect(titles(a)).toEqual(['Mill'])
    expect(titles(b)).toEqual(['Ruin'])
    at(a, 1346)
    expect(titles(a)).toEqual(['Burned mill'])
    // The World pages with no date show the first versions.
    expect(titles(null)).toEqual(['Mill'])
    // Ways in and "On the map" follow the date too.
    const sub = repo.insertMap(db, {
      name: 'Mill Map', parentMapId: mapId, kind: 'image', imagePath: 'maps/s.png', width: 10, height: 10, gridType: 'none', gridVisible: false,
      gridSize: 50, gridOffsetX: 0, gridOffsetY: 0, gridColor: '#fff', gridOpacity: 0.2, distancePerCell: 5, distanceUnit: 'ft', vtt: null
    })
    repo.updatePin(db, after.id, { linkedMapId: sub.id })
    expect(repo.listPinsLinkingTo(db, sub.id, a, repo.campaignDay(db, a)).map((p) => p.id)).toEqual([after.id])
    at(a, 1340)
    expect(repo.listPinsLinkingTo(db, sub.id, a, repo.campaignDay(db, a))).toEqual([])
  })

  it('refuses a version date outside the version and versions of campaign rows', () => {
    const p = repo.createPin(db, { mapId, x: 1, y: 1, title: 'Gate', validFrom: Y(1300), validUntil: Y(1400) } as never)
    expect(() => repo.addMarkerVersion(db, 'pin', p.id, Y(1300))).toThrow(/isn't inside/)
    expect(() => repo.addMarkerVersion(db, 'pin', p.id, Y(1500))).toThrow(/isn't inside/)
    const own = repo.createPin(db, { mapId, x: 1, y: 1, title: 'Camp', campaignId: a })
    expect(() => repo.addMarkerVersion(db, 'pin', own.id, Y(1350))).toThrow(/Only the world/)
    // Campaign rows never take dates.
    const dated = repo.createPin(db, { mapId, x: 1, y: 1, title: 'Tent', campaignId: a, validFrom: Y(1) } as never)
    expect(dated.validFrom).toBeNull()
  })

  it('keeps the scope of items with versions and takes dates off campaign rows', () => {
    const p = repo.createPin(db, { mapId, x: 1, y: 1, title: 'Bridge', validUntil: Y(1400) } as never)
    const later = repo.addMarkerVersion(db, 'pin', p.id, Y(1350)).after
    expect(() => repo.updatePin(db, p.id, { campaignId: a })).toThrow(/versions over time/)
    expect(() => repo.updatePin(db, later.id, { campaignId: a })).toThrow(/versions over time/)
    const copy = repo.campaignMarkerVersion(db, 'pin', p.id, a, false)
    expect(() => repo.updatePin(db, copy.id, { campaignId: null })).toThrow(/versions over time/)
    expect(repo.updatePin(db, copy.id, { validFrom: Y(5) } as never).validFrom).toBeNull()
    // A plain dated world pin that becomes the campaign's loses its dates.
    const lone = repo.createPin(db, { mapId, x: 1, y: 1, title: 'Shrine', validFrom: Y(1300) } as never)
    expect(repo.updatePin(db, lone.id, { campaignId: a })).toMatchObject({ campaignId: a, validFrom: null })
  })

  it('gives a campaign its own version, a removal and the way back', () => {
    const wood = repo.createZone(db, { mapId, points: [0, 0, 100, 0, 100, 100], name: 'Thornwood' })
    const later = repo.addMarkerVersion(db, 'zone', wood.id, Y(1350)).after
    repo.updateZone(db, later.id, { name: 'Ash fields' })
    expect(zoneNames(a)).toEqual(['Thornwood'])
    expect(zoneNames(b)).toEqual(['Ash fields'])
    // Campaign A burns the woods early, on its own copy.
    const copy = repo.campaignMarkerVersion(db, 'zone', wood.id, a, false)
    expect(copy).toMatchObject({ campaignId: a, baseId: wood.id, name: 'Thornwood', removed: false, validFrom: null })
    repo.updateZone(db, copy.id, { name: 'Smouldering wood' })
    expect(zoneNames(a)).toEqual(['Smouldering wood'])
    at(a, 1360)
    expect(zoneNames(a)).toEqual(['Smouldering wood'])
    expect(zoneNames(b)).toEqual(['Ash fields'])
    // Removing reuses the copy; back to the world version drops it.
    expect(repo.campaignMarkerVersion(db, 'zone', later.id, a, true).id).toBe(copy.id)
    expect(zoneNames(a)).toEqual([])
    repo.backToWorldVersion(db, 'zone', copy.id)
    expect(zoneNames(a)).toEqual(['Ash fields'])
    expect(() => repo.backToWorldVersion(db, 'zone', later.id)).toThrow(/isn't a campaign's version/)
    // A removal of a series with no copy yet.
    const gone = repo.campaignMarkerVersion(db, 'zone', later.id, b, true)
    expect(gone).toMatchObject({ campaignId: b, baseId: wood.id, removed: true })
    expect(zoneNames(b)).toEqual([])
    expect(zoneNames(a)).toEqual(['Ash fields'])
  })

  it('closes the gap when a version is deleted and promotes the next first version', () => {
    const p = repo.createPin(db, { mapId, x: 1, y: 1, title: 'One' })
    const two = repo.addMarkerVersion(db, 'pin', p.id, Y(1340)).after
    const three = repo.addMarkerVersion(db, 'pin', two.id, Y(1350)).after
    const copy = repo.campaignMarkerVersion(db, 'pin', two.id, a, false)
    // Deleting the middle version: the first one runs on to 1350.
    repo.deletePin(db, two.id)
    expect(repo.getPin(db, p.id)?.validUntil).toEqual(Y(1350))
    // Deleting the first: the last becomes first, and the campaign copy follows it.
    repo.deletePin(db, p.id)
    expect(repo.getPin(db, three.id)).toMatchObject({ baseId: null, validFrom: Y(1350) })
    expect(repo.getPin(db, copy.id)?.baseId).toBe(three.id)
    // Deleting the last world version leaves the copy as the campaign's own pin; removals go.
    const gone = repo.campaignMarkerVersion(db, 'pin', three.id, b, true)
    repo.deletePin(db, three.id)
    expect(repo.getPin(db, copy.id)?.baseId).toBeNull()
    expect(repo.getPin(db, gone.id)).toBeUndefined()
    expect(titles(a)).toEqual(['One'])
  })

  it('follows an era, and keeps its years when the era goes', () => {
    const era = repo.createHistoryEvent(db, { title: 'The Long Rain', kind: 'era', year: 1330, endYear: 1345 })
    const p = repo.createPin(db, { mapId, x: 1, y: 1, title: 'Flood camp', eraId: era.id } as never)
    expect(p.eraId).toBe(era.id)
    expect(titles(a)).toEqual(['Flood camp'])
    expect(titles(b)).toEqual([])
    repo.updateHistoryEvent(db, era.id, { year: 1350, endYear: 1365 })
    expect(titles(a)).toEqual([])
    expect(titles(b)).toEqual(['Flood camp'])
    repo.deleteHistoryEvent(db, era.id)
    expect(repo.getPin(db, p.id)).toMatchObject({ eraId: null, validFrom: Y(1350), validUntil: Y(1366) })
    expect(titles(b)).toEqual(['Flood camp'])
    // An era id that isn't an era is refused.
    const event = repo.createHistoryEvent(db, { title: 'A storm', kind: 'event', year: 1340 })
    expect(repo.updatePin(db, p.id, { eraId: event.id }).eraId).toBeNull()
  })

  it('moves tracker routines with the zone version in effect', () => {
    const wood = repo.createZone(db, { mapId, points: [0, 0, 10, 0, 10, 10, 0, 10], name: 'Grove' })
    const far = repo.addMarkerVersion(db, 'zone', wood.id, Y(1350)).after
    repo.updateZone(db, far.id, { points: [800, 800, 810, 800, 810, 810, 800, 810] })
    const deer = (campaignId: string) =>
      repo.createTracker(db, campaignId, { mapId, name: 'Deer', x: 805, y: 805, mode: 'wander', speed: 10, routine: { zoneId: wood.id } as never })
    const after = (campaignId: string, id: string) => {
      const start = repo.getCampaign(db, campaignId)!.gameTime!
      repo.tickTrackers(db, campaignId, start, start + 600)
      return repo.listTrackers(db, campaignId).find((x) => x.id === id)!
    }
    // In 1360 the grove is the far outline: the deer stays inside it.
    const late = after(b, deer(b).id)
    expect(late.x).toBeGreaterThanOrEqual(800)
    expect(late.y).toBeGreaterThanOrEqual(800)
    // In 1340 it is the first outline: the deer walks there.
    const early = after(a, deer(a).id)
    expect(early.x).toBeLessThan(800)
  })

  it('keeps campaign versions in snapshots and restores them safely', () => {
    const town = repo.createPin(db, { mapId, x: 5, y: 5, title: 'Hilltop' })
    const copy = repo.campaignMarkerVersion(db, 'pin', town.id, a, false)
    const gone = repo.createZone(db, { mapId, points: [0, 0, 1, 0, 1, 1], name: 'Bog' })
    const removal = repo.campaignMarkerVersion(db, 'zone', gone.id, a, true)
    const snap = timeline.captureSnapshot(db, a)
    expect(snap.pins.find((p) => p.id === copy.id)?.baseId).toBe(town.id)
    // Since the snapshot, the world deleted both items.
    repo.deletePin(db, town.id)
    repo.deleteZone(db, gone.id)
    timeline.restoreSnapshot(db, a, snap)
    expect(repo.getPin(db, copy.id)).toMatchObject({ campaignId: a, baseId: null, title: 'Hilltop' })
    expect(repo.getZone(db, removal.id)).toBeUndefined()
    // Snapshots from before Phase 23 restore as plain items.
    const old = timeline.captureSnapshot(db, a)
    const bare = {
      ...old,
      pins: old.pins.map(({ baseId: _b, validFrom: _f, validUntil: _u, eraId: _e, removed: _r, ...p }) => p)
    } as unknown as typeof old
    timeline.restoreSnapshot(db, a, bare)
    expect(repo.getPin(db, copy.id)).toMatchObject({ baseId: null, removed: false })
  })
})

describe('pins and zones over time in bundles', () => {
  it('reads dates written many ways', () => {
    expect(readBundleMarkerDate(1352)).toEqual({ year: 1352, month: '', day: null })
    expect(readBundleMarkerDate('1352 DR')).toEqual({ year: 1352, month: '', day: null })
    expect(readBundleMarkerDate('-40')).toEqual({ year: -40, month: '', day: null })
    expect(readBundleMarkerDate('Highsun 1352')).toEqual({ year: 1352, month: 'Highsun', day: null })
    expect(readBundleMarkerDate('3 Highsun 1352')).toEqual({ year: 1352, month: 'Highsun', day: 3 })
    expect(readBundleMarkerDate('3rd of Highsun, 1352')).toEqual({ year: 1352, month: 'Highsun', day: 3 })
    expect(readBundleMarkerDate('Highsun 3, 1352')).toEqual({ year: 1352, month: 'Highsun', day: 3 })
    expect(readBundleMarkerDate('1352-03-07')).toEqual({ year: 1352, month: '3', day: 7 })
    expect(readBundleMarkerDate({ year: 1352, month: 3, day: 7 })).toEqual({ year: 1352, month: '3', day: 7 })
    expect(readBundleMarkerDate({ year: 1352, month: 'Highsun' })).toEqual({ year: 1352, month: 'Highsun', day: null })
    expect(readBundleMarkerDate('soon')).toBeNull()
    expect(readBundleMarkerDate({ month: 3 })).toBeNull()
  })

  it('finds months in the world calendar', () => {
    const cal = harptos()
    const first = cal.months[0]!.name
    const w: string[] = []
    expect(bundleDateIn(cal, { year: 1352, month: first, day: 3 }, w, 'Pin')).toEqual({ year: 1352, month: 0, day: 3 })
    expect(bundleDateIn(cal, { year: 1352, month: '2', day: null }, w, 'Pin')).toEqual({ year: 1352, month: 1, day: null })
    expect(w).toEqual([])
    expect(bundleDateIn(cal, { year: 1352, month: 'Nevermonth', day: 3 }, w, 'Pin')).toEqual({ year: 1352, month: null, day: null })
    expect(bundleDateIn(cal, { year: 1352, month: first, day: 99 }, w, 'Pin')).toEqual({ year: 1352, month: 0, day: null })
    expect(w).toHaveLength(2)
  })

  it('normalizes dates, eras and versions, and makes zones world zones by default', () => {
    const { bundle, warnings } = normalizeBundle({
      maps: [
        {
          name: 'Brindle Vale Map',
          pins: [
            { title: 'Mill', x: 1, y: 2, until: 1352, versions: [{ from: 1352, title: 'Burned mill' }, { from: 1360, removed: true }, { title: 'No date' }] },
            { title: 'Camp', x: 1, y: 2, era: 'The Long Rain', from: 'whenever' }
          ],
          zones: [{ name: 'Grove', points: [0, 0, 1, 0, 1, 1], changes: [{ since: '1352', name: 'Ash', points: [5, 5] }] }]
        }
      ]
    })
    const [mill, camp] = bundle.maps[0]!.pins
    expect(mill).toMatchObject({ until: { year: 1352, month: '', day: null } })
    expect(mill!.versions).toEqual([
      { from: { year: 1352, month: '', day: null }, removed: false, title: 'Burned mill' },
      { from: { year: 1360, month: '', day: null }, removed: true }
    ])
    expect(camp).toMatchObject({ era: 'The Long Rain' })
    expect(camp!.from).toBeUndefined()
    const zone = bundle.maps[0]!.zones[0]!
    expect(zone.campaignOnly).toBe(false)
    // Two points aren't a zone outline: the version keeps the shape before it.
    expect(zone.versions).toEqual([{ from: { year: 1352, month: '', day: null }, removed: false, name: 'Ash' }])
    expect(warnings.join(' ')).toMatch(/without "from"/)
    expect(warnings.join(' ')).toMatch(/"whenever" isn't a date/)
    // Pins and zones without dates have none of the fields.
    expect(Object.keys(normalizeBundle({ maps: [{ name: 'M', pins: [{ title: 'P', x: 1, y: 1 }] }] }).bundle.maps[0]!.pins[0]!)).not.toContain('versions')
  })

  let sqlite: Database.Database
  let db: WorldDb
  let mapId: string
  let early: string
  let late: string
  const cal = harptos()
  const month = cal.months[2]!.name
  beforeEach(() => {
    sqlite = new Database(':memory:')
    sqlite.pragma('foreign_keys = ON')
    runMigrations(sqlite)
    db = drizzle(sqlite, { schema })
    repo.ensureWorldRow(db, 'Valdorn')
    early = repo.createCampaign(db, { name: 'Early' }).id
    late = repo.createCampaign(db, { name: 'Late' }).id
    repo.updateCampaign(db, early, { gameTime: dateToMinutes(cal, 1345, 0, 1, 0) })
    repo.updateCampaign(db, late, { gameTime: dateToMinutes(cal, 1365, 0, 1, 0) })
    mapId = repo.insertMap(db, {
      name: 'Brindle Vale Map', parentMapId: null, kind: 'image', imagePath: 'maps/m.png', width: 1000, height: 1000, gridType: 'square',
      gridVisible: true, gridSize: 50, gridOffsetX: 0, gridOffsetY: 0, gridColor: '#fff', gridOpacity: 0.2, distancePerCell: 5, distanceUnit: 'ft', vtt: null
    }).id
  })
  afterEach(() => sqlite.close())
  const shown = (campaignId: string, kind: 'pin' | 'zone' = 'pin') =>
    (kind === 'pin'
      ? repo.listPins(db, mapId, campaignId, repo.campaignDay(db, campaignId)).map((p) => p.title)
      : repo.listZones(db, mapId, campaignId, repo.campaignDay(db, campaignId)).map((z) => z.name)
    ).sort()
  const importIt = (raw: unknown, campaignId: string | null = early) => applyBundle(db, '', campaignId, normalizeBundle(raw).bundle)

  it('writes dated pins and zones with their versions, eras and removals', () => {
    const res = importIt({
      history: [{ title: 'The Long Rain', kind: 'era', year: 1340, endYear: 1349 }],
      maps: [
        {
          name: 'Brindle Vale Map',
          pins: [
            {
              title: 'Mill Ford',
              x: 100,
              y: 100,
              category: 'quest',
              versions: [
                { from: `1 ${month} 1350`, title: 'Burned mill', x: 120 },
                { from: 1355, removed: true },
                { from: 1362, title: 'New mill' }
              ]
            },
            { title: 'Flood camp', x: 300, y: 300, era: 'the long rain' },
            { title: 'Tower', x: 500, y: 500, from: 1360, until: 1350 },
            { title: 'Tent', x: 1, y: 1, campaignOnly: true, from: 1300 }
          ],
          zones: [{ name: 'Thornwood', points: [0, 0, 100, 0, 100, 100], versions: [{ from: 1350, name: 'Ash fields', table: 'Nope' }] }]
        }
      ]
    })
    // The dated quest pin is the world's; the campaign-only tent loses its date.
    expect(res.warnings.join(' ')).toMatch(/Tent.*belongs to the campaign/)
    expect(res.warnings.join(' ')).toMatch(/Tower.*ends .* before it starts/)
    expect(res.warnings.join(' ')).toMatch(/table "Nope" was not found/)
    // The tower starts in 1360 (its end before that was dropped), so 1345 doesn't see it yet.
    expect(shown(early)).toEqual(['Flood camp', 'Mill Ford', 'Tent'])
    expect(shown(late)).toEqual(['New mill', 'Tower'])
    repo.updateCampaign(db, late, { gameTime: dateToMinutes(cal, 1351, 0, 1, 0) })
    expect(shown(late)).toEqual(['Burned mill'])
    expect(repo.listPins(db, mapId, late, repo.campaignDay(db, late)).find((p) => p.title === 'Burned mill')?.x).toBe(120)
    repo.updateCampaign(db, late, { gameTime: dateToMinutes(cal, 1357, 0, 1, 0) })
    expect(shown(late)).toEqual([])
    // The camp follows the era; the mill's versions are one series.
    const camp = repo.pinRows(db, mapId, null).find((p) => p.title === 'Flood camp')!
    expect(camp.eraId).toBeTruthy()
    const rows = repo.pinRows(db, mapId, null)
    const first = rows.find((p) => p.title === 'Mill Ford')!
    expect(rows.filter((p) => p.baseId === first.id).map((p) => p.title).sort()).toEqual(['Burned mill', 'New mill'])
    expect(first.validUntil).toEqual({ year: 1350, month: 2, day: 1 })
    expect(shown(early, 'zone')).toEqual(['Thornwood'])
    expect(shown(late, 'zone')).toEqual(['Ash fields'])
  })

  it('gives dates to a plain pin or zone of the same name when imported again, but never twice', () => {
    importIt({ maps: [{ name: 'Brindle Vale Map', pins: [{ title: 'Gate', x: 1, y: 1 }], zones: [{ name: 'Bog', points: [0, 0, 1, 0, 1, 1] }] }] })
    const again = {
      maps: [
        {
          name: 'Brindle Vale Map',
          pins: [{ title: 'Gate', x: 1, y: 1, versions: [{ from: 1350, title: 'Broken gate' }] }],
          zones: [{ name: 'Bog', points: [0, 0, 1, 0, 1, 1], until: 1350 }]
        }
      ]
    }
    importIt(again)
    importIt(again)
    expect(repo.pinRows(db, mapId, null).map((p) => p.title)).toEqual(['Gate', 'Broken gate'])
    expect(shown(late)).toEqual(['Broken gate'])
    expect(shown(early, 'zone')).toEqual(['Bog'])
    expect(shown(late, 'zone')).toEqual([])
  })
})
