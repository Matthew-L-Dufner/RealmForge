/**
 * Map markers over time (Phase 23): world pins and zones with dated versions, and campaign
 * versions of them.
 *
 * - A world pin or zone may have a window: `validFrom` / `validUntil` (dates of the world calendar;
 *   `until` is the first date it is gone) or `eraId` (a World History era, from its first year to
 *   the end of its last).
 * - A **series** is an item and its later versions: a version's `baseId` names the first one.
 * - A campaign row with `baseId` set is that campaign's own version of a world series: it replaces
 *   every version of it in that campaign, or hides it (`removed`).
 *
 * Pure: Main filters every read with `markersAt`; the renderer labels versions with the same helpers.
 */
import { formatYear, type CalendarConfig } from './calendar'

/** A date of the world calendar: a year, optionally a month (index) and a day (1-based). */
export interface MarkerDate {
  year: number
  /** Month index (0-based), or null for the whole year. */
  month: number | null
  /** 1-based day of the month, or null for the whole month. */
  day: number | null
}

/** A day of the calendar, as `minutesToDate` gives it. */
export interface MarkerPoint {
  year: number
  monthIndex: number
  day: number
}

/** The version fields every pin and zone row carries. */
export interface VersionFields {
  id: string
  campaignId: string | null
  /** The first item of the series this row is a later version of, or (campaign rows) the world series it replaces. */
  baseId: string | null
  validFrom: MarkerDate | null
  validUntil: MarkerDate | null
  /** A World History era the item lasts for (its own dates are then ignored). */
  eraId: string | null
  /** Campaign rows only: the world series is gone in this campaign. */
  removed: boolean
  createdAt: number
}

/** The parts of an era the windows need. */
export interface EraSpan {
  id: string
  title: string
  year: number | null
  /** Last year (null = still going). */
  endYear: number | null
}

/** A window of time: from (inclusive) and until (the first date it is gone); null = no limit. */
export interface MarkerWindow {
  from: MarkerDate | null
  until: MarkerDate | null
}

const YEAR_LIMIT = 1_000_000

/** Cleans a stored or typed date: a year, `{ year, month, day }` or a year string. */
export function normalizeMarkerDate(v: unknown): MarkerDate | null {
  if (v === null || v === undefined || v === '') return null
  if (typeof v === 'number' || typeof v === 'string') {
    const n = typeof v === 'number' ? v : /^\s*-?\d+\s*$/.test(v) ? Number(v) : NaN
    return Number.isInteger(n) && Math.abs(n) <= YEAR_LIMIT ? { year: n, month: null, day: null } : null
  }
  if (typeof v !== 'object' || Array.isArray(v)) return null
  const o = v as Record<string, unknown>
  const year = Number(o.year)
  if (!Number.isInteger(year) || Math.abs(year) > YEAR_LIMIT) return null
  const m = o.month === null || o.month === undefined || o.month === '' ? null : Number(o.month)
  const month = m !== null && Number.isInteger(m) && m >= 0 && m < 100 ? m : null
  const d = month === null || o.day === null || o.day === undefined || o.day === '' ? null : Number(o.day)
  const day = d !== null && Number.isInteger(d) && d >= 1 && d <= 1000 ? d : null
  return { year, month, day }
}

/** The day a date starts on: a year starts on its first month's first day. */
function startOf(d: MarkerDate): MarkerPoint {
  return { year: d.year, monthIndex: d.month ?? 0, day: d.day ?? 1 }
}

function comparePoints(a: MarkerPoint, b: MarkerPoint): number {
  return a.year - b.year || a.monthIndex - b.monthIndex || a.day - b.day
}

/** -1, 0 or 1: where date `a` starts against date `b`. */
export function compareMarkerDates(a: MarkerDate, b: MarkerDate): number {
  return Math.sign(comparePoints(startOf(a), startOf(b)))
}

/** The day a point in time falls on, as a marker date (for "add a version today"). */
export function markerDateOf(p: MarkerPoint): MarkerDate {
  return { year: p.year, month: p.monthIndex, day: p.day }
}

/** Has the row a window of its own (dates or an era)? */
export function hasWindow(r: Pick<VersionFields, 'validFrom' | 'validUntil' | 'eraId'>): boolean {
  return r.validFrom !== null || r.validUntil !== null || r.eraId !== null
}

/** The row's window: its era's years when it has one (and the era is dated), else its own dates. */
export function windowOf(r: Pick<VersionFields, 'validFrom' | 'validUntil' | 'eraId'>, eras: readonly EraSpan[]): MarkerWindow {
  if (r.eraId) {
    const era = eras.find((e) => e.id === r.eraId)
    if (era && era.year !== null)
      return {
        from: { year: era.year, month: null, day: null },
        until: era.endYear !== null ? { year: Math.max(era.year, era.endYear) + 1, month: null, day: null } : null
      }
  }
  return { from: r.validFrom, until: r.validUntil }
}

