import { create } from 'zustand'
import type { CampaignInfo } from '@shared/domain'
import type { CampaignCopyArgs } from '@preload/types'
import { errorMessage } from '../lib/utils'
import { usePastLock } from './pastLock'
import { useTimeTravel } from './timeTravel'
import { clockIdle, flushCampaignData } from './trackerStore'
import { useUi } from './uiStore'
import { useWorld } from './worldStore'

/**
 * Whole-campaign files and copies: export to a `.rfcampaign` file, import one, duplicate or
 * branch a campaign, and copy or move one into another world. Main does the work; the store
 * makes sure the open campaign's pending edits are written first.
 */
interface CampaignFilesState {
  busy: boolean
  exportCampaign(id: string, wholeWorld: boolean): Promise<string | null>
  importFile(): Promise<CampaignInfo | null>
  duplicate(id: string, name: string, fromSaveId?: string | null): Promise<CampaignInfo | null>
  copyToWorld(id: string, args: CampaignCopyArgs): Promise<boolean>
}

const toast = (message: string, tone: 'info' | 'error' | 'success' = 'info') => useUi.getState().toast(message, tone)

/** The open campaign's edits and clock ticks are written before Main reads it. */
async function settle(id: string) {
  if (useWorld.getState().session?.activeCampaignId !== id) return
  await clockIdle()
  await flushCampaignData()
}

export const useCampaignFiles = create<CampaignFilesState>((set, get) => {
  const run = async <T>(fn: () => Promise<T>): Promise<T | null> => {
    if (get().busy) return null
    set({ busy: true })
    try {
      return await fn()
    } catch (err) {
      toast(errorMessage(err), 'error')
      return null
    } finally {
      set({ busy: false })
    }
  }

  return {
    busy: false,

    exportCampaign: (id, wholeWorld) =>
      run(async () => {
        await settle(id)
        const file = await window.api.campaign.export(id, { wholeWorld })
        if (file) toast(`Exported to ${file}`, 'success')
        return file
      }),

    importFile: () =>
      run(async () => {
        const campaign = await window.api.campaign.importFile()
        if (!campaign) return null
        await useWorld.getState().applySession()
        toast(`Imported “${campaign.name}”`, 'success')
        return campaign
      }),

    duplicate: (id, name, fromSaveId = null) =>
      run(async () => {
        await settle(id)
        const campaign = await window.api.campaign.duplicate(id, { name, fromSaveId })
        await useWorld.getState().applySession()
        toast(`Created “${campaign.name}”`, 'success')
        void useTimeTravel.getState().loadInfo()
        return campaign
      }),

    copyToWorld: async (id, args) => {
      if (args.move && id === useWorld.getState().session?.activeCampaignId && usePastLock.getState().view) {
        toast('Return to the present before moving the campaign', 'error')
        return false
      }
      const ok = await run(async () => {
        await settle(id)
        const res = await window.api.campaign.copyToWorld(id, args)
        await useWorld.getState().applySession(res.session)
        toast(`${args.move ? 'Moved' : 'Copied'} “${res.campaign.name}” to ${res.worldName}`, 'success')
        return true
      })
      return !!ok
    }
  }
})
