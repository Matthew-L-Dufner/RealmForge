/**
 * Domain types shared by Main, Preload and Renderer.
 * Keep this file free of Node/DOM imports so every process can use it.
 */

import type { CharacterOverlayState } from './speciesOverlay'
import type { EntityKind, EntityRef, RichDoc } from './richtext'
import type { Spellcasting } from './spellcasting'
import type { PcSheet } from './pcSheet'
import type { ZoneResource } from './professions'
import type { MarkerDate } from './markerVersions'
import type { FloorAlign } from './floors'
import type { AbilityKey, StatBlock } from './statblock'

export type { EntityKind, EntityRef, RichDoc } from './richtext'
import type { CalendarConfig } from './calendar'
export type { CalendarConfig } from './calendar'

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
  /** The world calendar (Calendar of Harptos until the DM picks or imports another). */
  calendar: CalendarConfig
  /** Game rules for new campaigns and for the World pages when no campaign is open. */
  rules: GameRules
  createdAt: number
  updatedAt: number
}

export type WorldPatch = Partial<Pick<WorldInfo, 'name' | 'description' | 'calendar' | 'rules'>>

/** A campaign is a single play-through set in a world. */
export interface CampaignInfo {
  id: string
  worldId: string
  name: string
  description: string
  /** How the party advances: experience points or milestones. */
  xpMode: XpMode
  /** Coins in the party's shared stash. */
  stashCoins: Coins
  /**
   * The calendar the campaign reads its dates in: its own (`ownCalendar`) or the world's, with the
   * campaign's own today (`dayOffset`). Editing it edits the world calendar unless the campaign keeps its own.
   */
  calendar: CalendarConfig
  /** The campaign keeps a calendar of its own instead of following the world calendar. */
  ownCalendar: boolean
  /** In-game time in minutes since the calendar's year 0; null = the calendar's start date. */
  gameTime: number | null
  /** Rules system the campaign is played with. */
  rules: GameRules
  /** World house rules switched off in this campaign (rule ids). */
  houseRulesOff: string[]
  lastOpenedAt: number | null
  createdAt: number
  updatedAt: number
}

export type CampaignPatch = Partial<Pick<CampaignInfo, 'name' | 'description' | 'xpMode' | 'stashCoins' | 'calendar' | 'ownCalendar' | 'gameTime' | 'rules' | 'houseRulesOff'>>

/** Game rules a campaign can be set to. */
export const GAME_RULES = ['3.5e', '5e', '5.5e'] as const
export type GameRules = (typeof GAME_RULES)[number]

export const GAME_RULES_META: Record<GameRules, { label: string; hint: string }> = {
  '3.5e': {
    label: '3.5e (SRD 3.5)',
    hint: '3.5 edition rules and the SRD 3.5: 3.5e stat blocks, encounter levels, XP by character level and 3.5e spells and magic items.'
  },
  '5e': { label: '5e (2014)', hint: '2014 core rules and the SRD 5.1.' },
  '5.5e': { label: '5.5e (2024)', hint: '2024 core rules and the SRD 5.2.' }
}

