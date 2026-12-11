/**
 * What the Player View window shows. The DM window builds a frame with only player-safe data
 * (visible pins, fog, unhidden combatants) and Main relays it to the player window.
 */
import type { FogShape, GridType, PinCategory } from './domain'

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
  /** Map rectangle to frame (the DM's view); null = fit the whole map. */
  view: { x: number; y: number; width: number; height: number } | null
}

export interface PlayerHandoutScene {
  kind: 'handout'
  id: string
  title: string
  imagePath: string | null
  text: string
}

export interface PlayerBlankScene {
  kind: 'blank'
  /** Optional title card, e.g. "Session 12". */
  message: string
}

export type PlayerScene = PlayerMapScene | PlayerHandoutScene | PlayerBlankScene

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
}

export interface PlayerFrame {
  scene: PlayerScene
  initiative: PlayerInitiative | null
  /** In-game date/time line, e.g. "16 Mirtul 1492 DR · Evening". */
  clock: string | null
}

export const BLANK_FRAME: PlayerFrame = { scene: { kind: 'blank', message: '' }, initiative: null, clock: null }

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
  return kind === 'map' || kind === 'handout' || kind === 'blank'
}
