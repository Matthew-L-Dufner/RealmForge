/**
 * What the Player View window shows. The DM window builds a frame with only player-safe data
 * (visible pins, fog, unhidden combatants) and Main relays it to the player window.
 */
import type { FogShape, GridType, MapMedia, PinCategory, QuestStatus } from './domain'

export interface PlayerGrid {
  gridType: GridType
  gridVisible: boolean
  gridSize: number
  gridOffsetX: number
  gridOffsetY: number
  gridColor: string
  gridOpacity: number
}

export interface PlayerPin {
  id: string
  x: number
  y: number
  title: string
  category: PinCategory
}

/** An NPC/monster token the DM made visible; no name, notes or routine, only the player label. */
export interface PlayerToken {
  id: string
  x: number
  y: number
  color: string
  label: string
}

/** A combatant's token on the battle map, as players see it: a label, no name, HP or stats. */
export interface PlayerBattleToken {
  id: string
  x: number
  y: number
  /** Width in map pixels. */
  size: number
  /** The player label ("Goblin 2", "?"), or a PC's own name. */
  label: string
  side: 'party' | 'ally' | 'enemy'
  /** PCs' portraits; a creature's only when the DM shows it. */
  portraitPath: string | null
  health: PlayerHealth
  conditions: string[]
  defeated: boolean
  /** Whose turn it is. */
  current: boolean
}

/** A spell area (or other template) the DM shows: its outline in map pixels and a label at its origin. */
export type PlayerArea = ({ kind: 'circle'; x: number; y: number; radius: number } | { kind: 'poly'; points: number[] }) & {
  id: string
  color: string
  label: string
  labelX: number
  labelY: number
}

/** A distance the DM measures for the players. */
export interface PlayerMeasure {
  points: number[]
  label: string
}

/**
 * Phase 25: how a moving map plays on the players' screens: every window finds the same spot in the
 * loop from the wall clock (`epoch`, ms), so only a pause changes this.
 */
export interface PlayerMapMedia {
  kind: MapMedia
  epoch: number
  /** Ms into the loop where the DM paused it; null while playing. */
  pausedAt: number | null
  /** Show the still frame only: the table's *Animate maps* is off, or the video is too large to send. */
  still: boolean
  /** Sent as a still because the video is larger than a joined game may fetch. */
  tooBig?: boolean
}

export interface PlayerMapScene {
  kind: 'map'
  mapId: string
  name: string
  /** World-relative image path (served through rforge-asset://). */
  imagePath: string
  width: number
  height: number
  grid: PlayerGrid
  fog: { enabled: boolean; shapes: FogShape[] }
  pins: PlayerPin[]
  showPinLabels: boolean
  party: { x: number; y: number } | null
  tokens: PlayerToken[]
  /** Tokens of the running encounter's combatants that players may see. */
  combat: PlayerBattleToken[]
  areas: PlayerArea[]
  measure: PlayerMeasure | null
  /** Map rectangle to frame (the DM's view or the active token); null = fit the whole map. */
  view: { x: number; y: number; width: number; height: number } | null
  /** Phase 24: the floor's name when the DM shows it ("Cellar"); never the map's other floors. */
  floor?: string | null
  /** Phase 25: the picture moves (a video in `imagePath`, or an animated GIF); null or missing = a still image. */
  media?: PlayerMapMedia | null
  /** A video map's still frame (while it loads, when it can't play, or when it isn't sent). */
  posterPath?: string | null
  /**
   * Phase 26: what the party sees right now (even-odd rings), sent only while the DM dims what they
   * can't see now; null or missing = no dimming. Never walls, doors, lights or sight ranges.
   */
  sight?: number[][] | null
}

export interface PlayerHandoutScene {
  kind: 'handout'
  id: string
  title: string
  imagePath: string | null
  /** A video clip handout's file. */
  videoPath?: string | null
  /** The text of a text handout, or the caption under an image. */
  text: string
}

