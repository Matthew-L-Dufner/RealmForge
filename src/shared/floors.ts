/**
 * Phase 24: building floors. A building is a stack of maps: its main floor (`floor` set, `floorOf`
 * null) and the floors whose `floorOf` names it. Each floor keeps everything a map has; this module
 * only knows how the floors relate: their order and names, and where a spot on one floor is on
 * another (`floorAlign` = where a floor's image sits in the main floor's pixels).
 *
 * Pure (no Node/DOM): used by Main (repo, bundles) and the renderer (switcher, tokens, Player View).
 */

export interface FloorAlign {
  /** The floor image's top-left corner, in the main floor's pixels. */
  x: number
  y: number
  /** Main floor pixels per pixel of this floor. */
  scale: number
}

/** Lowest and highest floor numbers (0 = the ground floor). */
export const FLOOR_MIN = -20
export const FLOOR_MAX = 50

/** What a building change asks for (`maps:floor`). */
export type FloorChange =
  /** The map becomes a floor of the building whose main floor is `mainId` (or of the building `mainId` is a floor of). */
  | { op: 'join'; mainId: string; floor: number }
  /** The map leaves its building (the main floor passes to the floor nearest the ground). */
  | { op: 'leave' }
  /** A new number (a taken number swaps) and/or where the floor sits over the main floor. */
  | { op: 'edit'; floor?: number; floorAlign?: FloorAlign | null }
  /** The map becomes its building's main floor (nothing moves: the alignments are recomputed). */
  | { op: 'main' }

export interface FloorFields {
  id: string
  /** null = not part of a building. */
  floor: number | null
  /** The main floor's id; null on the main floor. */
  floorOf: string | null
  floorName: string
  floorAlign: FloorAlign | null
  width: number
  height: number
}

export interface Vec {
  x: number
  y: number
}

// Loose checks (`!= null`): maps from older data may not carry the floor fields at all.
export const inBuilding = (m: Pick<FloorFields, 'floor'>): boolean => m.floor != null

/** The id of the building's main floor, or null for a map that is not part of a building. */
export const buildingIdOf = (m: Pick<FloorFields, 'id' | 'floor' | 'floorOf'>): string | null =>
  m.floor == null ? null : (m.floorOf || m.id)

export const isMainFloor = (m: Pick<FloorFields, 'floor' | 'floorOf'>): boolean => m.floor != null && !m.floorOf

/** Every floor of the map's building, lowest first (the map alone when it isn't part of one: []). */
export function buildingFloors<T extends FloorFields>(maps: T[], mapId: string | null): T[] {
  const map = mapId ? maps.find((m) => m.id === mapId) : undefined
  const id = map ? buildingIdOf(map) : null
  if (!id) return []
  return maps.filter((m) => m.floor != null && (m.id === id || m.floorOf === id)).sort((a, b) => a.floor! - b.floor!)
}

/** The building's main floor. */
export function mainFloorOf<T extends FloorFields>(maps: T[], mapId: string | null): T | null {
  return buildingFloors(maps, mapId).find((m) => !m.floorOf) ?? null
}

export function defaultFloorName(n: number): string {
  if (n === 0) return 'Ground floor'
  if (n > 0) return `Floor ${n}`
  return n === -1 ? 'Basement' : `Basement ${-n}`
}

/** The floor's name: its own, else one from its number. */
export const floorLabel = (m: Pick<FloorFields, 'floor' | 'floorName'>): string =>
  m.floorName.trim() || defaultFloorName(m.floor ?? 0)

/** A short label for a button: G, 1, 2, B1, B2. */
export const floorShort = (n: number): string => (n === 0 ? 'G' : n > 0 ? String(n) : `B${-n}`)

/** A floor number from anything (integers in FLOOR_MIN–FLOOR_MAX), or null. */
export function normalizeFloor(v: unknown): number | null {
  const n = typeof v === 'string' && v.trim() !== '' ? Number(v) : v
  if (typeof n !== 'number' || !Number.isFinite(n)) return null
  return Math.max(FLOOR_MIN, Math.min(FLOOR_MAX, Math.round(n)))
}

