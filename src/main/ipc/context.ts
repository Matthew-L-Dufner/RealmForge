import type { BrowserWindow } from 'electron'
import type { PlayerFrame } from '../../shared/playerView'
import type { WorldManager } from '../services/worldManager'
import type { GameService } from './game'

export interface MainContext {
  worlds: WorldManager
  getMainWindow(): BrowserWindow | null
  openPlayerView(): void
  closePlayerView(): void
  isPlayerViewOpen(): boolean
  /** Stores the frame and forwards it to the Player View window. */
  publishPlayerFrame(frame: PlayerFrame): void
  playerFrame(): PlayerFrame
  /** Hosting and joining games (Phase 22a). */
  game: GameService
}
