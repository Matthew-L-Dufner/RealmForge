import { create } from 'zustand'
import { rulesEdition, type CampaignInfo, type CampaignPatch, type GameRules, type RecentWorld, type WorldPatch, type WorldSession } from '@shared/domain'
import { withoutDayOffset, type CalendarConfig } from '@shared/calendar'
import { createDebouncedSaver } from '../lib/debounce'
import { errorMessage } from '../lib/utils'
import { flushCodex, loadCodex, resetCodex } from './codexStores'
import { useLore } from './loreStore'
import { useMaps } from './mapStore'
import { usePlayerView } from './playerViewStore'
import { useBattle } from './battleStore'
import { useSessionLog } from './sessionLogStore'
import { useMapState } from './mapStateStore'
import { blockedInPast, usePastLock } from './pastLock'
import { useUi, type PageId } from './uiStore'

interface WorldState {
  session: WorldSession | null
  recent: RecentWorld[]
  ready: boolean
  /** Working on the world without a campaign: the main screen with the World pages only. */
  worldOnly: boolean

  init(): Promise<void>
  createWorld(parentDir: string, name: string): Promise<boolean>
  quickStart(parentDir: string, name: string): Promise<boolean>
  openWorld(dir: string, resumeCampaignId?: string | null): Promise<boolean>
  openDialog(): Promise<void>
  /** Unpacks a `.rfworld` file into a new folder under `parentDir` and opens it on the World Hub. */
  importWorldFile(parentDir: string): Promise<boolean>
  closeWorld(): Promise<void>
  updateWorld(patch: WorldPatch): Promise<void>
  /** From the World Hub: the World pages with no campaign open. */
  enterWorld(page?: PageId): Promise<void>
  /** Back to the World Hub from working on the world alone. */
  exitWorld(): Promise<void>
  /** From a campaign: close it and keep working on the world. */
  worldFromCampaign(): Promise<void>
  removeRecent(dir: string): Promise<void>

  createCampaign(name: string, description?: string): Promise<CampaignInfo | null>
  openCampaign(id: string): Promise<void>
  leaveCampaign(): Promise<void>
  updateCampaign(id: string, patch: CampaignPatch): Promise<void>
  /** Optimistic, debounced campaign edit (coins, XP mode). */
  patchCampaign(id: string, patch: CampaignPatch): void
  /** Writes pending campaign edits now (before Main changes the same row, e.g. a shop trade). */
  flushCampaign(): Promise<void>
  /** Applies a campaign change Main already saved (no save scheduled). */
  applyCampaign(id: string, patch: CampaignPatch): void
  deleteCampaign(id: string): Promise<void>
  /** Applies a session Main returned from another action (or reloads it when none is given). */
  applySession(session?: WorldSession | null): Promise<void>
}

const toast = (err: unknown) => useUi.getState().toast(errorMessage(err), 'error')

/** The session with a new world calendar: campaigns that follow it read their dates in it (each with its own today). */
function withWorldCalendar(session: WorldSession, calendar: CalendarConfig): WorldSession {
  const plain = withoutDayOffset(calendar)
  return {
    ...session,
    world: { ...session.world, calendar: plain },
    campaigns: session.campaigns.map((c) =>
      c.ownCalendar ? c : { ...c, calendar: c.calendar.dayOffset ? { ...plain, dayOffset: c.calendar.dayOffset } : plain }
    )
  }
}

const campaignSaver = createDebouncedSaver<CampaignPatch>((id, patch) => window.api.campaign.update(id, patch), 400, (err) =>
  useUi.getState().toast(`Auto-save failed: ${errorMessage(err)}`, 'error')
)
window.addEventListener('beforeunload', () => void campaignSaver.flush())

function setTitle(session: WorldSession | null) {
  const campaign = session?.campaigns.find((c) => c.id === session.activeCampaignId)
  document.title = session
    ? `${campaign ? `${campaign.name} · ` : ''}${session.world.name} — RealmForge`
    : 'RealmForge'
}

