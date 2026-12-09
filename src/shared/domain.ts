/**
 * Domain types shared by Main, Preload and Renderer.
 * Keep this file free of Node/DOM imports so every process can use it.
 */

export type GridType = 'none' | 'square' | 'hex'

export const PIN_CATEGORIES = ['location', 'quest', 'encounter', 'npc', 'shop', 'trap'] as const
export type PinCategory = (typeof PIN_CATEGORIES)[number]

export interface Point {
  x: number
  y: number
}

/** A world is one folder on disk (world.db + assets) holding the shared setting and its campaigns. */
export interface WorldInfo {
  id: string
  name: string
  description: string
  /** Absolute path of the world folder on disk. */
  dir: string
  createdAt: number
  updatedAt: number
}

/** A campaign is a single play-through set in a world. */
export interface CampaignInfo {
  id: string
  worldId: string
  name: string
  description: string
  lastOpenedAt: number | null
  createdAt: number
  updatedAt: number
}

/** Everything the renderer needs about the open world. */
export interface WorldSession {
  world: WorldInfo
  campaigns: CampaignInfo[]
  /** null while the DM is on the World Hub (no campaign open). */
  activeCampaignId: string | null
}

export interface RecentWorld {
  name: string
  dir: string
  lastOpenedAt: number
  lastCampaignId: string | null
  lastCampaignName: string | null
}

/** Wall segment from a .dd2vtt/.uvtt file, converted to map pixel space. */
export interface VttWall {
  points: number[]
}

export interface VttPortal {
  position: Point
  bounds: [Point, Point]
  rotation: number
  closed: boolean
  freestanding: boolean
}

export interface VttLight {
  position: Point
  /** Radius in pixels. */
  range: number
  intensity: number
  color: string
  shadows: boolean
}

export interface VttData {
  format: number
  walls: VttWall[]
  objectWalls: VttWall[]
  portals: VttPortal[]
  lights: VttLight[]
}

export interface MapRecord {
  id: string
  worldId: string
  parentMapId: string | null
  name: string
  kind: 'image' | 'vtt'
  /** Path relative to the campaign folder, always using forward slashes (e.g. `maps/abc.png`). */
  imagePath: string
  width: number
  height: number
  gridType: GridType
  gridVisible: boolean
  /** Grid cell size in image pixels. */
  gridSize: number
  gridOffsetX: number
  gridOffsetY: number
  gridColor: string
  gridOpacity: number
  /** Real-world distance one grid cell represents (e.g. 5 ft). */
  distancePerCell: number
  distanceUnit: string
  vtt: VttData | null
  sortOrder: number
  createdAt: number
  updatedAt: number
}

export type MapPatch = Partial<
  Pick<
    MapRecord,
    | 'name'
    | 'parentMapId'
    | 'gridType'
    | 'gridVisible'
    | 'gridSize'
    | 'gridOffsetX'
    | 'gridOffsetY'
    | 'gridColor'
    | 'gridOpacity'
    | 'distancePerCell'
    | 'distanceUnit'
    | 'sortOrder'
  >
>

export interface PinRecord {
  id: string
  mapId: string
  x: number
  y: number
  category: PinCategory
  title: string
  description: string
  playerVisible: boolean
  /** Child map opened when the pin is drilled into (hierarchical sub-maps). */
  linkedMapId: string | null
  /** null = world pin shared by every campaign; otherwise only shown in this campaign. */
  campaignId: string | null
  createdAt: number
  updatedAt: number
}

export type PinCreate = Pick<PinRecord, 'mapId' | 'x' | 'y'> &
  Partial<Pick<PinRecord, 'category' | 'title' | 'description' | 'playerVisible' | 'linkedMapId' | 'campaignId'>>

export type PinPatch = Partial<
  Pick<PinRecord, 'x' | 'y' | 'category' | 'title' | 'description' | 'playerVisible' | 'linkedMapId' | 'campaignId'>
>

export interface ZoneRecord {
  id: string
  mapId: string
  name: string
  /** Flat polygon point list [x1, y1, x2, y2, ...] in map pixels. */
  points: number[]
  color: string
  playerVisible: boolean
  randomTableId: string | null
  notes: string
  /** null = shared by every campaign in the world. */
  campaignId: string | null
  createdAt: number
  updatedAt: number
}

export type ZoneCreate = Pick<ZoneRecord, 'mapId' | 'points'> &
  Partial<Pick<ZoneRecord, 'name' | 'color' | 'playerVisible' | 'randomTableId' | 'notes' | 'campaignId'>>

export type ZonePatch = Partial<
  Pick<ZoneRecord, 'name' | 'points' | 'color' | 'playerVisible' | 'randomTableId' | 'notes' | 'campaignId'>
>
