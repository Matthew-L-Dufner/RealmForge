import { create } from 'zustand'
import type { LogKind, SessionLogRecord } from '@shared/domain'
import { errorMessage } from '../lib/utils'
import { useSessions } from './codexStores'
import { useUi } from './uiStore'
import { useWorld } from './worldStore'

/** Log entries of the session open on the Sessions page, plus the automatic live-session logger. */
interface SessionLogState {
  sessionId: string | null
  entries: SessionLogRecord[]
  load(sessionId: string | null): Promise<void>
  add(sessionId: string, kind: LogKind, text: string): Promise<void>
  edit(id: string, text: string): Promise<void>
  remove(id: string): Promise<void>
  reset(): void
}

const toast = (err: unknown) => useUi.getState().toast(errorMessage(err), 'error')

/** Current in-game time of the active campaign, or null when it has none yet. */
export function currentGameTime(): number | null {
  const session = useWorld.getState().session
  return session?.campaigns.find((c) => c.id === session.activeCampaignId)?.gameTime ?? null
}

export const useSessionLog = create<SessionLogState>((set, get) => ({
  sessionId: null,
  entries: [],
  load: async (sessionId) => {
    set({ sessionId, entries: [] })
    if (!sessionId) return
    try {
      const entries = await window.api.sessionLog.list(sessionId)
      if (get().sessionId === sessionId) set({ entries })
    } catch (err) {
      toast(err)
    }
  },
  add: async (sessionId, kind, text) => {
    try {
      const entry = await window.api.sessionLog.add({ sessionId, kind, text, gameTime: currentGameTime() })
      if (get().sessionId === sessionId) set({ entries: [...get().entries, entry] })
    } catch (err) {
      toast(err)
    }
  },
  edit: async (id, text) => {
    try {
      const entry = await window.api.sessionLog.update(id, { text })
      set({ entries: get().entries.map((e) => (e.id === id ? entry : e)) })
    } catch (err) {
      toast(err)
    }
  },
  remove: async (id) => {
    try {
      await window.api.sessionLog.delete(id)
      set({ entries: get().entries.filter((e) => e.id !== id) })
    } catch (err) {
      toast(err)
    }
  },
  reset: () => set({ sessionId: null, entries: [] })
}))

/** The session currently being played, if one is live. */
export function liveSessionId(): string | null {
  return useSessions.getState().items.find((s) => s.status === 'live')?.id ?? null
}

/** Adds an automatic entry to the live session's log (combat, XP, quests, time). No-op without a live session. */
export function logToLiveSession(kind: LogKind, text: string): void {
  const id = liveSessionId()
  if (id) void useSessionLog.getState().add(id, kind, text)
}