/** Encounter difficulty rules and quick-reference edition that match a campaign's game rules. */
export function rulesEdition(rules: GameRules | null | undefined): EncounterRules {
  return rules === '5.5e' ? '2024' : rules === '3.5e' ? '3.5e' : '2014'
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

/* ------------------------------ World backups ----------------------------- */

/** How often automatic world backups run while the world is open, in hours (0 = off). */
export const BACKUP_INTERVALS = [0, 1, 6, 24, 168] as const
export const BACKUP_KEEP_CHOICES = [3, 5, 10, 20, 50] as const
/** `legacy`: a database-only `world-*.db` copy made by RealmForge before Phase 11. */
export type BackupKind = 'manual' | 'auto' | 'legacy'

/** Per world, kept on this computer (the folder is a path on this machine). */
export interface BackupSettings {
  intervalHours: number
  /** How many automatic backups to keep (manual ones are kept until deleted). */
  keep: number
  /** Absolute folder for backups; null = `<world>/backups`. */
  dir: string | null
  /** Phase 25: automatic backups carry map videos (off = their still frames only; manual backups and exports always do). */
  videos: boolean
}

export const DEFAULT_BACKUP_SETTINGS: BackupSettings = { intervalHours: 24, keep: 10, dir: null, videos: true }

export interface BackupInfo {
  /** Absolute path of the backup file. */
  file: string
  kind: BackupKind
  /** Why it was made ("Before restore") or the DM's note; empty for plain scheduled backups. */
  label: string
  createdAt: number
  bytes: number
  worldName: string
  campaigns: string[]
  /** Map, token and handout files inside (0 for legacy database-only backups). */
  fileCount: number
  appVersion: string | null
  /** Phase 25: map videos were left out (an automatic backup with *Map videos in automatic backups* off). */
  stillsOnly?: boolean
}

export interface BackupOverview {
  settings: BackupSettings
  /** The folder in use (settings.dir or the default). */
  dir: string
  defaultDir: string
  /** False when the chosen folder can't be reached (e.g. a USB drive that isn't plugged in). */
  dirAvailable: boolean
  backups: BackupInfo[]
  totalBytes: number
  lastBackupAt: number | null
  /** When the next automatic backup is due (null when they're off). */
  nextDueAt: number | null
  /** Why the last automatic backup failed, until one succeeds. */
  lastError: string | null
}

/** Wall segment from a .dd2vtt/.uvtt file, converted to map pixel space. */
export interface VttWall {
  points: number[]
}

export interface VttPortal {
  /** Phase 26: stable id for per-campaign door states (`d1`, `d2`…); older rows get one from their order (`normalizeVtt`). */
  id?: string
  position: Point
  bounds: [Point, Point]
  rotation: number
  closed: boolean
  freestanding: boolean
}

export interface VttLight {
  /** Phase 26: stable id for per-campaign on/off states (`l1`, `l2`…). */
  id?: string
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

/** Phase 26: how a map is lit. `clock` = daylight from 06:00 to 18:00 on the campaign clock, dark otherwise. */
export const MAP_LIGHTINGS = ['day', 'dark', 'clock'] as const
export type MapLighting = (typeof MAP_LIGHTINGS)[number]

/** Map layers, broadest first. A map's layer says how close in it is; a marker's layer says at which zoom it shows. */
export const MAP_LAYERS = ['world', 'region', 'local', 'place', 'site'] as const
export type MapLayer = (typeof MAP_LAYERS)[number]

/** Where a sub-map sits on its parent map, as a box in the parent's image pixels. */
export interface MapFootprint {
  x: number
  y: number
  width: number
  height: number
}

/** A map whose picture moves (Phase 25). */
export type MapMedia = 'video' | 'gif'

export interface MapRecord {
  id: string
  worldId: string
  parentMapId: string | null
  /** Layer of this map (null = not set: markers show at every zoom). */
  layer: MapLayer | null
  /** Where this map sits on its parent map (null = not placed; only a linked pin leads in). */
  footprint: MapFootprint | null
  /** How much closer one layer is: zooming in this many times shows the next layer's markers. */
  layerZoom: number
  /** Phase 24: this map's floor in a building (0 = ground floor); null = not part of a building. */
  floor: number | null
  /** The building's main floor (the map placed on the parent); null on the main floor itself. */
  floorOf: string | null
  /** "Cellar"; empty = a name from the number (`floorLabel`). */
  floorName: string
  /** Where this floor's image sits in the main floor's pixels; null = the same pixels. */
  floorAlign: FloorAlign | null
  /** Phase 25: the picture moves: a looping video (`imagePath` is an MP4 or WebM) or an animated GIF; null = a still image. */
  media: MapMedia | null
  /** A video map's still frame (PNG), for places that show a still; null until one is made. */
  posterPath: string | null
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
  /** Phase 26: how the map is lit (null = daylight). */
  lighting: MapLighting | null
  /** Phase 26: walls and closed doors stop the party's sight (off for a map whose walls are wrong or decorative). */
  wallsBlockSight: boolean
  sortOrder: number
  createdAt: number
  updatedAt: number
}

export type MapPatch = Partial<
  Pick<
    MapRecord,
    | 'name'
    | 'parentMapId'
    | 'layer'
    | 'footprint'
    | 'layerZoom'
    | 'floorName'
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
    | 'lighting'
    | 'wallsBlockSight'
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
  /** Layer the marker belongs to: it shows only while the map is zoomed to that layer (null = at every zoom). */
  layer: MapLayer | null
  /** null = world pin shared by every campaign; otherwise only shown in this campaign. */
  campaignId: string | null
  /** Wiki page / NPC / quest this pin marks (opens in the drawer). */
  entityKind: EntityKind | null
  entityId: string | null
  /** Phase 23: the first item of this one's series (a later dated version), or the world series a campaign row replaces. */
  baseId: string | null
  /** Phase 23: the date it shows from, in the world calendar (null = from the beginning). */
  validFrom: MarkerDate | null
  /** Phase 23: the first date it is gone (null = never). */
  validUntil: MarkerDate | null
  /** Phase 23: a World History era it lasts for (its own dates are then ignored). */
  eraId: string | null
  /** Phase 23, campaign rows: the world series is gone in this campaign. */
  removed: boolean
  createdAt: number
  updatedAt: number
}

type PinEditable =
  | 'category'
  | 'title'
  | 'description'
  | 'playerVisible'
  | 'linkedMapId'
  | 'layer'
  | 'campaignId'
  | 'entityKind'
  | 'entityId'
  | 'validFrom'
  | 'validUntil'
  | 'eraId'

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
  /** Resources gathered here (a resource zone); empty for plain encounter zones. */
  resources: ZoneResource[]
  /** null = shared by every campaign in the world. */
  campaignId: string | null
  /** Phase 23: the first item of this one's series (a later dated version), or the world series a campaign row replaces. */
  baseId: string | null
  /** Phase 23: the date it shows from, in the world calendar (null = from the beginning). */
  validFrom: MarkerDate | null
  /** Phase 23: the first date it is gone (null = never). */
  validUntil: MarkerDate | null
  /** Phase 23: a World History era it lasts for (its own dates are then ignored). */
  eraId: string | null
  /** Phase 23, campaign rows: the world series is gone in this campaign. */
  removed: boolean
  createdAt: number
  updatedAt: number
}

type ZoneEditable = 'name' | 'color' | 'playerVisible' | 'randomTableId' | 'notes' | 'resources' | 'campaignId' | 'validFrom' | 'validUntil' | 'eraId'

export type ZoneCreate = Pick<ZoneRecord, 'mapId' | 'points'> & Partial<Pick<ZoneRecord, ZoneEditable>>

export type ZonePatch = Partial<Pick<ZoneRecord, 'points' | ZoneEditable>>

/** A pin or a zone, for the version operations (Phase 23). */
export type MarkerKind = 'pin' | 'zone'

/* ------------------------------ World Wiki ------------------------------ */

/** World pages (location … item) and homebrew rules entries (spell … feat, see `shared/homebrew.ts`). */
export const WIKI_TYPES = ['location', 'faction', 'lore', 'deity', 'shop', 'item', 'spell', 'class', 'subclass', 'species', 'feat', 'recipe'] as const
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
  /** Species adjustment overlay (with the creature's total level in `level`); null = none. */
  overlay: CharacterOverlayState | null
  createdAt: number
  updatedAt: number
}

