/**
 * Phase 26: scenes exported from Foundry VTT (a scene's *Export Data*, `fvtt-Scene-….json`). The file
 * holds the scene's size, grid, walls, doors and lights but not its picture, which is imported with
 * it (the file named in `background.src`, found next to the scene file or in the imported folder).
 * Pure: Main reads the file, the picture and the result go through the usual map import.
 *
 * Coordinates in a scene are canvas pixels: the picture sits inside a padding of whole grid squares
 * (`padding` × the scene's size, rounded up to squares), moved by the background's offset.
 */
import type { GridType, MapLighting, Point, VttData, VttLight, VttPortal, VttWall } from './domain'
import type { ImportBundle } from './importBundle'
import { MAX_DOORS, MAX_LIGHTS, MAX_WALL_SEGMENTS, normalizeVtt } from './walls'

export interface FoundryScene {
  name: string
  /** The picture's file name (from `background.src`, or `img` in older files); null = none named. */
  imageFile: string | null
  /** The scene's size: the picture is stretched to it, so walls and grid are in these pixels. */
  width: number
  height: number
  grid: { type: GridType; size: number; distancePerCell: number; unit: string; offsetX: number; offsetY: number }
  /** Walls, doors and lights in the scene picture's pixels (`width` × `height`). */
  walls: VttData
  lighting: MapLighting | null
  wallsBlockSight: boolean
  warnings: string[]
}

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v)
const num = (v: unknown, d: number) => (typeof v === 'number' && Number.isFinite(v) ? v : typeof v === 'string' && v.trim() !== '' && Number.isFinite(Number(v)) ? Number(v) : d)

/** Does this JSON look like a Foundry VTT scene export (walls or lights, a size and a grid)? */
export function isFoundryScene(raw: unknown): boolean {
  if (!isObj(raw)) return false
  const hasGrid = isObj(raw.grid) ? typeof raw.grid.size === 'number' : typeof raw.grid === 'number'
  const hasPicture = (isObj(raw.background) && 'src' in raw.background) || typeof raw.img === 'string'
  return hasGrid && hasPicture && typeof raw.width === 'number' && typeof raw.height === 'number' && (Array.isArray(raw.walls) || Array.isArray(raw.lights))
}