/** A clean alignment, or null for none (the same pixels as the main floor). */
export function normalizeAlign(v: unknown): FloorAlign | null {
  if (!v || typeof v !== 'object') return null
  const o = v as Record<string, unknown>
  const num = (x: unknown, d: number) => (typeof x === 'number' && Number.isFinite(x) ? x : typeof x === 'string' && x.trim() !== '' && Number.isFinite(Number(x)) ? Number(x) : d)
  const clamp = (x: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, x))
  const x = clamp(num(o.x, 0), -1e6, 1e6)
  const y = clamp(num(o.y, 0), -1e6, 1e6)
  const scale = clamp(num(o.scale, 1), 0.01, 100)
  if (Math.abs(x) < 1e-6 && Math.abs(y) < 1e-6 && Math.abs(scale - 1) < 1e-9) return null
  return { x, y, scale }
}

const IDENTITY: FloorAlign = { x: 0, y: 0, scale: 1 }

/** A spot on a floor, in the main floor's pixels. */
export const toMain = (align: FloorAlign | null, p: Vec): Vec => {
  const a = align ?? IDENTITY
  return { x: a.x + a.scale * p.x, y: a.y + a.scale * p.y }
}

/** A spot in the main floor's pixels, on a floor. */
export const fromMain = (align: FloorAlign | null, p: Vec): Vec => {
  const a = align ?? IDENTITY
  return { x: (p.x - a.x) / a.scale, y: (p.y - a.y) / a.scale }
}

/** `to`'s pixels from `from`'s: p_to = offset + factor · p_from. */
export function floorTransform(
  from: Pick<FloorFields, 'floorAlign'>,
  to: Pick<FloorFields, 'floorAlign'>
): { factor: number; offset: Vec } {
  const a = from.floorAlign ?? IDENTITY
  const b = to.floorAlign ?? IDENTITY
  return { factor: a.scale / b.scale, offset: { x: (a.x - b.x) / b.scale, y: (a.y - b.y) / b.scale } }
}

/** The same spot on another floor of the building (kept inside that floor's image). */
export function pointOnFloor(
  from: Pick<FloorFields, 'floorAlign'>,
  to: Pick<FloorFields, 'floorAlign' | 'width' | 'height'>,
  p: Vec,
  clampInside = true
): Vec {
  const q = fromMain(to.floorAlign, toMain(from.floorAlign, p))
  if (!clampInside) return q
  return { x: Math.max(0, Math.min(to.width, q.x)), y: Math.max(0, Math.min(to.height, q.y)) }
}

/** A view (`screen = world · scale + position`) that shows the same spot on another floor. */
export function viewOnFloor(
  from: Pick<FloorFields, 'floorAlign'>,
  to: Pick<FloorFields, 'floorAlign'>,
  view: { scale: number; position: Vec }
): { scale: number; position: Vec } {
  const { factor, offset } = floorTransform(from, to)
  const scale = view.scale / factor
  return { scale, position: { x: view.position.x - offset.x * scale, y: view.position.y - offset.y * scale } }
}

/** The floor above (dir 1) or below (dir -1) the map, or null. */
export function nextFloor<T extends FloorFields>(maps: T[], mapId: string, dir: 1 | -1): T | null {
  const floors = buildingFloors(maps, mapId)
  const i = floors.findIndex((m) => m.id === mapId)
  if (i < 0) return null
  return floors[i + dir] ?? null
}

/** The first free floor number from `start`, stepping by `dir`. */
export function freeFloor(used: Iterable<number>, start: number, dir: 1 | -1): number {
  const taken = new Set(used)
  let n = Math.max(FLOOR_MIN, Math.min(FLOOR_MAX, Math.round(start)))
  while (taken.has(n)) {
    const next = n + dir
    if (next < FLOOR_MIN || next > FLOOR_MAX) return freeFloor(taken, start, dir === 1 ? -1 : 1)
    n = next
  }
  return n
}

/** The floor that takes over as main floor when the main one leaves: nearest the ground, upstairs first. */
export function nextMainFloor<T extends FloorFields>(floors: T[], leavingId: string): T | null {
  const rest = floors.filter((m) => m.id !== leavingId && m.floor != null)
  rest.sort((a, b) => Math.abs(a.floor!) - Math.abs(b.floor!) || b.floor! - a.floor!)
  return rest[0] ?? null
}

/**
 * Alignments after `newMain` becomes the main floor, for every floor of the building (by id), so
 * that nothing moves: each floor's new alignment places it over `newMain` where it was before.
 */