export type CreatureCreate = Pick<CreatureRecord, 'kind' | 'name'> &
  Partial<Pick<CreatureRecord, 'source' | 'stats' | 'roleplay' | 'notes' | 'tags' | 'overlay' | 'portraitPath'>>
export type CreaturePatch = Partial<
  Pick<CreatureRecord, 'kind' | 'name' | 'source' | 'stats' | 'roleplay' | 'notes' | 'tags' | 'portraitPath' | 'overlay'>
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
  /** Shared with the players: on the Player View quest board (title, status, summary, giver, stages not hidden). */
  playerVisible: boolean
  sortOrder: number
  createdAt: number
  updatedAt: number
}

export type QuestCreate = Pick<QuestRecord, 'title'> &
  Partial<Pick<QuestRecord, 'status' | 'summary' | 'giverId' | 'stages' | 'rewards' | 'xp' | 'notes' | 'playerVisible'>>
export type QuestPatch = Partial<
  Pick<QuestRecord, 'title' | 'status' | 'summary' | 'giverId' | 'stages' | 'rewards' | 'xp' | 'notes' | 'playerVisible' | 'sortOrder'>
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
  /** Experience points (ignored in milestone campaigns). */
  xp: number
  /** Coins the character carries. */
  coins: Coins
  inspiration: boolean
  /** 0–6 */
  exhaustion: number
  conditions: string[]
  notes: RichDoc
  portraitPath: string | null
  /** Spell slots, pact magic, known / prepared spells and concentration. */
  spellcasting: Spellcasting
  /** Languages, saves, armor, attacks, scaling features, renown and death saves (house rules). */
  sheet: PcSheet
  /** Species adjustment overlay; null = none. */
  overlay: CharacterOverlayState | null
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

/* ---------------------------- Loot, coins & XP --------------------------- */

export const COIN_KINDS = ['pp', 'gp', 'ep', 'sp', 'cp'] as const
export type CoinKind = (typeof COIN_KINDS)[number]
export type Coins = Record<CoinKind, number>

export function emptyCoins(): Coins {
  return { pp: 0, gp: 0, ep: 0, sp: 0, cp: 0 }
}

export const XP_MODES = ['xp', 'milestone'] as const
export type XpMode = (typeof XP_MODES)[number]

/** Campaign content: an item the party found. `ownerId` null = shared stash. */
export interface LootItemRecord {
  id: string
  campaignId: string
  name: string
  qty: number
  /** Value of one item in gp. */
  valueGp: number
  /** Weight of one item in pounds (0 = not tracked). */
  weightLb: number
  /** Character carrying it; null = party stash. */
  ownerId: string | null
  requiresAttunement: boolean
  attuned: boolean
  /** Magic item page in the wiki, if any. */
  wikiId: string | null
  notes: string
  sortOrder: number
  createdAt: number
  updatedAt: number
}

type LootEditable = 'name' | 'qty' | 'valueGp' | 'weightLb' | 'ownerId' | 'requiresAttunement' | 'attuned' | 'wikiId' | 'notes' | 'sortOrder'
export type LootItemCreate = Pick<LootItemRecord, 'name'> & Partial<Pick<LootItemRecord, LootEditable>>
export type LootItemPatch = Partial<Pick<LootItemRecord, LootEditable>>

/** One XP award: `amount` split evenly between `recipientIds`. */
/** One character's part of an XP award that isn't split evenly (3.5e: XP depends on each character's level). */
export interface XpShare {
  characterId: string
  xp: number
}

export interface XpAwardRecord {
  id: string
  campaignId: string
  amount: number
  /** XP each recipient received (amount / recipients, rounded down); the average when `shares` is set. */
  each: number
  reason: string
  recipientIds: string[]
  /** Per-character amounts (they add up to `amount`); null = split evenly (`each`). */
  shares: XpShare[] | null
  encounterId: string | null
  createdAt: number
}

export type XpAwardCreate = Pick<XpAwardRecord, 'amount' | 'reason' | 'recipientIds'> & {
  encounterId?: string | null
  /** Per-character amounts; when set, `amount` and `recipientIds` are taken from them. */
  shares?: XpShare[] | null
}

export interface XpAwardResult {
  award: XpAwardRecord
  /** Characters whose XP changed. */
  characters: CharacterRecord[]
}

/* -------------------------------- Combat -------------------------------- */

export const ENCOUNTER_STATUSES = ['planned', 'running', 'finished'] as const
export type EncounterStatus = (typeof ENCOUNTER_STATUSES)[number]

/**
 * 2024 rules (Low / Moderate / High XP budgets), 2014 rules (Easy…Deadly with multipliers) or
 * 3.5e (encounter level against the party level, XP by character level).
 */
export const ENCOUNTER_RULES = ['2024', '2014', '3.5e'] as const
export type EncounterRules = (typeof ENCOUNTER_RULES)[number]

export interface CombatCondition {
  name: string
  /** Rounds left; counts down at the end of the combatant's turn. null = until removed. */
  rounds: number | null
  /** Damage rolled at the start of each of the combatant's turns (bleeding), e.g. "1d4". */
  damage?: string
  damageType?: string
}

export const COMBATANT_KINDS = ['pc', 'creature', 'custom'] as const
export type CombatantKind = (typeof COMBATANT_KINDS)[number]