/** The last part of a picture path (`worlds/x/maps/Old Mill.webp` → `Old Mill.webp`), or null. */
function fileNameOf(src: unknown): string | null {
  if (typeof src !== 'string') return null
  const clean = src.split(/[?#]/)[0]!.replace(/\\/g, '/').trim()
  const last = clean.split('/').filter(Boolean).pop() ?? ''
  try {
    return decodeURIComponent(last) || null
  } catch {
    return last || null
  }
}

/** Foundry's `#rrggbb` colours (or numbers), as `#rrggbb`. */
function colorOf(v: unknown): string {
  if (typeof v === 'number' && Number.isFinite(v)) return `#${(v & 0xffffff).toString(16).padStart(6, '0')}`
  if (typeof v === 'string' && /^#?[0-9a-f]{6}$/i.test(v.trim())) return `#${v.trim().replace('#', '').toLowerCase()}`
  return '#ffe2b0'
}

/**
 * Reads a Foundry scene export. Walls that don't block sight are left out (invisible walls that only
 * stop movement); limited and proximity walls count as walls; door walls become doors, open when the
 * scene has them open. Lights reach their dim radius; hidden lights are left out.
 */
export function readFoundryScene(raw: unknown, fallbackName = 'Imported scene'): FoundryScene | null {
  if (!isFoundryScene(raw)) return null
  const s = raw as Record<string, unknown>
  const warnings: string[] = []
  const width = Math.max(1, num(s.width, 0))
  const height = Math.max(1, num(s.height, 0))
  const g = isObj(s.grid) ? s.grid : null
  const size = Math.max(4, num(g ? g.size : s.grid, 100))
  const distance = Math.max(0.01, num(g ? g.distance : s.gridDistance, 5))
  const unit = (typeof (g ? g.units : s.gridUnits) === 'string' ? String(g ? g.units : s.gridUnits) : 'ft').slice(0, 12) || 'ft'
  const kind = num(g ? g.type : s.gridType, 1)
  const type: GridType = kind === 0 ? 'none' : kind === 1 ? 'square' : 'hex'
  if (type === 'hex') warnings.push('This scene has a hex grid: check its size and offset in the grid panel (G).')
  const padding = Math.max(0, Math.min(0.5, num(s.padding, 0.25)))
  const bg = isObj(s.background) ? s.background : null
  const shiftX = num(bg ? bg.offsetX : s.shiftX, 0)
  const shiftY = num(bg ? bg.offsetY : s.shiftY, 0)
  // Where the picture's top-left corner is on the canvas.
  const sceneX = Math.ceil((padding * width) / size) * size - shiftX
  const sceneY = Math.ceil((padding * height) / size) * size - shiftY
  const at = (x: unknown, y: unknown): Point => ({ x: num(x, 0) - sceneX, y: num(y, 0) - sceneY })
  const mod = (n: number) => ((n % size) + size) % size

  // Walls: consecutive segments that meet become one line.
  const walls: VttWall[] = []
  const portals: VttPortal[] = []
  let segments = 0
  let skipped = 0
  for (const w of Array.isArray(s.walls) ? s.walls : []) {
    if (!isObj(w) || !Array.isArray(w.c) || w.c.length < 4) continue
    const sight = 'sight' in w ? num(w.sight, 20) : num(w.sense, 1)
    if (sight === 0) {
      skipped++
      continue
    }
    const a = at(w.c[0], w.c[1])
    const b = at(w.c[2], w.c[3])
    if (a.x === b.x && a.y === b.y) continue
    const door = num(w.door, 0)
    if (door === 1 || door === 2) {
      if (portals.length >= MAX_DOORS) continue
      portals.push({
        position: { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 },
        bounds: [a, b],
        rotation: Math.atan2(b.y - a.y, b.x - a.x),
        closed: num(w.ds, 0) !== 1,
        freestanding: false
      })
      continue
    }
    if (segments >= MAX_WALL_SEGMENTS) continue
    segments++
    const last = walls[walls.length - 1]
    const n = last?.points.length ?? 0
    if (last && last.points[n - 2] === a.x && last.points[n - 1] === a.y) last.points.push(b.x, b.y)
    else walls.push({ points: [a.x, a.y, b.x, b.y] })
  }
  if (skipped) warnings.push(`${skipped} wall${skipped === 1 ? '' : 's'} that don’t block sight were left out.`)

  const lights: VttLight[] = []
  let hidden = 0
  for (const l of Array.isArray(s.lights) ? s.lights : []) {
    if (!isObj(l) || lights.length >= MAX_LIGHTS) continue
    if (l.hidden === true) {
      hidden++
      continue
    }
    const cfg = isObj(l.config) ? l.config : l
    const reach = Math.max(num(cfg.dim, 0), num(cfg.bright, 0))
    if (!(reach > 0)) continue
    lights.push({
      position: at(l.x, l.y),
      range: (reach / distance) * size,
      intensity: Math.max(0, Math.min(10, num(cfg.alpha ?? l.tintAlpha, 0.5) * 2)),
      color: colorOf(cfg.color ?? l.tintColor),
      shadows: l.walls !== false && l.t !== 'u'
    })
  }
  if (hidden) warnings.push(`${hidden} light${hidden === 1 ? ' that was' : 's that were'} off in the scene ${hidden === 1 ? 'was' : 'were'} left out.`)

  // Light: global illumination is daylight; without it a scene is dark outside its lights.
  const env = isObj(s.environment) ? s.environment : null
  const global = env && isObj(env.globalLight) ? env.globalLight.enabled === true : s.globalLight === true
  const tokenVision = s.tokenVision !== false
  const lighting: MapLighting | null = !tokenVision || global ? null : 'dark'

  return {
    name: (typeof s.name === 'string' && s.name.trim()) || fallbackName,
    imageFile: fileNameOf(bg ? bg.src : s.img),
    width,
    height,
    grid: { type, size, distancePerCell: distance, unit, offsetX: mod(-sceneX), offsetY: mod(-sceneY) },
    walls: normalizeVtt({ format: 0, walls, objectWalls: [], portals, lights }) ?? { format: 0, walls: [], objectWalls: [], portals: [], lights: [] },
    lighting,
    wallsBlockSight: tokenVision,
    warnings
  }
}

/**
 * A scene as a raw bundle (checked by `normalizeBundle`): one map whose picture is the scene's file,
 * found next to the scene or in the imported folder, with its grid, walls, doors and lights drawn for
 * the scene's size. A map of that name already in the world takes the walls if it has none.
 */
export function foundrySceneBundle(scene: FoundryScene): Record<keyof Pick<ImportBundle, 'name' | 'maps'>, unknown> {
  return {
    name: scene.name,
    maps: [
      {
        name: scene.name,
        image: scene.imageFile ? { file: scene.imageFile } : null,
        grid: { ...scene.grid, visible: scene.grid.type !== 'none' },
        sceneSize: { width: scene.width, height: scene.height },
        walls: scene.walls,
        lighting: scene.lighting,
        wallsBlockSight: scene.wallsBlockSight,
        pins: [],
        zones: []
      }
    ]
  }
}