export function rebaseAligns(floors: FloorFields[], newMainId: string): Map<string, FloorAlign | null> {
  const b = floors.find((m) => m.id === newMainId)?.floorAlign ?? IDENTITY
  const out = new Map<string, FloorAlign | null>()
  for (const m of floors) {
    if (m.id === newMainId) {
      out.set(m.id, null)
      continue
    }
    const a = m.floorAlign ?? IDENTITY
    out.set(m.id, normalizeAlign({ x: (a.x - b.x) / b.scale, y: (a.y - b.y) / b.scale, scale: a.scale / b.scale }))
  }
  return out
}

/** The default alignment of a floor joining a building: same size = the same pixels, else as wide as the main floor and centred. */
export function defaultAlign(main: Pick<FloorFields, 'width' | 'height'>, floor: Pick<FloorFields, 'width' | 'height'>): FloorAlign | null {
  if (floor.width <= 0 || floor.height <= 0) return null
  if (floor.width === main.width && floor.height === main.height) return null
  const scale = main.width / floor.width
  return normalizeAlign({ x: 0, y: (main.height - floor.height * scale) / 2, scale })
}

/**
 * Where a floor sits on the parent map when it takes over the building's box: the old main floor's
 * footprint, mapped through the floor's alignment.
 */
export function footprintForFloor(
  footprint: { x: number; y: number; width: number; height: number },
  oldMain: Pick<FloorFields, 'width' | 'height'>,
  floor: Pick<FloorFields, 'floorAlign' | 'width' | 'height'>
): { x: number; y: number; width: number; height: number } {
  const sx = footprint.width / Math.max(1, oldMain.width)
  const sy = footprint.height / Math.max(1, oldMain.height)
  const a = floor.floorAlign ?? IDENTITY
  return {
    x: footprint.x + a.x * sx,
    y: footprint.y + a.y * sy,
    width: floor.width * a.scale * sx,
    height: floor.height * a.scale * sy
  }
}

/** Where a party token sits on a map (a map state's part that floors care about). */
export interface PartySpot {
  partyX: number | null
  partyY: number | null
  updatedAt: number
}

/**
 * The floor of a building the party is on: the floor whose map state holds the party token,
 * the one placed last when several do. Null when the party is on none of them.
 */
export function partyFloorId(floors: Pick<FloorFields, 'id'>[], states: Record<string, PartySpot | undefined>): string | null {
  let best: { id: string; at: number } | null = null
  for (const f of floors) {
    const s = states[f.id]
    if (!s || s.partyX === null || s.partyY === null) continue
    if (!best || s.updatedAt > best.at) best = { id: f.id, at: s.updatedAt }
  }
  return best?.id ?? null
}

/** "up to" / "down to" a floor, for stairs and the party's moves. */
export const floorDirection = (from: Pick<FloorFields, 'floor'>, to: Pick<FloorFields, 'floor'>): 'up' | 'down' =>
  (to.floor ?? 0) > (from.floor ?? 0) ? 'up' : 'down'

/**
 * A floor number from a bundle or a file name: a number, or words such as "ground", "G",
 * "basement", "basement 2", "B1", "cellar", "floor 3", "level -1", "2nd floor". Null when it names none.
 */
export function readFloor(v: unknown): number | null {
  if (typeof v === 'number') return normalizeFloor(v)
  if (typeof v !== 'string') return null
  const s = v
    .trim()
    .toLowerCase()
    .replace(/[_.]+/g, ' ')
    .replace(/\s+/g, ' ')
  if (s === '') return null
  if (/^[+-]?\d+$/.test(s)) return normalizeFloor(Number(s))
  if (/^(g|gf|ground|ground floor|ground level|main floor|street level)$/.test(s)) return 0
  let m = /^(?:b|basement|cellar|sub ?level|undercroft|crypt|dungeon level)\s*-?\s*(\d+)?$/.exec(s)
  if (m) return normalizeFloor(-(m[1] ? Number(m[1]) : 1))
  m = /^(?:floor|level|storey|story|lvl|fl|f|l)\s*([+-]?\d+)$/.exec(s)
  if (m) return normalizeFloor(Number(m[1]))
  m = /^(\d+)(?:st|nd|rd|th)\s+(?:floor|level|storey|story)$/.exec(s)
  if (m) return normalizeFloor(Number(m[1]))
  return null
}
