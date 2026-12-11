import { create } from 'zustand'
import { formatDate, formatTime, harptos, minutesToDate, normalizeCalendar } from '@shared/calendar'
import type { CampaignInfo, TimelineInfo } from '@shared/domain'
import { errorMessage } from '../lib/utils'
import { loadCodex, useXpLog } from './codexStores'
import { useMaps } from './mapStore'
import { useMapState } from './mapStateStore'
import { usePastLock } from './pastLock'
import { logToLiveSession } from './sessionLogStore'
import { clockIdle, flushCampaignData, useTrackerRuntime } from './trackerStore'
import { useUi } from './uiStore'
import { useWorld } from './worldStore'

/**
 * Viewing the past and reverting. Taking the clock back doesn't change the campaign: Main
 * serves the campaign's state at that time from its checkpoints (read-only) while the real
 * clock stays where it was. From there the DM returns to the present or reverts to that time.
 */
interface TimeTravelState {
  busy: boolean
  /** Checkpoints and saves of the campaign (loaded by the Calendar page). */
  info: TimelineInfo | null
  loadInfo(): Promise<void>
  /** Shows the campaign as it was at `time` (or returns to the present when `time` isn't in the past). */
  viewAt(time: number): Promise<void>
  returnToPresent(): Promise<void>
  /** Reverts the campaign to the viewed time; `saveAs` keeps the current state as a named save first. */
  revert(saveAs: string | null): Promise<boolean>
  save(name: string): Promise<boolean>
  restoreSave(id: string, saveAs: string | null): Promise<boolean>
  renameSave(id: string, name: string): Promise<void>
  deleteSave(id: string): Promise<void>
}

const toast = (message: string, tone: 'info' | 'error' | 'success' = 'info') => useUi.getState().toast(message, tone)

function activeCampaign(): CampaignInfo | null {
  const session = useWorld.getState().session
  return session?.campaigns.find((c) => c.id === session.activeCampaignId) ?? null
}

function dateLabel(minutes: number): string {
  const cal = normalizeCalendar(activeCampaign()?.calendar ?? harptos())
  const d = minutesToDate(cal, minutes)
  return `${formatDate(cal, d)}, ${formatTime(d.minuteOfDay)}`
}

/** Reloads everything campaign-scoped from Main (which answers from the past while viewing it). */
async function reloadCampaignData(): Promise<void> {
  useMapState.getState().reset()
  useTrackerRuntime.setState({ fleeing: [] })
  if (useUi.getState().drawer?.kind === 'shop') useUi.getState().closeDrawer()
  const mapId = useMaps.getState().activeMapId
  await Promise.all([loadCodex(), useXpLog.getState().load(), useMaps.getState().selectMap(mapId)])
}

/** The campaign after a revert or restore: Main saved it, so only apply it here. */
function applyCampaign(c: CampaignInfo) {
  useWorld.getState().applyCampaign(c.id, { gameTime: c.gameTime, stashCoins: c.stashCoins })
}

export const useTimeTravel = create<TimeTravelState>((set, get) => {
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
    info: null,

    loadInfo: async () => {
      if (!activeCampaign()) return set({ info: null })
      try {
        // A clock change records its checkpoint in the tick queue; list after it.
        await clockIdle()
        set({ info: await window.api.timeline.info() })
      } catch (err) {
        toast(errorMessage(err), 'error')
      }
    },

    viewAt: async (time) => {
      const campaign = activeCampaign()
      if (!campaign) return
      const current = usePastLock.getState().view
      const present = current?.presentTime ?? campaign.gameTime ?? normalizeCalendar(campaign.calendar ?? harptos()).start
      const target = Math.max(0, Math.round(time))
      if (target >= present) {
        if (current) await get().returnToPresent()
        return
      }
      await run(async () => {
        if (!current) {
          // The view must start from the latest state: write pending edits and finish clock ticks.
          await clockIdle()
          await flushCampaignData()
        }
        const view = await window.api.timeline.view(target)
        if (!view) {
          // Nothing recorded yet (the clock never moved forward), so there's no past to show:
          // the clock itself goes back.
          usePastLock.setState({ view: null })
          useWorld.getState().patchCampaign(campaign.id, { gameTime: target })
          logToLiveSession('time', `Clock set back to ${dateLabel(target)}`)
          toast('No earlier campaign state is recorded yet, so the clock was simply set back')
          return
        }
        usePastLock.setState({ view })
        await reloadCampaignData()
        useWorld.getState().applyCampaign(campaign.id, { gameTime: view.time, stashCoins: view.stashCoins })
        if (view.clamped) toast(`Nothing is recorded before ${dateLabel(view.recordedAt)}; showing the earliest record`)
      })
    },

    returnToPresent: async () => {
      await run(async () => {
        await window.api.timeline.present()
        usePastLock.setState({ view: null })
        const session = await window.api.world.session()
        const fresh = session?.campaigns.find((c) => c.id === session.activeCampaignId)
        if (fresh) applyCampaign(fresh)
        await reloadCampaignData()
      })
    },

    revert: async (saveAs) => {
      const view = usePastLock.getState().view
      if (!view) return false
      const ok = await run(async () => {
        const c = await window.api.timeline.revert(view.time, saveAs)
        usePastLock.setState({ view: null })
        applyCampaign(c)
        await reloadCampaignData()
        logToLiveSession('time', `Campaign reverted to ${dateLabel(view.time)}${saveAs !== null ? ` (saved “${saveAs}” first)` : ''}`)
        toast(`Campaign reverted to ${dateLabel(view.time)}`, 'success')
        return true
      })
      void get().loadInfo()
      return !!ok
    },

    save: async (name) => {
      const ok = await run(async () => {
        await clockIdle()
        await flushCampaignData()
        await window.api.timeline.save(name)
        toast(`Saved “${name.trim() || 'Saved state'}”`, 'success')
        return true
      })
      void get().loadInfo()
      return !!ok
    },

    restoreSave: async (id, saveAs) => {
      const save = get().info?.saves.find((s) => s.id === id)
      const ok = await run(async () => {
        if (!usePastLock.getState().view) {
          await clockIdle()
          await flushCampaignData()
        }
        const c = await window.api.timeline.restore(id, saveAs)
        usePastLock.setState({ view: null })
        applyCampaign(c)
        await reloadCampaignData()
        logToLiveSession('time', `Restored the saved state “${save?.name ?? 'Saved state'}”`)
        toast(`Restored “${save?.name ?? 'Saved state'}”`, 'success')
        return true
      })
      void get().loadInfo()
      return !!ok
    },

    renameSave: async (id, name) => {
      await run(() => window.api.timeline.renameSave(id, name))
      void get().loadInfo()
    },

    deleteSave: async (id) => {
      await run(() => window.api.timeline.deleteSave(id))
      void get().loadInfo()
    }
  }
})