/** A combatant's token on a battle map (map pixels: the token's centre). */
export interface CombatToken {
  mapId: string
  x: number
  y: number
  /** Kept off the Player View (the combatant still shows in initiative unless it is hidden too). */
  hidden?: boolean
  /** Size in grid squares set by hand; unset = from the stat block (PCs: 1). */
  squares?: number | null
  /** Players see the creature's portrait on its token (PCs always show theirs). */
  portrait?: boolean
  /** Phase 26: how far this PC sees in the dark, in feet, set by hand; unset = darkvision or the party's light. */
  sightFt?: number | null
}

export interface Combatant {
  id: string
  kind: CombatantKind
  /** Character id (pc) or world creature id (creature); null for SRD copies and custom entries. */
  refId: string | null
  name: string
  /** null until rolled / entered. */
  initiative: number | null
  initiativeBonus: number
  /** For PCs, AC and HP are read live from the party and these are ignored. */
  ac: number
  hpMax: number
  hpCurrent: number
  hpTemp: number
  /** XP for defeating it (0 for PCs and allies). */
  xp: number
  cr: string | null
  /** Allies fight with the party: they don't count towards difficulty or XP. */
  ally: boolean
  conditions: CombatCondition[]
  /** Spell being concentrated on ('' = concentrating, unnamed); null = not concentrating. */
  concentration: string | null
  legendaryMax: number
  legendaryUsed: number
  /** Hidden from players (Player View). */
  hidden: boolean
  defeated: boolean
  /** Stat block snapshot for the inline stat block (SRD copies, custom monsters). */
  stats: StatBlock | null
  notes: string
  /** Action pips used this turn (cleared when its turn starts). */
  spent?: string[]
  /** Actions per turn set by hand; unset = from the house rules. */
  actions?: number | null
  /** Delayed its turn this round (it can act later with "Act now"). */
  delayed?: boolean
  /** Acting after a delay: the turn order continues after this combatant. */
  resumeAfter?: string | null
  /** A monster's own species adjustment overlay (PCs use the character's). */
  overlay?: CharacterOverlayState | null
  /** Its temp HP came from a grant that doesn't stack (temp HP stacking rule; PCs keep it on the sheet). */
  tempLock?: boolean
  /** Its token on a battle map; unset = not on a map. */
  token?: CombatToken | null
  /** What players see instead of its name ("Goblin 2", "?"); empty = its name. PCs always show their own. */
  playerLabel?: string
}

/** Campaign content: an encounter, planned in the builder and run in the initiative tracker. */
export interface EncounterRecord {
  id: string
  campaignId: string
  name: string
  status: EncounterStatus
  rules: EncounterRules
  /** 0 = combat not started. */
  round: number
  /** Combatant whose turn it is. */
  turnId: string | null
  combatants: Combatant[]
  notes: RichDoc
  /** Set once XP for this encounter has been awarded. */
  xpAwarded: boolean
  sortOrder: number
  createdAt: number
  updatedAt: number
}

type EncounterEditable = 'name' | 'status' | 'rules' | 'round' | 'turnId' | 'combatants' | 'notes' | 'xpAwarded' | 'sortOrder'
export type EncounterCreate = Pick<EncounterRecord, 'name'> & Partial<Pick<EncounterRecord, EncounterEditable>>
export type EncounterPatch = Partial<Pick<EncounterRecord, EncounterEditable>>

/* ----------------------------- Random tables ----------------------------- */

export interface TableEntry {
  id: string
  /** Relative chance (also the width of its range on the die). */
  weight: number
  /** May contain inline rolls `{2d6}` and nested tables `{@Table name}`. */
  text: string
}

/** World content: a random table. */
export interface RandomTableRecord {
  id: string
  worldId: string
  name: string
  /** Folder / category, e.g. "Encounters", "Names". */
  folder: string
  description: string
  /** Die to roll, e.g. "1d100"; '' = 1d(total weight). */
  dice: string
  entries: TableEntry[]
  createdAt: number
  updatedAt: number
}

type TableEditable = 'name' | 'folder' | 'description' | 'dice' | 'entries'
export type RandomTableCreate = Pick<RandomTableRecord, 'name'> & Partial<Pick<RandomTableRecord, TableEditable>>
export type RandomTablePatch = Partial<Pick<RandomTableRecord, TableEditable>>

/* ----------------------------- Fog of war ----------------------------- */

/**
 * One fog edit, applied in order over a fully fogged map: `reveal` cuts the shape out of the fog,
 * `hide` paints it back. Rect: [x, y, w, h]. Poly: flat [x1, y1, …]. Stroke: a brush path of
 * width 2 × `radius`.
 */
export interface FogShape {
  mode: 'reveal' | 'hide'
  /** `area` (Phase 26): several rings in `rings`, filled even-odd (sight with holes in it); `points` is empty. */
  type: 'rect' | 'poly' | 'stroke' | 'area'
  points: number[]
  radius?: number
  rings?: number[][]
}

/** Campaign state of one map: fog of war and the party token. */
export interface MapStateRecord {
  mapId: string
  campaignId: string
  fogEnabled: boolean
  fog: FogShape[]
  /** Party token position in map pixels; null = not placed. */
  partyX: number | null
  partyY: number | null
  /** Phase 26: doors this campaign opened or closed (door id → open); others keep the map's own state. */
  doors: Record<string, boolean>
  /** Phase 26: lights this campaign lit or put out (light id → on); others are on. */
  lights: Record<string, boolean>
  updatedAt: number
}

export type MapStatePatch = Partial<Pick<MapStateRecord, 'fogEnabled' | 'fog' | 'partyX' | 'partyY' | 'doors' | 'lights'>>

/* ------------------------------- Handouts ------------------------------- */

export const HANDOUT_KINDS = ['image', 'text', 'video'] as const
export type HandoutKind = (typeof HANDOUT_KINDS)[number]

