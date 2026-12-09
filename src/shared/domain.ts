/**
 * Domain types shared by Main, Preload and Renderer.
 * Keep this file free of Node/DOM imports so every process can use it.
 */

import type { EntityKind, EntityRef, RichDoc } from './richtext'
import type { AbilityKey, StatBlock } from './statblock'

export type { EntityKind, EntityRef, RichDoc } from './richtext'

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
  /** Wiki page / NPC / quest this pin marks (opens in the drawer). */
  entityKind: EntityKind | null
  entityId: string | null
  createdAt: number
  updatedAt: number
}

type PinEditable =
  | 'category'
  | 'title'
  | 'description'
  | 'playerVisible'
  | 'linkedMapId'
  | 'campaignId'
  | 'entityKind'
  | 'entityId'

export type PinCreate = Pick<PinRecord, 'mapId' | 'x' | 'y'> & Partial<Pick<PinRecord, PinEditable>>

export type PinPatch = Partial<Pick<PinRecord, 'x' | 'y' | PinEditable>>

/** A pin that references an entity, with its map name for "On the map" lists. */
export interface PinLocation {
  pin: PinRecord
  mapName: string
}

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

/* ------------------------------ World Wiki ------------------------------ */

export const WIKI_TYPES = ['location', 'faction', 'lore', 'shop', 'item'] as const
export type WikiType = (typeof WIKI_TYPES)[number]

export interface ShopItem {
  id: string
  name: string
  /** Free text, e.g. "50 gp". */
  price: string
  /** Empty = unlimited. */
  qty: string
  notes: string
}

/** Type-specific data. `fields` keys are defined per type in `renderer/lib/wiki.ts`. */
export interface WikiData {
  fields: Record<string, string>
  inventory?: ShopItem[]
}

/** World content: shared by every campaign. */
export interface WikiPageRecord {
  id: string
  worldId: string
  type: WikiType
  title: string
  /** Parent page for nesting (e.g. a tavern inside a city). */
  parentId: string | null
  content: RichDoc
  data: WikiData
  tags: string[]
  createdAt: number
  updatedAt: number
}

export type WikiPageCreate = Pick<WikiPageRecord, 'type' | 'title'> &
  Partial<Pick<WikiPageRecord, 'parentId' | 'content' | 'data' | 'tags'>>
export type WikiPagePatch = Partial<Pick<WikiPageRecord, 'type' | 'title' | 'parentId' | 'content' | 'data' | 'tags'>>

/* --------------------------- NPCs & Monsters --------------------------- */

export const CREATURE_KINDS = ['npc', 'monster'] as const
export type CreatureKind = (typeof CREATURE_KINDS)[number]

export const NPC_STATUSES = ['alive', 'dead', 'missing', 'unknown'] as const
export type NpcStatus = (typeof NPC_STATUSES)[number]

export interface Roleplay {
  /** Occupation or role, e.g. "Innkeeper of the Stonehill Inn". */
  role: string
  species: string
  status: NpcStatus
  appearance: string
  personality: string
  voice: string
  ideals: string
  bonds: string
  flaws: string
  motivation: string
  /** DM-only secrets. */
  secrets: string
}

export function emptyRoleplay(): Roleplay {
  return {
    role: '',
    species: '',
    status: 'alive',
    appearance: '',
    personality: '',
    voice: '',
    ideals: '',
    bonds: '',
    flaws: '',
    motivation: '',
    secrets: ''
  }
}

/** World content: NPCs and monsters are shared by every campaign. */
export interface CreatureRecord {
  id: string
  worldId: string
  kind: CreatureKind
  name: string
  /** '' for homebrew, otherwise where it was cloned from (e.g. "SRD 5.1"). */
  source: string
  /** null = roleplay-only NPC without combat stats. */
  stats: StatBlock | null
  roleplay: Roleplay
  notes: RichDoc
  tags: string[]
  portraitPath: string | null
  createdAt: number
  updatedAt: number
}

export type CreatureCreate = Pick<CreatureRecord, 'kind' | 'name'> &
  Partial<Pick<CreatureRecord, 'source' | 'stats' | 'roleplay' | 'notes' | 'tags'>>
export type CreaturePatch = Partial<
  Pick<CreatureRecord, 'kind' | 'name' | 'source' | 'stats' | 'roleplay' | 'notes' | 'tags' | 'portraitPath'>
>

/* -------------------------------- Quests -------------------------------- */

export const QUEST_STATUSES = ['rumor', 'active', 'on-hold', 'completed', 'failed'] as const
export type QuestStatus = (typeof QUEST_STATUSES)[number]

export interface QuestStage {
  id: string
  text: string
  done: boolean
  /** DM-only stage (hidden from players once Player View handouts exist). */
  hidden: boolean
}

/** Campaign content. */
export interface QuestRecord {
  id: string
  campaignId: string
  title: string
  status: QuestStatus
  /** One-line hook shown in lists. */
  summary: string
  /** NPC who gave the quest. */
  giverId: string | null
  stages: QuestStage[]
  rewards: string
  xp: number | null
  notes: RichDoc
  sortOrder: number
  createdAt: number
  updatedAt: number
}

export type QuestCreate = Pick<QuestRecord, 'title'> &
  Partial<Pick<QuestRecord, 'status' | 'summary' | 'giverId' | 'stages' | 'rewards' | 'xp' | 'notes'>>
export type QuestPatch = Partial<
  Pick<QuestRecord, 'title' | 'status' | 'summary' | 'giverId' | 'stages' | 'rewards' | 'xp' | 'notes' | 'sortOrder'>
>

/* ------------------------------- Party / PCs ------------------------------ */

/** Campaign content: a player character on the party dashboard. */
export interface CharacterRecord {
  id: string
  campaignId: string
  name: string
  player: string
  species: string
  /** e.g. "Wizard 5" or "Fighter 3 / Rogue 2". */
  classes: string
  level: number
  ac: number
  hpMax: number
  hpCurrent: number
  hpTemp: number
  speed: number
  initiativeBonus: number
  passivePerception: number
  passiveInsight: number
  passiveInvestigation: number
  /** null for non-casters. */
  spellSaveDc: number | null
  senses: string
  abilities: Record<AbilityKey, number>
  inspiration: boolean
  /** 0–6 */
  exhaustion: number
  conditions: string[]
  notes: RichDoc
  portraitPath: string | null
  sortOrder: number
  createdAt: number
  updatedAt: number
}

type CharacterEditable = Exclude<keyof CharacterRecord, 'id' | 'campaignId' | 'createdAt' | 'updatedAt'>
export type CharacterCreate = Pick<CharacterRecord, 'name'> & Partial<Pick<CharacterRecord, CharacterEditable>>
export type CharacterPatch = Partial<Pick<CharacterRecord, CharacterEditable>>

/* --------------------------------- Links -------------------------------- */

/** An entity whose rich text links to another entity ("Linked from"). */
export type Backlink = EntityRef
