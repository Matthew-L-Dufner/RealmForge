import { create } from 'zustand'
import type { BackupOverview, BackupSettings } from '@shared/domain'
import { errorMessage } from '../lib/utils'
import { clockIdle, flushCampaignData } from './trackerStore'
import { useUi } from './uiStore'
import { useWorld } from './worldStore'

/**
 * The open world's backups and world files: back up now, the automatic schedule and folder,
 * restore and delete, export the world. Main does the work; pending edits are written first so
 * a backup or export has the latest state.
 */
interface WorldBackupsState {
  overview: BackupOverview | null
  busy: null | 'backup' | 'restore' | 'export' | 'settings'
  /** Counts restores, so pages that copied world fields into local state (the World Hub) remount. */
  restores: number
  load(): Promise<void>
  backupNow(label?: string): Promise<boolean>
  setSchedule(patch: Partial<Pick<BackupSettings, 'intervalHours' | 'keep' | 'videos'>>): Promise<void>
  chooseDir(reset?: boolean): Promise<void>
  remove(file: string): Promise<void>
  restore(file: string, backupFirst: boolean): Promise<boolean>
  exportWorld(): Promise<string | null>
  reveal(file?: string): Promise<void>
}

const toast = (message: string, tone: 'info' | 'error' | 'success' = 'info') => useUi.getState().toast(message, tone)

/** Writes every pending edit (and lets a running clock tick finish) before Main copies the world. */
async function settle() {
  await clockIdle()
  await flushCampaignData()
}

export const useWorldBackups = create<WorldBackupsState>((set, get) => {
  const run = async <T>(busy: NonNullable<WorldBackupsState['busy']>, fn: () => Promise<T>): Promise<T | null> => {
    if (get().busy) return null
    set({ busy })
    try {
      return await fn()
    } catch (err) {
      toast(errorMessage(err), 'error')
      return null
    } finally {
      set({ busy: null })
    }
  }

  return {
    overview: null,
    busy: null,
    restores: 0,

    load: async () => {
      if (!useWorld.getState().session) return set({ overview: null })
      try {
        set({ overview: await window.api.backups.overview() })
      } catch (err) {
        toast(errorMessage(err), 'error')
      }
    },

    backupNow: async (label) =>
      (await run('backup', async () => {
        await settle()
        const b = await window.api.backups.create(label)
        set({ overview: await window.api.backups.overview() })
        toast(b.fileCount ? `World backed up with ${b.fileCount} map and image ${b.fileCount === 1 ? 'file' : 'files'}.` : 'World backed up.', 'success')
        return true
      })) ?? false,

    setSchedule: async (patch) => {
      await run('settings', async () => set({ overview: await window.api.backups.updateSettings(patch) }))
    },

    chooseDir: async (reset) => {
      await run('settings', async () => {
        const overview = await window.api.backups.chooseDir(reset)
        if (overview) set({ overview })
      })
    },

    remove: async (file) => {
      await run('settings', async () => set({ overview: await window.api.backups.delete(file) }))
    },

    restore: async (file, backupFirst) =>
      (await run('restore', async () => {
        await settle()
        const session = await window.api.backups.restore(file, { backupFirst })
        await useWorld.getState().applySession(session)
        set({ overview: await window.api.backups.overview(), restores: get().restores + 1 })
        toast('World restored. Pick a campaign to carry on.', 'success')
        return true
      })) ?? false,

    exportWorld: async () =>
      run('export', async () => {
        await settle()
        const file = await window.api.world.export()
        if (file) toast(`World exported to ${file}`, 'success')
        return file
      }),

    reveal: async (file) => {
      try {
        await window.api.backups.reveal(file)
      } catch (err) {
        toast(errorMessage(err), 'error')
      }
    }
  }
})
