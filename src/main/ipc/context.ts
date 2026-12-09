import type { BrowserWindow } from 'electron'
import type { CampaignManager } from '../services/campaignManager'

export interface MainContext {
  campaigns: CampaignManager
  getMainWindow(): BrowserWindow | null
  openPlayerView(): void
  closePlayerView(): void
}