/** Something to show the players: a picture (letter, portrait, item) or a text. Scoped like pins. */
export interface HandoutRecord {
  id: string
  worldId: string
  /** null = shared by every campaign in the world. */
  campaignId: string | null
  title: string
  kind: HandoutKind
  /** Image in the world folder (`handouts/<uuid>.png`). */
  imagePath: string | null
  /** Text shown to the players (text handouts, or a caption). */
  text: string
  /** DM-only notes. */
  notes: string
  /** Wiki page, NPC or World History entry the handout was made from ("Show to players"); null otherwise. */
  entityKind: HandoutSourceKind | null
  entityId: string | null
  sortOrder: number
  createdAt: number
  updatedAt: number
}

type HandoutEditable = 'title' | 'kind' | 'text' | 'notes' | 'campaignId' | 'sortOrder' | 'entityKind' | 'entityId'
export type HandoutCreate = Pick<HandoutRecord, 'title' | 'kind'> & Partial<Pick<HandoutRecord, HandoutEditable>>
export type HandoutPatch = Partial<Pick<HandoutRecord, HandoutEditable>>

/* ----------------------------- Lore reactions ----------------------------- */

/** What can react: a wiki page (location, faction, shop, lore, item), an NPC or monster, or a quest. */
export const REACTION_SOURCES = ['wiki', 'creature', 'quest'] as const
export type ReactionSourceKind = (typeof REACTION_SOURCES)[number]

/**
 * What a reaction is to: a particular player character, an item someone carries, a spell, a school
 * of magic or a damage type their spells use, their class, their species, or any other trait
 * (matched in the character's name, classes, species and notes).
 */
export const REACTION_TRIGGERS = ['character', 'item', 'spell', 'school', 'damage', 'class', 'species', 'trait'] as const
export type ReactionTrigger = (typeof REACTION_TRIGGERS)[number]

export const ATTITUDES = ['friendly', 'wary', 'hostile', 'afraid', 'curious', 'other'] as const
export type Attitude = (typeof ATTITUDES)[number]

/**
 * A lore reaction: "Brother Aldous recognises the holy symbol of Bane and refuses to help its
 * bearer." World content unless it is about one campaign's character or comes from a quest
 * (then `campaignId` is set, like campaign pins). Not part of campaign snapshots.
 */
export interface LoreReactionRecord {
  id: string
  worldId: string
  /** null = every campaign in the world. */
  campaignId: string | null
  sourceKind: ReactionSourceKind
  sourceId: string
  trigger: ReactionTrigger
  /**
   * The character id (`character`), an item wiki page id or compendium item id (`item`), or a
   * compendium spell id (`spell`); null when only `target` is matched.
   */
  targetRef: string | null
  /** What to look for and show: an item or spell name, school, damage type, class, species or trait. */
  target: string
  attitude: Attitude
  /** The reaction, in a line or two. */
  reaction: string
  /** Optional check, e.g. "DC 15 Insight to notice the glare". */
  check: string
  /** No alerts while muted. */
  muted: boolean
  sortOrder: number
  createdAt: number
  updatedAt: number
}

type ReactionEditable = 'trigger' | 'targetRef' | 'target' | 'attitude' | 'reaction' | 'check' | 'muted' | 'sortOrder'
export type LoreReactionCreate = Pick<LoreReactionRecord, 'sourceKind' | 'sourceId' | 'trigger' | 'target'> & Partial<Pick<LoreReactionRecord, ReactionEditable>>
export type LoreReactionPatch = Partial<Pick<LoreReactionRecord, ReactionEditable>>

/**
 * Where a reaction came up: the party met the source (in combat, near it on the map, at its shop,
 * on its page during a live session, or as a quest moved on), or a character cast a spell near it.
 */
export const LORE_CONTEXTS = ['combat', 'cast', 'map', 'shop', 'quest'] as const
export type LoreContext = (typeof LORE_CONTEXTS)[number]

/** A reaction that came up in play: the DM's Lore inbox (campaign content, like the session log). */
export interface LoreAlertRecord {
  id: string
  campaignId: string
  reactionId: string
  /** The character it came up for; null = the party (an item in the stash). */
  characterId: string | null
  context: LoreContext
  /** What matched, e.g. "carries Holy Symbol of Bane" or "cast Animate Dead". */
  detail: string
  /** Live session at the time, if any. */
  sessionId: string | null
  gameTime: number | null
  dismissed: boolean
  createdAt: number
}

export type LoreAlertCreate = Pick<LoreAlertRecord, 'reactionId' | 'characterId' | 'context' | 'detail'>

/* ---------------------------- Party knowledge ---------------------------- */

/** World entries the party can know about: wiki pages (places, factions, lore…) and NPCs. */
export const KNOWLEDGE_KINDS = ['wiki', 'creature'] as const
export type KnowledgeKind = (typeof KNOWLEDGE_KINDS)[number]
/** What a handout can be made from: what the party can know, and World History entries. */
export type HandoutSourceKind = KnowledgeKind | 'history'

/** Campaign content: a world entry the party knows about, shown on the Player View quest board. */
export interface KnowledgeRecord {
  id: string
  campaignId: string
  entityKind: KnowledgeKind
  entityId: string
  /** What the players know about it, written for them (never the DM's notes). */
  note: string
  /** In-game time it was discovered (minutes); null if unknown. */
  discoveredAt: number | null
  sortOrder: number
  createdAt: number
  updatedAt: number
}

export type KnowledgeCreate = Pick<KnowledgeRecord, 'entityKind' | 'entityId'> & Partial<Pick<KnowledgeRecord, 'note' | 'discoveredAt'>>
export type KnowledgePatch = Partial<Pick<KnowledgeRecord, 'note' | 'discoveredAt' | 'sortOrder'>>