/**
 * Is the row in effect on that day? With no day (the World pages before a date is chosen) only
 * versions that start at the beginning are.
 */
export function inEffectAt(
  r: Pick<VersionFields, 'validFrom' | 'validUntil' | 'eraId'>,
  at: MarkerPoint | null,
  eras: readonly EraSpan[]
): boolean {
  const w = windowOf(r, eras)
  if (!at) return w.from === null
  if (w.from && comparePoints(at, startOf(w.from)) < 0) return false
  if (w.until && comparePoints(at, startOf(w.until)) >= 0) return false
  return true
}

/** The series a row belongs to: the first item's id. */
export function seriesOf(r: Pick<VersionFields, 'id' | 'baseId'>): string {
  return r.baseId ?? r.id
}

/** Does `a` start later than `b` (no start = the beginning; a tie goes to the newer row)? */
function startsLater(a: VersionFields, b: VersionFields, eras: readonly EraSpan[]): boolean {
  const fa = windowOf(a, eras).from
  const fb = windowOf(b, eras).from
  const c = fa && fb ? compareMarkerDates(fa, fb) : fa ? 1 : fb ? -1 : 0
  return c !== 0 ? c > 0 : a.createdAt > b.createdAt
}

/**
 * The rows a campaign (or the World pages, `campaignId` null) sees on a day: for each world series
 * the version in effect (the one that starts latest when several are), unless the campaign has its
 * own version of it (shown instead, or nothing when it is removed); and the campaign's own rows.
 * Rows of other campaigns are left out. The order of `rows` is kept.
 */
export function markersAt<T extends VersionFields>(
  rows: readonly T[],
  campaignId: string | null,
  at: MarkerPoint | null,
  eras: readonly EraSpan[]
): T[] {
  const taken = new Set<string>()
  if (campaignId) for (const r of rows) if (r.campaignId === campaignId && r.baseId) taken.add(r.baseId)
  const best = new Map<string, T>()
  for (const r of rows) {
    if (r.campaignId !== null) continue
    const key = seriesOf(r)
    if (taken.has(key) || !inEffectAt(r, at, eras)) continue
    const cur = best.get(key)
    if (!cur || startsLater(r, cur, eras)) best.set(key, r)
  }
  return rows.filter((r) =>
    r.campaignId === null ? best.get(seriesOf(r)) === r : campaignId !== null && r.campaignId === campaignId && !r.removed
  )
}

/** The world versions of a series, earliest first. */
export function seriesVersions<T extends VersionFields>(rows: readonly T[], key: string, eras: readonly EraSpan[]): T[] {
  return rows
    .filter((r) => r.campaignId === null && seriesOf(r) === key)
    .sort((a, b) => (a === b ? 0 : startsLater(a, b, eras) ? 1 : -1))
}

/** The campaign's own version of a world series (a copy or a removal), if it has one. */
export function campaignVersionOf<T extends VersionFields>(rows: readonly T[], key: string, campaignId: string | null): T | null {
  if (!campaignId) return null
  return rows.find((r) => r.campaignId === campaignId && r.baseId === key) ?? null
}

/** The first date after `at` when the series changes on the map (a version starts or ends), or null. */
export function nextChange(versions: readonly VersionFields[], at: MarkerPoint | null, eras: readonly EraSpan[]): MarkerDate | null {
  let next: MarkerDate | null = null
  for (const r of versions) {
    const w = windowOf(r, eras)
    for (const d of [w.from, w.until]) {
      if (!d) continue
      if (at && comparePoints(startOf(d), at) <= 0) continue
      if (!next || compareMarkerDates(d, next) < 0) next = d
    }
  }
  return next
}

/**
 * Splits a version at a date: it ends there and a copy starts there. Null when the date isn't
 * inside the version's window (it would leave one part empty).
 */
export function splitWindow(
  r: Pick<VersionFields, 'validFrom' | 'validUntil' | 'eraId'>,
  at: MarkerDate,
  eras: readonly EraSpan[]
): { before: Pick<VersionFields, 'validFrom' | 'validUntil' | 'eraId'>; after: Pick<VersionFields, 'validFrom' | 'validUntil' | 'eraId'> } | null {
  const w = windowOf(r, eras)
  if (w.from && compareMarkerDates(at, w.from) <= 0) return null
  if (w.until && compareMarkerDates(at, w.until) >= 0) return null
  return {
    before: { validFrom: w.from, validUntil: at, eraId: null },
    after: { validFrom: at, validUntil: w.until, eraId: null }
  }
}

/** "3 Highsun 1352", "Highsun 1352" or "1352" in the world calendar. */
export function formatMarkerDate(d: MarkerDate, cal: CalendarConfig): string {
  const year = formatYear(cal, d.year)
  const month = d.month !== null ? cal.months[d.month]?.name : undefined
  if (!month) return year
  return d.day !== null ? `${d.day} ${month} ${year}` : `${month} ${year}`
}

