/**
 * Battle maps: combat tokens on a map (sizes in grid squares, snapping to square and hex grids,
 * setting a fight out near the party), spell areas (circle, cone, line, cube) and vision around
 * the party's tokens. Pure: used by the DM map, the combat tracker and the player frame.
 */
import type { Combatant, CombatToken, EncounterRecord, FogShape, MapRecord } from '@shared/domain'
import type { PlayerHealth } from '@shared/playerView'
import type { StatBlock } from '@shared/statblock'
import { feetPerUnit, pxPerFoot } from '@shared/tracker'

export interface Vec {
  x: number
  y: number
}

export type BattleGrid = Pick<MapRecord, 'gridType' | 'gridSize' | 'gridOffsetX' | 'gridOffsetY' | 'distancePerCell' | 'distanceUnit' | 'width' | 'height'>

export type TokenSide = 'party' | 'ally' | 'enemy'

/** What a battle token draws: the DM map and the Player View share it. */
export interface BattleTokenView {
  id: string
  x: number
  y: number
  /** Width in map pixels. */
  size: number
  label: string
  side: TokenSide
  portraitPath: string | null
  health: PlayerHealth
  conditions: string[]
  defeated: boolean
  /** Whose turn it is. */
  current: boolean
  /** Kept off the Player View (DM map only: drawn faded with a dashed edge). */
  hidden?: boolean
}

/* --------------------------------- sizes --------------------------------- */

/** Token sizes by creature size, in 5-ft squares (5e: Tiny takes a quarter of a square; it's drawn half a square wide). */
export const TOKEN_SIZES = [
  { id: 'tiny', label: 'Tiny', squares: 0.5 },
  { id: 'small', label: 'Small', squares: 1 },
  { id: 'medium', label: 'Medium', squares: 1 },
  { id: 'large', label: 'Large', squares: 2 },
  { id: 'huge', label: 'Huge', squares: 3 },
  { id: 'gargantuan', label: 'Gargantuan', squares: 4 }
] as const

/** Squares for a size word from a stat block ("Large", "Medium or Small", 3.5e "Colossal"); unknown = 1. */
export function sizeSquares(size: string | null | undefined): number {
  const word = (size ?? '').trim().toLowerCase().split(/[\s,/]+/)[0] ?? ''
  if (word === 'fine' || word === 'diminutive' || word === 'tiny') return 0.5
  if (word === 'large') return 2
  if (word === 'huge') return 3
  if (word === 'gargantuan') return 4
  if (word === 'colossal') return 6
  return 1
}

/** A combatant's token size in squares: set by hand, else from its stat block (PCs: 1). */
export function tokenSquares(c: Pick<Combatant, 'kind' | 'token'>, stats: Pick<StatBlock, 'size'> | null | undefined): number {
  const set = c.token?.squares
  if (typeof set === 'number' && set > 0) return set
  return c.kind === 'pc' ? 1 : sizeSquares(stats?.size)
}

export const sideOf = (c: Pick<Combatant, 'kind' | 'ally'>): TokenSide => (c.kind === 'pc' ? 'party' : c.ally ? 'ally' : 'enemy')

/**
 * Map pixels of one 5-ft square. On a battle grid (cells of 2.5–30 ft) that follows the scale;
 * on other maps (miles per cell, no scale set) a square is one grid cell.
 */
export function squarePx(g: BattleGrid): number {
  const cell = g.gridSize >= 4 ? g.gridSize : 50
  const feet = g.distancePerCell * feetPerUnit(g.distanceUnit)
  return feet >= 2.5 && feet <= 30 ? (cell * 5) / feet : cell
}

/** A token's width in map pixels. */
export const tokenPx = (g: BattleGrid, squares: number): number => Math.max(0.25, squares) * squarePx(g)

/* -------------------------------- snapping -------------------------------- */

const mod = (a: number, n: number) => ((a % n) + n) % n

