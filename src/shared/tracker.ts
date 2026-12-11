/**
 * NPC & monster tracker: where tracked tokens move when in-game time passes. Pure (no Node or
 * DOM): Main runs it when the clock moves, the renderer uses it for previews and labels.
 */
import type { MapPoint, OperationRecord, FiredStep, ScheduleStop, TrackerMode, TrackerRecord, TrackerRoutine } from './domain'
import { MINUTES_PER_DAY } from './calendar'

export const DEFAULT_ROUTINE: TrackerRoutine = {
  path: [],
  loop: true,
  schedule: [],
  anchor: null,
  zoneId: null,
  wanderRadius: 60,
  followDistance: 15,
  fleeBloodied: false
}

/** 5e travel paces in feet per minute (2, 3 and 4 mph). */
export const PACES = [
  { id: 'slow', label: 'Slow', speed: 176 },
  { id: 'normal', label: 'Normal', speed: 264 },
  { id: 'fast', label: 'Fast', speed: 352 }
] as const

export const TRACKER_MODE_META: Record<TrackerMode, { label: string; hint: string }> = {
  idle: { label: 'Stay put', hint: 'Doesn’t move on its own.' },
  patrol: { label: 'Patrol', hint: 'Walks a path of waypoints, looping or back and forth.' },
  schedule: { label: 'Daily schedule', hint: 'Heads to the stop for the current time of day.' },
  guard: { label: 'Guard a post', hint: 'Returns to its post when moved away.' },
  wander: { label: 'Wander', hint: 'Roams inside a zone, or around its post.' },
  follow: { label: 'Follow the party', hint: 'Keeps close to the party token.' }
}

export const TRACKER_COLORS = ['#ef4444', '#f59e0b', '#a78bfa', '#22d3ee', '#3fb27f', '#f472b6', '#94a3b8'] as const

/** Feet in one map distance unit ("ft", "m", "mi", "km"); unknown units count as feet. */
export function feetPerUnit(unit: string): number {
  const u = unit.trim().toLowerCase()
  if (u === 'm' || u.startsWith('meter') || u.startsWith('metre')) return 3.28084
  if (u === 'km' || u.startsWith('kilomet')) return 3280.84
  if (u === 'mi' || u.startsWith('mile')) return 5280
  return 1
}

export interface MapScale {
  gridSize: number
  distancePerCell: number
  distanceUnit: string
}

/** Map pixels per foot. */
export function pxPerFoot(map: MapScale): number {
  const feetPerCell = map.distancePerCell * feetPerUnit(map.distanceUnit)
  return map.gridSize > 0 && feetPerCell > 0 ? map.gridSize / feetPerCell : 1
}

export function normalizeRoutine(r: Partial<TrackerRoutine> | null | undefined): TrackerRoutine {
  return { ...DEFAULT_ROUTINE, ...(r ?? {}) }
}

const dist = (a: MapPoint, b: MapPoint) => Math.hypot(a.x - b.x, a.y - b.y)

/** Moves from `a` toward `b` by at most `step`. */
export function moveToward(a: MapPoint, b: MapPoint, step: number): MapPoint {
  const d = dist(a, b)
  if (d <= step || d === 0) return { x: b.x, y: b.y }
  return { x: a.x + ((b.x - a.x) * step) / d, y: a.y + ((b.y - a.y) * step) / d }
}

/** Length of one patrol cycle: closed loop, or there and back. */
export function patrolCycle(path: MapPoint[], loop: boolean): number {
  if (path.length < 2) return 0
  let len = 0
  for (let i = 1; i < path.length; i++) len += dist(path[i - 1]!, path[i]!)
  return loop ? len + dist(path[path.length - 1]!, path[0]!) : len * 2
}

/** Position after walking `progress` pixels along a patrol (wraps around the cycle). */
export function positionOnPatrol(path: MapPoint[], loop: boolean, progress: number): MapPoint | null {
  if (path.length === 0) return null
  if (path.length === 1) return { ...path[0]! }
  const cycle = patrolCycle(path, loop)
  if (cycle <= 0) return { ...path[0]! }
  const pts = loop ? [...path, path[0]!] : [...path, ...path.slice(0, -1).reverse()]
  let left = ((progress % cycle) + cycle) % cycle
  for (let i = 1; i < pts.length; i++) {
    const a = pts[i - 1]!
    const b = pts[i]!
    const d = dist(a, b)
    if (left <= d) return d === 0 ? { ...a } : { x: a.x + ((b.x - a.x) * left) / d, y: a.y + ((b.y - a.y) * left) / d }
    left -= d
  }
  return { ...pts[pts.length - 1]! }
}

