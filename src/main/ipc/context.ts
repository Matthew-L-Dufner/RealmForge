import type { BrowserWindow } from 'electron'
import type { WorldManager } from '../services/worldManager'

export interface MainContext {
  worlds: WorldManager
  getMainWindow(): BrowserWindow | null
  openPlayerView(): void
  closePlayerView(): void
}