/** A quest the DM shared: no notes, rewards, XP or hidden stages. */
export interface PlayerQuest {
  id: string
  title: string
  status: QuestStatus
  summary: string
  /** The quest giver's name, only once the party knows that NPC. */
  giver: string | null
  stages: { text: string; done: boolean }[]
}

/** A place, person or piece of lore the party knows, with the DM's note for the players. */
export interface PlayerKnownEntry {
  id: string
  title: string
  /** e.g. "Location", "Shop", "NPC", "Faction". */
  type: string
  /** The place it is in, only when the party knows that place too. */
  parent: string | null
  note: string
  portraitPath: string | null
}

/** "What the party knows": shared quests, discovered places, people met and known lore. */
export interface PlayerBoardScene {
  kind: 'board'
  quests: PlayerQuest[]
  places: PlayerKnownEntry[]
  people: PlayerKnownEntry[]
  lore: PlayerKnownEntry[]
}

export interface PlayerBlankScene {
  kind: 'blank'
  /** Optional title card, e.g. "Session 12". */
  message: string
}

export type PlayerScene = PlayerMapScene | PlayerBoardScene | PlayerHandoutScene | PlayerBlankScene

export type PlayerHealth = 'unhurt' | 'hurt' | 'bloodied' | 'down'

export interface PlayerCombatant {
  id: string
  name: string
  side: 'party' | 'ally' | 'enemy'
  current: boolean
  /** Exact HP for player characters; a description for everyone else. */
  hp: { current: number; max: number; temp: number } | null
  health: PlayerHealth
  conditions: string[]
}

export interface PlayerInitiative {
  name: string
  round: number
  combatants: PlayerCombatant[]
  /** Where the strip sits: beside the scene or along the bottom. */
  at: 'side' | 'bottom'
  /** Bigger text for a TV across the room. */
  large: boolean
}

/** A player character on the party bar (players see their own exact HP). */
export interface PlayerPartyMember {
  id: string
  name: string
  portraitPath: string | null
  hp: { current: number; max: number; temp: number }
  health: PlayerHealth
  /** Conditions, plus "Exhaustion N" while exhausted. */
  conditions: string[]
  /** The spell the character is concentrating on. */
  concentration: string | null
  /** Death saving throws while at 0 HP (5e), unless a house rule keeps them secret. */
  deathSaves?: { success: number; fail: number; stable: boolean } | null
}

/** A player's roll on the table (rolled in the DM's app). */
export interface PlayerRoll {
  id: string
  /** The character's name. */
  who: string
  label: string
  /** The dice and their results, e.g. "1d20 [14] + 5". */
  detail: string
  total: number
  critical: 'success' | 'failure' | null
}

export interface PlayerFrame {
  scene: PlayerScene
  initiative: PlayerInitiative | null
  /** In-game date/time line, e.g. "16 Mirtul 1492 DR · Evening". */
  clock: string | null
  /** Party HP and conditions bar; null = hidden. */
  party: PlayerPartyMember[] | null
  /** Players' latest rolls, newest first (22b); each window shows a roll for a short while after it first sees it. */
  rolls?: PlayerRoll[]
}

export const BLANK_FRAME: PlayerFrame = { scene: { kind: 'blank', message: '' }, initiative: null, clock: null, party: null }

/** Health description players see for creatures (2024-style "Bloodied" at half HP or less). */
export function healthOf(current: number, max: number): PlayerHealth {
  if (current <= 0) return 'down'
  if (max > 0 && current <= max / 2) return 'bloodied'
  if (current < max) return 'hurt'
  return 'unhurt'
}

/** Basic shape check for frames arriving over IPC (they come from our own window). */
export function isPlayerFrame(v: unknown): v is PlayerFrame {
  if (!v || typeof v !== 'object') return false
  const f = v as Partial<PlayerFrame>
  const kind = (f.scene as { kind?: unknown } | undefined)?.kind
  return kind === 'map' || kind === 'board' || kind === 'handout' || kind === 'blank'
}
