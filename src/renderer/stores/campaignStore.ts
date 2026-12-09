import { create } from 'zustand'
import type { CampaignInfo, RecentCampaign } from '@shared/domain'
import { errorMessage } from '../lib/utils'
import { useUi } from './uiStore'
import { useMaps } from './mapStore'

interface CampaignState {
  campaign: CampaignInfo | null
  recent: RecentCampaign[]
  ready: boolean
  init(): Promise<void>
  create(parentDir: string, name: string): Promise<boolean>
  open(dir: string): Promise<boolean>
  openDialog(): Promise<void>
  close(): Promise<void>
  update(patch: { name?: string; description?: string }): Promise<void>
  removeRecent(dir: string): Promise<void>
}

async function afterOpen(campaign: CampaignInfo) {
  useUi.getState().setPage('maps')
  useUi.getState().closeDrawer()
  await useMaps.getState().load()
  document.title = `${campaign.name} — RealmForge`
}

export const useCampaign = create<CampaignState>((set) => ({
  campaign: null,
  recent: [],
  ready: false,

  init: async () => {
    const [campaign, recent] = await Promise.all([window.api.campaign.active(), window.api.campaign.recent()])
    set({ campaign, recent, ready: true })
    if (campaign) await afterOpen(campaign)
  },

  create: async (parentDir, name) => {
    try {
      const campaign = await window.api.campaign.create({ parentDir, name })
      set({ campaign, recent: await window.api.campaign.recent() })
      await afterOpen(campaign)
      return true
    } catch (err) {
      useUi.getState().toast(errorMessage(err), 'error')
      return false
    }
  },

  open: async (dir) => {
    try {
      await useMaps.getState().flushAll()
      const campaign = await window.api.campaign.open(dir)
      set({ campaign, recent: await window.api.campaign.recent() })
      await afterOpen(campaign)
      return true
    } catch (err) {
      useUi.getState().toast(errorMessage(err), 'error')
      return false
    }
  },

  openDialog: async () => {
    try {
      await useMaps.getState().flushAll()
      const campaign = await window.api.campaign.openDialog()
      if (!campaign) return
      set({ campaign, recent: await window.api.campaign.recent() })
      await afterOpen(campaign)
    } catch (err) {
      useUi.getState().toast(errorMessage(err), 'error')
    }
  },

  close: async () => {
    await useMaps.getState().flushAll()
    await window.api.campaign.close()
    useMaps.getState().reset()
    useUi.getState().closeDrawer()
    document.title = 'RealmForge'
    set({ campaign: null, recent: await window.api.campaign.recent() })
  },

  update: async (patch) => {
    try {
      const campaign = await window.api.campaign.update(patch)
      set({ campaign })
      document.title = `${campaign.name} — RealmForge`
    } catch (err) {
      useUi.getState().toast(errorMessage(err), 'error')
    }
  },

  removeRecent: async (dir) => {
    set({ recent: await window.api.campaign.removeRecent(dir) })
  }
}))