/** Centre of the pointy-top hex a point is in (the grid layer's layout). */
export function hexCentreAt(g: BattleGrid, p: Vec): Vec {
  const size = g.gridSize
  const r = size / Math.sqrt(3)
  const rowH = 1.5 * r
  const ox = mod(g.gridOffsetX, size)
  const oy = mod(g.gridOffsetY, rowH * 2)
  const approx = Math.round((p.y - oy) / rowH)
  let best = { x: p.x, y: p.y, d: Infinity }
  for (let row = approx - 1; row <= approx + 1; row++) {
    const cy = oy + row * rowH
    const shift = mod(row, 2) === 0 ? 0 : size / 2
    const cx = ox + shift + Math.round((p.x - ox - shift) / size) * size
    const d = (cx - p.x) ** 2 + (cy - p.y) ** 2
    if (d < best.d) best = { x: cx, y: cy, d }
  }
  return { x: best.x, y: best.y }
}

const hasGrid = (g: BattleGrid) => g.gridType !== 'none' && g.gridSize >= 4

/**
 * Where a token dropped at `p` snaps to: the nearest hex centre, or on a square grid the
 * nearest cell centre for an odd footprint (1, 3 cells) and the nearest grid corner for an
 * even one (2, 4 cells). Maps without a grid don't snap.
 */
export function snapToken(g: BattleGrid, squares: number, p: Vec): Vec {
  if (!hasGrid(g)) return p
  if (g.gridType === 'hex') return hexCentreAt(g, p)
  const cell = g.gridSize
  const cells = Math.max(1, Math.round(tokenPx(g, squares) / cell))
  const off = cells % 2 === 1 ? cell / 2 : 0
  return {
    x: g.gridOffsetX + off + Math.round((p.x - g.gridOffsetX - off) / cell) * cell,
    y: g.gridOffsetY + off + Math.round((p.y - g.gridOffsetY - off) / cell) * cell
  }
}

/* -------------------------------- setting out ------------------------------- */

export interface SetOutItem {
  id: string
  side: TokenSide
  squares: number
}

export interface PlacedToken {
  x: number
  y: number
  squares: number
}

const clampTo = (v: number, lo: number, hi: number) => (hi < lo ? (lo + hi) / 2 : Math.max(lo, Math.min(hi, v)))

function overlaps(g: BattleGrid, a: PlacedToken, b: PlacedToken): boolean {
  const wa = Math.max(tokenPx(g, a.squares), g.gridType === 'square' && hasGrid(g) ? g.gridSize : 0)
  const wb = Math.max(tokenPx(g, b.squares), g.gridType === 'square' && hasGrid(g) ? g.gridSize : 0)
  const reach = (wa + wb) / 2 - 0.5
  if (g.gridType === 'hex') return Math.hypot(a.x - b.x, a.y - b.y) < reach
  return Math.abs(a.x - b.x) < reach && Math.abs(a.y - b.y) < reach
}

/**
 * Positions for new tokens: the party and allies around `anchor` (the party token), enemies
 * around a point six squares further towards the middle of the map. Each token takes the
 * nearest free spot on the grid that keeps it on the map and off the tokens already there.
 */
