import type { Point, VttData, VttLight, VttPortal, VttWall } from '../../shared/domain'
import { readImageInfo, type ImageFormat } from './imageInfo'

/**
 * Parser for Universal VTT files (`.dd2vtt` from Dungeondraft, `.uvtt`, `.df2vtt`).
 *
 * All geometry in the file is expressed in grid units relative to `resolution.map_origin`.
 * We convert everything to image-pixel coordinates so the renderer can draw it directly
 * on top of the embedded map image.
 */

export interface ParsedVtt {
  image: Buffer
  imageFormat: ImageFormat
  /** Image width/height in pixels. */
  width: number
  height: number
  /** Pixels per grid cell. */
  gridSize: number
  data: VttData
}

export class VttParseError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'VttParseError'
  }
}

interface RawPoint {
  x: number
  y: number
}

function isObj(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v)
}

function toPoint(v: unknown): RawPoint | null {
  if (!isObj(v)) return null
  const x = Number(v.x)
  const y = Number(v.y)
  return Number.isFinite(x) && Number.isFinite(y) ? { x, y } : null
}

function normaliseColor(raw: unknown): string {
  if (typeof raw !== 'string' || !raw) return '#ffffff'
  // UVTT colours are ARGB hex ("ffeccd8b"); convert to CSS #RRGGBB.
  const hex = raw.replace(/^#/, '')
  if (/^[0-9a-f]{8}$/i.test(hex)) return `#${hex.slice(2)}`
  if (/^[0-9a-f]{6}$/i.test(hex)) return `#${hex}`
  return '#ffffff'
}

export function parseVtt(input: string | Buffer): ParsedVtt {
  let json: unknown
  try {
    json = JSON.parse(typeof input === 'string' ? input : input.toString('utf8'))
  } catch {
    throw new VttParseError('File is not valid JSON')
  }
  if (!isObj(json)) throw new VttParseError('Root must be an object')

  const resolution = json.resolution
  if (!isObj(resolution)) throw new VttParseError('Missing "resolution" block')
  const ppg = Number(resolution.pixels_per_grid)
  if (!Number.isFinite(ppg) || ppg <= 0) throw new VttParseError('Invalid "resolution.pixels_per_grid"')
  const origin = toPoint(resolution.map_origin) ?? { x: 0, y: 0 }
  const size = toPoint(resolution.map_size)

  if (typeof json.image !== 'string' || json.image.length === 0) {
    throw new VttParseError('Missing embedded "image" data')
  }
  const base64 = json.image.replace(/^data:[^;]+;base64,/, '')
  const image = Buffer.from(base64, 'base64')
  const info = readImageInfo(image)
  if (!info || info.format === 'svg') throw new VttParseError('Embedded image is not a PNG, JPEG, WebP or GIF')

  // Some exporters downscale the embedded image; derive the effective pixels-per-grid
  // from the real image width so geometry still lines up.
  const scale = size && size.x > 0 && info.width > 0 ? info.width / (size.x * ppg) : 1
  const gridPx = ppg * scale
  const toPx = (p: RawPoint): Point => ({ x: (p.x - origin.x) * gridPx, y: (p.y - origin.y) * gridPx })

  const parseWalls = (raw: unknown): VttWall[] => {
    if (!Array.isArray(raw)) return []
    const walls: VttWall[] = []
    for (const line of raw) {
      if (!Array.isArray(line)) continue
      const pts = line.map(toPoint).filter((p): p is RawPoint => p !== null)
      if (pts.length < 2) continue
      walls.push({ points: pts.flatMap((p) => { const px = toPx(p); return [px.x, px.y] }) })
    }
    return walls
  }

  const portals: VttPortal[] = []
  if (Array.isArray(json.portals)) {
    for (const raw of json.portals) {
      if (!isObj(raw)) continue
      const position = toPoint(raw.position)
      const bounds = Array.isArray(raw.bounds) ? raw.bounds.map(toPoint) : []
      if (!position || bounds.length < 2 || !bounds[0] || !bounds[1]) continue
      portals.push({
        position: toPx(position),
        bounds: [toPx(bounds[0]), toPx(bounds[1])],
        rotation: Number(raw.rotation) || 0,
        closed: raw.closed !== false,
        freestanding: raw.freestanding === true
      })
    }
  }

  const lights: VttLight[] = []
  if (Array.isArray(json.lights)) {
    for (const raw of json.lights) {
      if (!isObj(raw)) continue
      const position = toPoint(raw.position)
      if (!position) continue
      lights.push({
        position: toPx(position),
        range: (Number(raw.range) || 0) * gridPx,
        intensity: Number.isFinite(Number(raw.intensity)) ? Number(raw.intensity) : 1,
        color: normaliseColor(raw.color),
        shadows: raw.shadows !== false
      })
    }
  }

  return {
    image,
    imageFormat: info.format,
    width: info.width,
    height: info.height,
    gridSize: gridPx,
    data: {
      format: Number(json.format) || 0,
      walls: parseWalls(json.line_of_sight),
      objectWalls: parseWalls(json.objects_line_of_sight),
      portals,
      lights
    }
  }
}

export const VTT_EXTENSIONS = ['dd2vtt', 'uvtt', 'df2vtt'] as const