/* ------------------------------- Calendar ------------------------------- */

/** Campaign content: something that happens on a day of the in-game calendar. */
export interface CalendarEventRecord {
  id: string
  campaignId: string
  title: string
  /** Absolute day number (minutes / 1440). */
  day: number
  /** Repeats every year on the same month and day (holidays, birthdays). */
  yearly: boolean
  notes: string
  createdAt: number
  updatedAt: number
}

type CalendarEventEditable = 'title' | 'day' | 'yearly' | 'notes'
export type CalendarEventCreate = Pick<CalendarEventRecord, 'title' | 'day'> & Partial<Pick<CalendarEventRecord, CalendarEventEditable>>
export type CalendarEventPatch = Partial<Pick<CalendarEventRecord, CalendarEventEditable>>

/* ------------------------------- Sessions ------------------------------- */

export const SESSION_STATUSES = ['planned', 'live', 'done'] as const
export type SessionStatus = (typeof SESSION_STATUSES)[number]

/** Campaign content: one game session, with its prep notes and a live log. */
export interface SessionRecord {
  id: string
  campaignId: string
  number: number
  title: string
  status: SessionStatus
  /** Real-world date it was (or will be) played, YYYY-MM-DD; '' = not set. */
  playedOn: string
  prep: RichDoc
  recap: RichDoc
  /** Real time (ms) the session was started / ended. */
  startedAt: number | null
  endedAt: number | null
  /** In-game time at the start / end. */
  gameStart: number | null
  gameEnd: number | null
  createdAt: number
  updatedAt: number
}

type SessionEditable = 'number' | 'title' | 'status' | 'playedOn' | 'prep' | 'recap' | 'startedAt' | 'endedAt' | 'gameStart' | 'gameEnd'
export type SessionCreate = Partial<Pick<SessionRecord, SessionEditable>>
export type SessionPatch = Partial<Pick<SessionRecord, SessionEditable>>

export const LOG_KINDS = ['note', 'combat', 'xp', 'quest', 'loot', 'time', 'roll', 'lore'] as const
export type LogKind = (typeof LOG_KINDS)[number]

export interface SessionLogRecord {
  id: string
  sessionId: string
  campaignId: string
  /** Real time (ms). */
  at: number
  /** In-game time when it was logged. */
  gameTime: number | null
  kind: LogKind
  text: string
}

export type SessionLogCreate = Pick<SessionLogRecord, 'sessionId' | 'kind' | 'text'> & Partial<Pick<SessionLogRecord, 'gameTime'>>
export type SessionLogPatch = Partial<Pick<SessionLogRecord, 'text' | 'kind'>>

/* ------------------------------ Shops (Phase 5) ------------------------------ */

/** How a shop stands in one campaign: stock sold, prices, restocking and items bought from the party. */
export interface ShopStateRecord {
  campaignId: string
  /** Wiki page of type `shop`. */
  shopId: string
  /** Price multiplier in percent for what the shop sells (shopkeeper attitude). */
  attitudePct: number
  /** Percent of an item's value the shop pays when buying from the party. */
  buyPct: number
  /** The DM set `buyPct` for this shop; otherwise it is the campaign's default (shop selling rate rule). */
  buyPctSet: boolean
  /** Restock every N in-game days; 0 = never. */
  restockDays: number
  /** In-game minutes of the last restock; null = not tracked yet. */
  lastRestock: number | null
  /** Units sold per inventory item id since the last restock. */
  sold: Record<string, number>
  /** Items the shop bought from the party, now for sale (qty is a number in text, like inventory). */
  extra: ShopItem[]
  updatedAt: number
}

export type ShopStatePatch = Partial<Pick<ShopStateRecord, 'attitudePct' | 'buyPct' | 'buyPctSet' | 'restockDays'>>

export const TRADE_KINDS = ['buy', 'sell'] as const
export type TradeKind = (typeof TRADE_KINDS)[number]

/** One purchase or sale, kept so it can be shown and undone. */
export interface ShopTransactionRecord {
  id: string
  campaignId: string
  shopId: string
  kind: TradeKind
  /** Inventory or extra item id (buy); null for sales. */
  itemId: string | null
  itemName: string
  qty: number
  /** Total price in copper. */
  totalCp: number
  /** Character whose purse paid or received; null = party stash. */
  characterId: string | null
  /** Signed change applied to the purse, so undo restores the exact coins. */
  coins: Coins
  /** Loot row created or changed by the trade. */
  lootItemId: string | null
  /** The loot row before a sale (to restore it on undo). */
  lootSnapshot: LootItemRecord | null
  gameTime: number | null
  undone: boolean
  createdAt: number
}

export interface ShopBuyInput {
  shopId: string
  itemId: string
  qty: number
  /** Agreed price per item in copper (after attitude and haggling). */
  unitCp: number
  /** Paying character; null = party stash. */
  characterId: string | null
}

export interface ShopSellInput {
  shopId: string
  lootItemId: string
  qty: number
  /** Agreed price per item in copper. */
  unitCp: number
}

/** Everything a trade changed, for the renderer's stores. */
export interface ShopTradeResult {
  state: ShopStateRecord
  transaction: ShopTransactionRecord
  /** Characters whose coins changed. */
  characters: CharacterRecord[]
  /** New party stash when it changed. */
  stashCoins: Coins | null
  loot: { upserted: LootItemRecord[]; removed: string[] }
}

/* ------------------------- Gathering (Phase 18) ------------------------- */

/** Profession XP and field time a gather or study gave a character (undo takes it back). */
export interface ProfessionGain {
  characterId: string
  profession: string
  xp: number
  fieldMinutes: number
}