export function setOutPositions(g: BattleGrid, items: SetOutItem[], anchor: Vec, placed: PlacedToken[] = []): Map<string, Vec> {
  const out = new Map<string, Vec>()
  const step = hasGrid(g) ? g.gridSize : squarePx(g)
  const sq = squarePx(g)
  const margin = Math.min(sq / 2, g.width / 4, g.height / 4)
  const inside = (p: Vec) => ({ x: clampTo(p.x, margin, g.width - margin), y: clampTo(p.y, margin, g.height - margin) })
  const partyAt = inside(anchor)
  const mid = { x: g.width / 2, y: g.height / 2 }
  const dx = mid.x - partyAt.x
  const dy = mid.y - partyAt.y
  const len = Math.hypot(dx, dy)
  const dir = len > sq * 3 ? { x: dx / len, y: dy / len } : { x: 1, y: 0 }
  const enemiesAt = inside({ x: partyAt.x + dir.x * sq * 6, y: partyAt.y + dir.y * sq * 6 })
  const taken = [...placed]

  const place = (item: SetOutItem, at: Vec) => {
    const w = tokenPx(g, item.squares)
    for (const radius of [8, 16, 40]) {
      const cands: Vec[] = []
      for (let i = -radius; i <= radius; i++) for (let j = -radius; j <= radius; j++) cands.push({ x: at.x + i * step, y: at.y + j * step })
      cands.sort((a, b) => Math.hypot(a.x - at.x, a.y - at.y) - Math.hypot(b.x - at.x, b.y - at.y))
      for (const c of cands) {
        const p = snapToken(g, item.squares, c)
        if (p.x - w / 2 < -0.5 || p.y - w / 2 < -0.5 || p.x + w / 2 > g.width + 0.5 || p.y + w / 2 > g.height + 0.5) continue
        const tok = { x: p.x, y: p.y, squares: item.squares }
        if (taken.some((t) => overlaps(g, t, tok))) continue
        taken.push(tok)
        out.set(item.id, p)
        return
      }
    }
    // Nowhere free (a tiny map): stack on the anchor.
    const p = snapToken(g, item.squares, at)
    taken.push({ ...p, squares: item.squares })
    out.set(item.id, p)
  }

  const order: TokenSide[] = ['party', 'ally', 'enemy']
  for (const side of order) for (const item of items.filter((i) => i.side === side)) place(item, side === 'enemy' ? enemiesAt : partyAt)
  return out
}

/* ------------------------------ the fight on a map ------------------------------ */

/** The encounter whose tokens are shown: the chosen one while it runs, else the first running one. */
export function runningEncounter(encounters: readonly EncounterRecord[], selectedId?: string | null): EncounterRecord | undefined {
  const chosen = selectedId ? encounters.find((e) => e.id === selectedId) : undefined
  if (chosen?.status === 'running') return chosen
  return encounters.find((e) => e.status === 'running')
}

/**
 * The encounter the DM's map shows tokens for: the running one, or (to set a fight out before
 * it starts) the encounter chosen on the Combat page while it is planned.
 */
export function battleEncounter(encounters: readonly EncounterRecord[], selectedId?: string | null): EncounterRecord | undefined {
  const running = runningEncounter(encounters, selectedId)
  if (running) return running
  const chosen = selectedId ? encounters.find((e) => e.id === selectedId) : undefined
  return chosen?.status === 'planned' ? chosen : undefined
}

/** Combatants with a token on this map. */
export function tokensOn(enc: Pick<EncounterRecord, 'combatants'> | undefined, mapId: string): (Combatant & { token: CombatToken })[] {
  if (!enc) return []
  return enc.combatants.filter((c): c is Combatant & { token: CombatToken } => !!c.token && c.token.mapId === mapId)
}

/** Combatants with every token set out on `map` (and missing ones placed near `anchor`). */
export function withTokensSetOut(
  g: BattleGrid & { id: string },
  combatants: Combatant[],
  anchor: Vec,
  statsOf: (c: Combatant) => Pick<StatBlock, 'size'> | null | undefined,
  only?: ReadonlySet<string>,
  /** Spots already taken by something else, such as the party token (one square). */
  blocked: Vec[] = []
): { combatants: Combatant[]; placed: number } {
  const here = combatants.filter((c) => c.token?.mapId === g.id)
  const placed = [
    ...blocked.map((p) => ({ x: p.x, y: p.y, squares: 1 })),
    ...here.map((c) => ({ x: c.token!.x, y: c.token!.y, squares: tokenSquares(c, statsOf(c)) }))
  ]
  const missing = combatants.filter((c) => c.token?.mapId !== g.id && (!only || only.has(c.id)))
  const pos = setOutPositions(
    g,
    missing.map((c) => ({ id: c.id, side: sideOf(c), squares: tokenSquares(c, statsOf(c)) })),
    anchor,
    placed
  )
  return {
    placed: pos.size,
    combatants: combatants.map((c) => {
      const p = pos.get(c.id)
      // A token moved over from another map keeps its size, visibility and portrait setting.
      return p ? { ...c, token: { ...(c.token ?? {}), mapId: g.id, x: p.x, y: p.y } } : c
    })
  }
}