/** The schedule stop in effect at a minute of the day (the last one that started; wraps to yesterday's). */
export function activeStop(schedule: ScheduleStop[], minuteOfDay: number): ScheduleStop | null {
  if (schedule.length === 0) return null
  const sorted = [...schedule].sort((a, b) => a.minute - b.minute)
  let cur = sorted[sorted.length - 1]!
  for (const s of sorted) if (s.minute <= minuteOfDay) cur = s
  return cur
}

export function minuteOfDay(gameMinutes: number): number {
  return ((Math.floor(gameMinutes) % MINUTES_PER_DAY) + MINUTES_PER_DAY) % MINUTES_PER_DAY
}

/** Deterministic 0..1 random numbers from a string seed (mulberry32 over a string hash). */
export function seededRandom(seed: string): () => number {
  let h = 1779033703 ^ seed.length
  for (let i = 0; i < seed.length; i++) {
    h = Math.imul(h ^ seed.charCodeAt(i), 3432918353)
    h = (h << 13) | (h >>> 19)
  }
  let a = h >>> 0
  return () => {
    a = (a + 0x6d2b79f5) | 0
    let t = Math.imul(a ^ (a >>> 15), 1 | a)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

export function pointInPolygon(p: MapPoint, points: number[]): boolean {
  let inside = false
  for (let i = 0, j = points.length - 2; i < points.length; j = i, i += 2) {
    const xi = points[i]!
    const yi = points[i + 1]!
    const xj = points[j]!
    const yj = points[j + 1]!
    if (yi > p.y !== yj > p.y && p.x < ((xj - xi) * (p.y - yi)) / (yj - yi) + xi) inside = !inside
  }
  return inside
}

/** A random point inside a polygon (or its first vertex if sampling fails). */
export function randomPointInPolygon(points: number[], rand: () => number): MapPoint | null {
  if (points.length < 6) return null
  let minX = Infinity
  let minY = Infinity
  let maxX = -Infinity
  let maxY = -Infinity
  for (let i = 0; i < points.length; i += 2) {
    minX = Math.min(minX, points[i]!)
    maxX = Math.max(maxX, points[i]!)
    minY = Math.min(minY, points[i + 1]!)
    maxY = Math.max(maxY, points[i + 1]!)
  }
  for (let n = 0; n < 50; n++) {
    const p = { x: minX + rand() * (maxX - minX), y: minY + rand() * (maxY - minY) }
    if (pointInPolygon(p, points)) return p
  }
  return { x: points[0]!, y: points[1]! }
}

/** Minutes a wanderer keeps the same destination before picking a new one. */
export const WANDER_INTERVAL = 60

export interface TickWorld {
  map: MapScale & { width: number; height: number }
  /** Party token on this map, if placed. */
  party: MapPoint | null
  /** Encounter zone polygons on this map by id. */
  zones: Record<string, number[]>
  /** Is this tracker's creature Bloodied in the running encounter? */
  bloodied: boolean
}

export interface TrackerStep {
  x: number
  y: number
  progress: number
  fleeing: boolean
}

const clampTo = (p: MapPoint, w: number, h: number): MapPoint => ({ x: Math.min(w, Math.max(0, p.x)), y: Math.min(h, Math.max(0, p.y)) })

/** Where a tracker is at `to`, having been where it is at `from`. Time going back moves nothing. */
export function stepTracker(t: Pick<TrackerRecord, 'id' | 'x' | 'y' | 'mode' | 'speed' | 'progress' | 'routine'>, from: number, to: number, world: TickWorld): TrackerStep {
  const r = normalizeRoutine(t.routine)
  const here = { x: t.x, y: t.y }
  const minutes = to - from
  const out = { x: t.x, y: t.y, progress: t.progress, fleeing: false }
  if (!(minutes > 0)) return out
  const ppf = pxPerFoot(world.map)
  const step = Math.max(0, t.speed) * ppf * minutes
  const go = (target: MapPoint | null, stopShort = 0) => {
    if (!target) return out
    const d = dist(here, target)
    const p = d <= stopShort ? here : moveToward(here, target, Math.min(step, d - stopShort))
    const c = clampTo(p, world.map.width, world.map.height)
    return { ...out, x: c.x, y: c.y }
  }

  if (r.fleeBloodied && world.bloodied && world.party) {
    const d = dist(here, world.party)
    const away = d === 0 ? { x: here.x + 1, y: here.y } : { x: here.x + ((here.x - world.party.x) / d) * step, y: here.y + ((here.y - world.party.y) / d) * step }
    const c = clampTo(away, world.map.width, world.map.height)
    return { ...out, x: c.x, y: c.y, fleeing: true }
  }

  switch (t.mode) {
    case 'patrol': {
      if (r.path.length === 0) return out
      const start = positionOnPatrol(r.path, r.loop, t.progress)!
      // Moved off its route (dragged, or just given one): walk back to where it left off first.
      const off = dist(here, start)
      if (off > 1) {
        if (off >= step) return go(start)
        const progress = t.progress + (step - off)
        const p = positionOnPatrol(r.path, r.loop, progress)!
        return { ...out, x: p.x, y: p.y, progress: wrap(progress, patrolCycle(r.path, r.loop)) }
      }
      const progress = t.progress + step
      const p = positionOnPatrol(r.path, r.loop, progress)!
      return { ...out, x: p.x, y: p.y, progress: wrap(progress, patrolCycle(r.path, r.loop)) }
    }
    case 'schedule': {
      const s = activeStop(r.schedule, minuteOfDay(to))
      return go(s)
    }
    case 'guard':
      return go(r.anchor)
    case 'wander': {
      const rand = seededRandom(`${t.id}:${Math.floor(to / WANDER_INTERVAL)}`)
      const zone = r.zoneId ? world.zones[r.zoneId] : undefined
      let target: MapPoint | null = zone ? randomPointInPolygon(zone, rand) : null
      if (!target) {
        const c = r.anchor ?? here
        const a = rand() * Math.PI * 2
        const rad = Math.sqrt(rand()) * Math.max(0, r.wanderRadius) * ppf
        target = { x: c.x + Math.cos(a) * rad, y: c.y + Math.sin(a) * rad }
      }
      return go(target)
    }
    case 'follow':
      return go(world.party, Math.max(0, r.followDistance) * ppf)
    default:
      return out
  }
}

const wrap = (p: number, cycle: number) => (cycle > 0 ? ((p % cycle) + cycle) % cycle : 0)

/** Steps whose deadline falls in (from, to] and that aren't done or fired yet. Time going back fires nothing. */
export function dueSteps(ops: OperationRecord[], from: number, to: number): FiredStep[] {
  if (!(to > from)) return []
  const out: FiredStep[] = []
  for (const op of ops) {
    if (op.status === 'done' || op.status === 'failed') continue
    for (const s of op.steps) {
      if (s.done || s.firedAt !== null || s.dueAt === null) continue
      if (s.dueAt > from && s.dueAt <= to) out.push({ operationId: op.id, operationName: op.name, stepId: s.id, stepTitle: s.title, dueAt: s.dueAt })
    }
  }
  return out.sort((a, b) => a.dueAt - b.dueAt)
}

/** A short status line for the DM ("Patrolling · 4 waypoints", "Heading to Tavern (18:00)"). */
export function trackerStatus(t: Pick<TrackerRecord, 'mode' | 'routine'>, now: number | null): string {
  const r = normalizeRoutine(t.routine)
  switch (t.mode) {
    case 'patrol':
      return r.path.length < 2 ? 'Patrol: add at least 2 waypoints' : `Patrolling ${r.path.length} waypoints (${r.loop ? 'loop' : 'back and forth'})`
    case 'schedule': {
      if (r.schedule.length === 0) return 'Schedule: add a stop'
      const s = now === null ? null : activeStop(r.schedule, minuteOfDay(now))
      return s ? `${s.label || 'Stop'} (from ${clockTime(s.minute)})` : `${r.schedule.length} stops`
    }
    case 'guard':
      return r.anchor ? 'Guarding its post' : 'Guard: set a post'
    case 'wander':
      return r.zoneId ? 'Wandering a zone' : `Wandering within ${r.wanderRadius} ft`
    case 'follow':
      return `Following the party (${r.followDistance} ft)`
    default:
      return 'Staying put'
  }
}

export function clockTime(minute: number): string {
  const m = minuteOfDay(minute)
  return `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`
}

/** "18:30" → 1110; null when not a time. */
export function parseClockTime(text: string): number | null {
  const m = /^\s*(\d{1,2})(?::(\d{2}))?\s*$/.exec(text)
  if (!m) return null
  const h = Number(m[1])
  const min = Number(m[2] ?? 0)
  if (h > 23 || min > 59) return null
  return h * 60 + min
}