/** Campaign content: one successful search and what it gathered. Earlier finds raise the DC. */
export interface GatheringFindRecord {
  id: string
  campaignId: string
  /** The map the party token was on (null = no map). */
  mapId: string | null
  /** The resource zone it came from, if any. */
  zoneId: string | null
  /** The area finds count in: a grid cell (`hex:r,c`, `sq:c,r`), `zone:<id>` or `map`. */
  areaKey: string
  resource: string
  /** Tier id of the gathering rule. */
  tier: string
  profession: string
  characterId: string | null
  units: number
  minutes: number
  gains: ProfessionGain[]
  /** The loot row the units went to, and how many (undo removes them). */
  lootId: string | null
  lootQty: number
  /** In-game time of the find (minutes since year 0). */
  foundAt: number
  note: string
  createdAt: number
  updatedAt: number
}

export interface GatherInput {
  mapId: string | null
  zoneId: string | null
  areaKey: string
  resource: string
  tier: string
  profession: string
  characterId: string | null
  units: number
  minutes: number
  gains: ProfessionGain[]
  /** Who carries the units: the gatherer (true) or the party stash. */
  carry: boolean
  note: string
}

export interface GatherResult {
  /** The find written, or removed by an undo. */
  find: GatheringFindRecord
  /** Characters whose professions changed. */
  characters: CharacterRecord[]
  loot: { upserted: LootItemRecord[]; removed: string[] }
}

/* ------------------------- Crafting (Phase 20) ------------------------- */

export const CRAFT_KINDS = ['craft', 'salvage'] as const
export type CraftKind = (typeof CRAFT_KINDS)[number]
export const CRAFT_STATUSES = ['active', 'success', 'failure'] as const
export type CraftStatus = (typeof CRAFT_STATUSES)[number]

/** The crafting check, rolled when the project starts. */
export interface CraftCheck {
  rolls: number[]
  kept: number
  mode: 'normal' | 'advantage' | 'disadvantage'
  bonus: number
  dc: number
  total: number
  success: boolean
  nat1: boolean
  nat20: boolean
  /** A natural 20 halved the work. */
  halved: boolean
  /** A failed natural 1 loses the materials. */
  ruined: boolean
  /** The natural 1 may still be re-rolled once (for more work). */
  canReroll: boolean
  rerolled: boolean
}

/** A material a project took from loot (or used from outside it, `lootId` null). */
export interface CraftMaterial {
  name: string
  lootId: string | null
  qty: number
  /** The loot row as it was, to bring it back if it was used up. */
  item: LootItemCreate | null
}

/** Loot a project put in (its result, materials given back or salvaged): undo takes it out again. */
export interface CraftOutput {
  lootId: string
  name: string
  qty: number
}

/** Campaign content: a crafting project worked in blocks on the clock, or an item taken apart. */
export interface CraftingProjectRecord {
  id: string
  campaignId: string
  kind: CraftKind
  /** The recipe page (world content), null when typed in by hand or the page was deleted. */
  recipeId: string | null
  name: string
  profession: string
  characterId: string | null
  /** Material tier id or name. */
  tier: string
  complexity: string
  dc: number
  blocksTotal: number
  blocksDone: number
  /** Workers: blocks of work done per block of time. */
  crew: number
  materials: CraftMaterial[]
  resultName: string
  resultQty: number
  /** The result goes to the crafter (true) or the party stash. */
  carry: boolean
  status: CraftStatus
  check: CraftCheck | null
  outputs: CraftOutput[]
  gains: ProfessionGain[]
  /** Salvage: the share of the materials kept (percent). */
  salvagePct: number | null
  /** In-game time (minutes since year 0). */
  startedAt: number
  finishedAt: number | null
  note: string
  createdAt: number
  updatedAt: number
}

export interface CraftStartInput {
  recipeId: string | null
  name: string
  profession: string
  characterId: string | null
  tier: string
  complexity: string
  dc: number
  blocks: number
  crew: number
  materials: { name: string; lootId: string | null; qty: number }[]
  resultName: string
  resultQty: number
  carry: boolean
  check: CraftCheck | null
  note: string
}

export interface CraftSalvageInput {
  /** The item taken apart (one of it). */
  lootId: string
  recipeId: string | null
  profession: string
  characterId: string | null
  pct: number
  /** Materials back, already worked out from the recipe and the share. */
  returns: { name: string; qty: number }[]
  blocks: number
  xp: number
  /** Who carries what comes back: the character (true) or the party stash. */
  carry: boolean
  note: string
}

export interface CraftResult {
  projects: CraftingProjectRecord[]
  /** Projects removed (a cancel or an undo). */
  removed: string[]
  characters: CharacterRecord[]
  loot: { upserted: LootItemRecord[]; removed: string[] }
}

/* ------------------------- NPC & monster tracker (Phase 6) ------------------------- */

/**
 * What a tracked NPC or monster does when in-game time passes:
 * idle (stays), patrol (walks a path), schedule (goes to a stop by time of day),
 * guard (returns to a post), wander (roams a zone or around its post), follow (the party token).
 */
export const TRACKER_MODES = ['idle', 'patrol', 'schedule', 'guard', 'wander', 'follow'] as const
export type TrackerMode = (typeof TRACKER_MODES)[number]

export interface MapPoint {
  x: number
  y: number
}

export interface ScheduleStop {
  id: string
  /** Minute of the day, 0–1439. */
  minute: number
  x: number
  y: number
  label: string
}