/* ---------------------------------- vision ---------------------------------- */

/** Fog cut away within `feet` of each point (the party's tokens), as reveal circles. */
export function visionReveals(g: BattleGrid, points: Vec[], feet: number): FogShape[] {
  if (!(feet > 0)) return []
  const radius = feet * pxPerFoot(g)
  return points.map((p) => ({ mode: 'reveal' as const, type: 'stroke' as const, points: [p.x, p.y], radius }))
}

/* ---------------------------------- areas ---------------------------------- */

export const AREA_SHAPES = ['circle', 'cone', 'line', 'cube'] as const
export type AreaShape = (typeof AREA_SHAPES)[number]

export const AREA_LABEL: Record<AreaShape, string> = { circle: 'Circle', cone: 'Cone', line: 'Line', cube: 'Cube' }

/** A spell area or other template the DM put on a map (session only). */
export interface BattleArea {
  id: string
  mapId: string
  shape: AreaShape
  /** Point of origin in map pixels: a circle's centre, a cone's tip, a line's start, the middle of a cube's near face. */
  x: number
  y: number
  /** Direction in radians (0 = right, clockwise like the screen). */
  angle: number
  /** Radius, length or side, in feet. */
  sizeFt: number
  /** A line's width in feet. */
  widthFt: number
  color: string
  /** What players see beside it; empty = its size and shape. */
  label: string
  /** On the Player View. */
  shown: boolean
}

export type AreaGeometry = { kind: 'circle'; x: number; y: number; radius: number } | { kind: 'poly'; points: number[] }

/** The area's outline in map pixels. Cones are as wide at any point as they are far from their tip. */
export function areaGeometry(a: Pick<BattleArea, 'shape' | 'x' | 'y' | 'angle' | 'sizeFt' | 'widthFt'>, g: BattleGrid): AreaGeometry {
  const ppf = pxPerFoot(g)
  const len = Math.max(0, a.sizeFt) * ppf
  if (a.shape === 'circle') return { kind: 'circle', x: a.x, y: a.y, radius: len }
  const d = { x: Math.cos(a.angle), y: Math.sin(a.angle) }
  const n = { x: -d.y, y: d.x }
  const half = a.shape === 'line' ? (Math.max(0, a.widthFt) * ppf) / 2 : len / 2
  const at = (along: number, across: number) => [a.x + d.x * along + n.x * across, a.y + d.y * along + n.y * across]
  if (a.shape === 'cone') return { kind: 'poly', points: [a.x, a.y, ...at(len, half), ...at(len, -half)] }
  return { kind: 'poly', points: [...at(0, half), ...at(len, half), ...at(len, -half), ...at(0, -half)] }
}

/** "20-ft radius", "15-ft cone", "60-ft line", "10-ft cube" — or the DM's own label. */
export function areaLabel(a: Pick<BattleArea, 'shape' | 'sizeFt' | 'widthFt' | 'label'>): string {
  if (a.label.trim()) return a.label.trim()
  const n = Math.round(a.sizeFt * 10) / 10
  if (a.shape === 'circle') return `${n}-ft radius`
  if (a.shape === 'line') return `${n}-ft line${a.widthFt !== 5 ? `, ${Math.round(a.widthFt * 10) / 10} ft wide` : ''}`
  return `${n}-ft ${a.shape}`
}

/** Size and direction from a drag: from the origin to the pointer, rounded to whole 5-ft steps (at least one). */
export function areaFromDrag(g: BattleGrid, origin: Vec, to: Vec, stepFt = 5): { angle: number; sizeFt: number } {
  const ppf = pxPerFoot(g)
  const dist = Math.hypot(to.x - origin.x, to.y - origin.y) / (ppf || 1)
  return {
    angle: Math.atan2(to.y - origin.y, to.x - origin.x),
    sizeFt: Math.max(stepFt, Math.round(dist / stepFt) * stepFt)
  }
}

export const AREA_COLORS = ['#f97316', '#38bdf8', '#a78bfa', '#34d399', '#f43f5e', '#facc15'] as const