export const useWorld = create<WorldState>((set, get) => {
  /** Applies a new session from Main and (re)loads campaign-scoped data when the campaign changes. */
  const apply = async (session: WorldSession | null) => {
    const prevCampaign = get().session?.activeCampaignId ?? null
    const prevWorld = get().session?.world.id ?? null
    // Working on the world alone ends with the world, or when a campaign opens.
    if (!session || session.world.id !== prevWorld || session.activeCampaignId) set({ worldOnly: false })
    set({ session })
    setTitle(session)
    const changed = session?.activeCampaignId !== prevCampaign || session?.world.id !== prevWorld
    if (!changed) return
    // A past view belongs to the campaign it was opened in (Main drops it on its own too).
    usePastLock.setState({ view: null })
    useUi.getState().closeDrawer()
    if (session?.activeCampaignId) {
      useUi.getState().setPage('maps')
      const rules = session.campaigns.find((c) => c.id === session.activeCampaignId)?.rules
      if (rules) useUi.getState().setRulesEdition(rulesEdition(rules))
      resetCodex()
      useMapState.getState().reset()
      useBattle.getState().reset()
      usePlayerView.getState().reset()
      useSessionLog.getState().reset()
      useLore.getState().reset()
      await Promise.all([useMaps.getState().load(), loadCodex(), useLore.getState().load()])
      // Alerts dedupe against the history just loaded, so the watcher waits for it.
      useLore.setState({ ready: true })
    } else {
      useMaps.getState().reset()
      useMapState.getState().reset()
      useBattle.getState().reset()
      usePlayerView.getState().reset()
      useSessionLog.getState().reset()
      useLore.getState().reset()
      resetCodex()
    }
  }

  const leaveCurrent = async () => {
    await Promise.all([useMaps.getState().flushAll(), useMapState.getState().flushAll(), flushCodex(), campaignSaver.flush()])
  }

  const refreshRecent = async () => set({ recent: await window.api.world.recent() })

  return {
    session: null,
    recent: [],
    ready: false,
    worldOnly: false,

    init: async () => {
      const [session, recent] = await Promise.all([window.api.world.session(), window.api.world.recent()])
      set({ recent, ready: true })
      await apply(session)
    },

    createWorld: async (parentDir, name) => {
      try {
        await leaveCurrent()
        await apply(await window.api.world.create({ parentDir, name }))
        await refreshRecent()
        return true
      } catch (err) {
        toast(err)
        return false
      }
    },

    quickStart: async (parentDir, name) => {
      try {
        await leaveCurrent()
        await apply(await window.api.world.quickStart({ parentDir, name }))
        await refreshRecent()
        return true
      } catch (err) {
        toast(err)
        return false
      }
    },

    openWorld: async (dir, resumeCampaignId) => {
      try {
        await leaveCurrent()
        let session = await window.api.world.open(dir)
        if (resumeCampaignId && session.campaigns.some((c) => c.id === resumeCampaignId)) {
          session = await window.api.campaign.open(resumeCampaignId)
        }
        await apply(session)
        await refreshRecent()
        return true
      } catch (err) {
        toast(err)
        await refreshRecent()
        return false
      }
    },

    openDialog: async () => {
      try {
        await leaveCurrent()
        const session = await window.api.world.openDialog()
        if (!session) return
        await apply(session)
        await refreshRecent()
      } catch (err) {
        toast(err)
      }
    },

    importWorldFile: async (parentDir) => {
      try {
        await leaveCurrent()
        const session = await window.api.world.importFile(parentDir)
        if (!session) return false
        await apply(session)
        await refreshRecent()
        useUi.getState().toast(`Imported “${session.world.name}”.`, 'success')
        return true
      } catch (err) {
        toast(err)
        return false
      }
    },

    closeWorld: async () => {
      await leaveCurrent()
      await window.api.world.close()
      await apply(null)
      await refreshRecent()
    },

    updateWorld: async (patch) => {
      const session = get().session
      if (!session) return
      if (patch.calendar) set({ session: withWorldCalendar(session, patch.calendar) })
      try {
        const world = await window.api.world.update(patch)
        const latest = get().session ?? session
        set({ session: patch.calendar ? withWorldCalendar({ ...latest, world }, world.calendar) : { ...latest, world } })
        setTitle(get().session)
      } catch (err) {
        toast(err)
      }
    },

    enterWorld: async (page = 'wiki') => {
      const session = get().session
      if (!session || session.activeCampaignId) return
      useUi.getState().closeDrawer()
      resetCodex()
      useMaps.getState().reset()
      useMapState.getState().reset()
      useBattle.getState().reset()
      useLore.getState().reset()
      useUi.getState().setRulesEdition(rulesEdition(session.world.rules))
      useUi.getState().setPage(page)
      set({ worldOnly: true })
      await Promise.all([useMaps.getState().load(), loadCodex(false), useLore.getState().load()])
    },

    exitWorld: async () => {
      await leaveCurrent()
      useUi.getState().closeDrawer()
      set({ worldOnly: false })
      useMaps.getState().reset()
      useMapState.getState().reset()
      useBattle.getState().reset()
      useLore.getState().reset()
      resetCodex()
    },

    worldFromCampaign: async () => {
      const page = useUi.getState().page
      await get().leaveCampaign()
      if (!get().session?.activeCampaignId) await get().enterWorld(WORLD_PAGES.includes(page) ? page : 'wiki')
    },

    removeRecent: async (dir) => {
      set({ recent: await window.api.world.removeRecent(dir) })
    },

    createCampaign: async (name, description) => {
      const session = get().session
      if (!session) return null
      try {
        const campaign = await window.api.campaign.create({ name, description })
        set({ session: { ...session, campaigns: [...session.campaigns, campaign] } })
        return campaign
      } catch (err) {
        toast(err)
        return null
      }
    },

    openCampaign: async (id) => {
      try {
        await leaveCurrent()
        await apply(await window.api.campaign.open(id))
        await refreshRecent()
      } catch (err) {
        toast(err)
      }
    },

    leaveCampaign: async () => {
      try {
        await leaveCurrent()
        await apply(await window.api.campaign.leave())
      } catch (err) {
        toast(err)
      }
    },

    updateCampaign: async (id, patch) => {
      const session = get().session
      if (!session) return
      try {
        const updated = await window.api.campaign.update(id, patch)
        // Calendar changes may have changed the world calendar (and every campaign on it).
        const fresh = patch.calendar !== undefined || patch.ownCalendar !== undefined ? await window.api.world.session() : null
        const latest = get().session ?? session
        const next = fresh ? { ...latest, world: fresh.world, campaigns: fresh.campaigns } : latest
        set({ session: { ...next, campaigns: next.campaigns.map((c) => (c.id === id ? updated : c)) } })
        setTitle(get().session)
      } catch (err) {
        toast(err)
      }
    },

    patchCampaign: (id, patch) => {
      const session = get().session
      if (!session) return
      // The clock and the stash belong to the timeline; they can't change while viewing the past.
      if (('gameTime' in patch || 'stashCoins' in patch) && blockedInPast()) return
      const campaign = session.campaigns.find((c) => c.id === id)
      // A campaign on the world calendar edits the world's: every campaign on it changes too.
      const base = patch.calendar && campaign && !campaign.ownCalendar ? withWorldCalendar(session, patch.calendar) : session
      set({ session: { ...base, campaigns: base.campaigns.map((c) => (c.id === id ? { ...c, ...patch } : c)) } })
      campaignSaver.schedule(id, patch)
    },

    flushCampaign: () => campaignSaver.flush(),

    applyCampaign: (id, patch) => {
      const session = get().session
      if (!session) return
      set({ session: { ...session, campaigns: session.campaigns.map((c) => (c.id === id ? { ...c, ...patch } : c)) } })
    },

    applySession: async (session) => {
      await apply(session === undefined ? await window.api.world.session() : session)
      await refreshRecent()
    },

    deleteCampaign: async (id) => {
      campaignSaver.cancel(id)
      try {
        await apply(await window.api.campaign.delete(id))
        await refreshRecent()
      } catch (err) {
        toast(err)
      }
    }
  }
})

/** Pages of the World group: they work with or without a campaign open. */
export const WORLD_PAGES: PageId[] = ['maps', 'wiki', 'npcs', 'history', 'homebrew', 'species', 'rules', 'tables', 'compendium', 'settings']

/** Game rules in force: the open campaign's, else the world's default (World pages without a campaign). */
export function useGameRules(): GameRules {
  return useWorld((s) => s.session?.campaigns.find((c) => c.id === s.session?.activeCampaignId)?.rules ?? s.session?.world.rules ?? '5.5e')
}

export function currentGameRules(): GameRules {
  const session = useWorld.getState().session
  return session?.campaigns.find((c) => c.id === session.activeCampaignId)?.rules ?? session?.world.rules ?? '5.5e'
}

/** True while working on the world with no campaign open. */
export function useWorldOnly(): boolean {
  return useWorld((s) => s.worldOnly && !!s.session && !s.session.activeCampaignId)
}

/** The campaign currently being played, if any. */
export function useActiveCampaign(): CampaignInfo | null {
  return useWorld((s) => s.session?.campaigns.find((c) => c.id === s.session?.activeCampaignId) ?? null)
}