/** "Always", "From 1352", "Until 1352", "From 1340 until 1352" or "During <era>". */
export function windowLabel(r: Pick<VersionFields, 'validFrom' | 'validUntil' | 'eraId'>, cal: CalendarConfig, eras: readonly EraSpan[]): string {
  if (r.eraId) {
    const era = eras.find((e) => e.id === r.eraId)
    if (era) return `During ${era.title || 'an era'}`
  }
  const w = windowOf(r, eras)
  if (w.from && w.until) return `From ${formatMarkerDate(w.from, cal)} until ${formatMarkerDate(w.until, cal)}`
  if (w.from) return `From ${formatMarkerDate(w.from, cal)}`
  if (w.until) return `Until ${formatMarkerDate(w.until, cal)}`
  return 'Always'
}

/**
 * Zone outlines for tracker routines: every row id of a series (any version or a campaign copy)
 * maps to the outline of the version shown, so a routine set on one version follows the zone.
 */
export function routineZones(
  rows: readonly (VersionFields & { mapId: string; points: number[] })[],
  campaignId: string | null,
  at: MarkerPoint | null,
  eras: readonly EraSpan[]
): Map<string, Record<string, number[]>> {
  const shown = new Map<string, number[]>()
  for (const z of markersAt(rows, campaignId, at, eras)) shown.set(seriesOf(z), z.points)
  const out = new Map<string, Record<string, number[]>>()
  for (const z of rows) {
    if (z.campaignId !== null && z.campaignId !== campaignId) continue
    const points = shown.get(seriesOf(z))
    if (!points) continue
    const rec = out.get(z.mapId) ?? {}
    rec[z.id] = points
    out.set(z.mapId, rec)
  }
  return out
}

/** Rows from before Phase 23 (older snapshots and files) have no version fields: they are plain items. */
export function withVersionDefaults<T extends object>(r: T): T & Omit<VersionFields, 'id' | 'campaignId' | 'createdAt'> {
  const o = r as Partial<VersionFields>
  return {
    ...r,
    baseId: o.baseId ?? null,
    validFrom: normalizeMarkerDate(o.validFrom),
    validUntil: normalizeMarkerDate(o.validUntil),
    eraId: o.eraId ?? null,
    removed: o.removed ?? false
  }
}

/** The eras of World History entries, for windows that follow an era. */
export function erasFrom(entries: readonly { id: string; title: string; kind: string; year: number | null; endYear: number | null }[]): EraSpan[] {
  return entries.filter((e) => e.kind === 'era').map((e) => ({ id: e.id, title: e.title, year: e.year, endYear: e.endYear }))
}

/** A stable key for a day (null = no day chosen), to notice when the day markers are read for changes. */
export const dayKey = (p: MarkerPoint | null): string => (p ? `${p.year}/${p.monthIndex}/${p.day}` : '-')

/** A date as the first day it covers. */
export const pointOf = (d: MarkerDate | null): MarkerPoint | null => (d ? { year: d.year, monthIndex: d.month ?? 0, day: d.day ?? 1 } : null)

/** One world item on a map with everything *Map over time* says about it. */
export interface SeriesSummary<T extends VersionFields> {
  key: string
  /** World versions, earliest first. */
  versions: T[]
  /** The world version shown on the day; null = not on the map. */
  shown: T | null
  /** The next date the world's version changes (null = none ahead). */
  next: MarkerDate | null
}

/**
 * The map's items over time for *Map over time*: world items with dates or several versions (`changing` while
 * one is shown, `absent` while none is), and the open campaign's own versions and removals.
 */
export function mapTimeline<T extends VersionFields>(
  rows: readonly T[],
  campaignId: string | null,
  at: MarkerPoint | null,
  eras: readonly EraSpan[]
): { changing: SeriesSummary<T>[]; absent: SeriesSummary<T>[]; own: T[]; removed: T[] } {
  const world = rows.filter((r) => r.campaignId === null)
  const keys: string[] = []
  for (const r of world) if (!keys.includes(seriesOf(r))) keys.push(seriesOf(r))
  const changing: SeriesSummary<T>[] = []
  const absent: SeriesSummary<T>[] = []
  for (const key of keys) {
    const versions = seriesVersions(world, key, eras)
    // An item the campaign has its own version of is listed with the campaign's versions instead.
    if (campaignId && campaignVersionOf(rows, key, campaignId)) continue
    if (versions.length < 2 && !versions.some(hasWindow)) continue
    const shown = markersAt(versions, null, at, eras)[0] ?? null
    ;(shown ? changing : absent).push({ key, versions, shown, next: nextChange(versions, at, eras) })
  }
  const mine = campaignId ? rows.filter((r) => r.campaignId === campaignId && r.baseId) : []
  return { changing, absent, own: mine.filter((r) => !r.removed), removed: mine.filter((r) => r.removed) }
}