export interface TrackerRoutine {
  /** Patrol waypoints in map pixels. */
  path: MapPoint[]
  /** true = loop back to the first waypoint; false = walk back and forth. */
  loop: boolean
  schedule: ScheduleStop[]
  /** Post for guard mode, centre for wander mode without a zone. */
  anchor: MapPoint | null
  /** Encounter zone to wander inside (wander mode). */
  zoneId: string | null
  /** Wander radius around the anchor when there is no zone, in feet. */
  wanderRadius: number
  /** Follow mode: how close to the party it stays, in feet. */
  followDistance: number
  /** Runs from the party while its creature is Bloodied in the running encounter. */
  fleeBloodied: boolean
}

export interface TrackerRecord {
  id: string
  campaignId: string
  mapId: string
  /** NPC or monster entry it stands for (optional). */
  creatureId: string | null
  /** DM-facing name. */
  name: string
  /** What players see next to the token ('' = no label). */
  playerLabel: string
  color: string
  x: number
  y: number
  /** Shown on the Player View (when not under fog). */
  playerVisible: boolean
  mode: TrackerMode
  /** Speed in feet per minute (normal travel pace is 264). */
  speed: number
  /** Distance walked along the patrol cycle, in map pixels. */
  progress: number
  routine: TrackerRoutine
  notes: string
  sortOrder: number
  createdAt: number
  updatedAt: number
}

type TrackerEditable = 'mapId' | 'creatureId' | 'name' | 'playerLabel' | 'color' | 'x' | 'y' | 'playerVisible' | 'mode' | 'speed' | 'progress' | 'routine' | 'notes' | 'sortOrder'
export type TrackerCreate = Pick<TrackerRecord, 'mapId' | 'x' | 'y'> & Partial<Pick<TrackerRecord, TrackerEditable>>
export type TrackerPatch = Partial<Pick<TrackerRecord, TrackerEditable>>

export const OPERATION_STATUSES = ['planned', 'active', 'done', 'failed'] as const
export type OperationStatus = (typeof OPERATION_STATUSES)[number]

export interface OperationStep {
  id: string
  title: string
  /** In-game minute the step happens unless the party stops it; null = no deadline. */
  dueAt: number | null
  done: boolean
  /** When the clock passed the deadline (in-game minutes); null = not yet. */
  firedAt: number | null
  notes: string
}

/** A multi-step plan an NPC, monster or faction carries out over in-game time. */
export interface OperationRecord {
  id: string
  campaignId: string
  name: string
  /** Who runs it: an NPC/monster or a wiki page (faction). */
  ownerKind: EntityKind | null
  ownerId: string | null
  status: OperationStatus
  steps: OperationStep[]
  notes: string
  sortOrder: number
  createdAt: number
  updatedAt: number
}

type OperationEditable = 'name' | 'ownerKind' | 'ownerId' | 'status' | 'steps' | 'notes' | 'sortOrder'
export type OperationCreate = Partial<Pick<OperationRecord, OperationEditable>>
export type OperationPatch = Partial<Pick<OperationRecord, OperationEditable>>

/** A deadline the clock just passed. */
export interface FiredStep {
  operationId: string
  operationName: string
  stepId: string
  stepTitle: string
  dueAt: number
}

/** What happened when the clock moved: trackers that moved, operations whose steps came due. */
export interface TrackerTickResult {
  trackers: TrackerRecord[]
  operations: OperationRecord[]
  fired: FiredStep[]
  /** Tracker ids now fleeing. */
  fleeing: string[]
  /** Characters whose species adjustment clock moved. */
  characters?: CharacterRecord[]
  /** What the clocks did, in words, per character. */
  overlayEvents?: OverlayTickEvent[]
}

export interface OverlayTickEvent {
  characterId: string
  name: string
  text: string
  /** The outcome turned fatal, or stasis began. */
  serious: boolean
}

/* ----------------------------- timeline ----------------------------- */

/** Link-index rows of the campaign (restored with the content they come from). */
export interface SnapshotLink {
  fromKind: string
  fromId: string
  toKind: string
  toId: string
  campaignId: string | null
}

/**
 * Everything that changes as a campaign is played, at one in-game time: campaign-scoped rows
 * plus the party's stash. World content, sessions, the session log and handouts are not included.
 */
export interface CampaignSnapshot {
  version: 1
  gameTime: number | null
  stashCoins: Coins
  quests: QuestRecord[]
  characters: CharacterRecord[]
  encounters: EncounterRecord[]
  loot: LootItemRecord[]
  xpAwards: XpAwardRecord[]
  mapStates: MapStateRecord[]
  calendarEvents: CalendarEventRecord[]
  shopStates: ShopStateRecord[]
  shopTransactions: ShopTransactionRecord[]
  trackers: TrackerRecord[]
  operations: OperationRecord[]
  pins: PinRecord[]
  zones: ZoneRecord[]
  links: SnapshotLink[]
  knowledge: KnowledgeRecord[]
  finds: GatheringFindRecord[]
  crafting: CraftingProjectRecord[]
}

/** The campaign shown as it was at `time` (read-only) while the real clock stays at `presentTime`. */
export interface PastView {
  time: number
  presentTime: number
  /** In-game time of the checkpoint the view is built from (≤ time). */
  recordedAt: number
  /** The requested time was before anything was recorded, so the view starts at `recordedAt`. */
  clamped: boolean
  stashCoins: Coins
}

export type SaveKind = 'manual' | 'auto'

export interface CampaignSaveInfo {
  id: string
  campaignId: string
  name: string
  kind: SaveKind
  gameTime: number | null
  size: number
  createdAt: number
}

export interface TimelineInfo {
  /** Recorded checkpoints of the campaign (in-game times, oldest first). */
  checkpoints: number[]
  saves: CampaignSaveInfo[]
}
