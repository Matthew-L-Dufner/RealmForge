import { create } from 'zustand'
import { harptos, minutesToDate, normalizeCalendar, type CalendarConfig } from '@shared/calendar'
import { normalizeMarkerDate, pointOf, type MarkerDate, type MarkerPoint } from '@shared/markerVersions'
import { usePastLock } from './pastLock'
import type { WorldSession } from '@shared/domain'
import { useWorld } from './worldStore'

/**
 * The day map markers are shown for (Phase 23): the open campaign's clock (the past view's time while it is open),
 * else the date the World pages chose in *Map over time* (null = the first version of everything).
 */
interface MarkerDates {
  /** World pages with no campaign open: the date chosen, kept per world. */
  worldDate: MarkerDate | null
  worldId: string | null
  setWorldDate(date: MarkerDate | null): void
  /** Reads the chosen date of a world when it opens. */
  loadWorld(worldId: string | null): void
}

const storageKey = (worldId: string) => `rf.worldDate.${worldId}`

export const useMarkerDates = create<MarkerDates>((set, get) => ({
  worldDate: null,
  worldId: null,
  setWorldDate: (date) => {
    const worldDate = normalizeMarkerDate(date)
    const id = get().worldId
    try {
      if (id) {
        if (worldDate) localStorage.setItem(storageKey(id), JSON.stringify(worldDate))
        else localStorage.removeItem(storageKey(id))
      }
    } catch {
      // Storage unavailable: the date lasts for this session only.
    }
    set({ worldDate })
  },
  loadWorld: (worldId) => {
    if (worldId === get().worldId) return
    let worldDate: MarkerDate | null = null
    try {
      const raw = worldId ? localStorage.getItem(storageKey(worldId)) : null
      worldDate = raw ? normalizeMarkerDate(JSON.parse(raw)) : null
    } catch {
      worldDate = null
    }
    set({ worldId, worldDate })
  }
}))

type Session = WorldSession

/** The calendar dates are written in: the open campaign's (its own or the world's), else the world's. */
export function markerCalendarOf(session: Session | null): CalendarConfig {
  const campaign = session?.campaigns.find((c) => c.id === session.activeCampaignId)
  return normalizeCalendar(campaign?.calendar ?? session?.world.calendar ?? harptos())
}

function dayOf(session: Session | null, pastTime: number | null, worldDate: MarkerDate | null): MarkerPoint | null {
  const campaign = session?.campaigns.find((c) => c.id === session.activeCampaignId)
  if (!campaign) return pointOf(worldDate)
  const cal = markerCalendarOf(session)
  const d = minutesToDate(cal, pastTime ?? campaign.gameTime ?? cal.start)
  return { year: d.year, monthIndex: d.monthIndex, day: d.day }
}

export function currentMarkerDay(): MarkerPoint | null {
  return dayOf(useWorld.getState().session, usePastLock.getState().view?.time ?? null, useMarkerDates.getState().worldDate)
}

export function useMarkerDay(): MarkerPoint | null {
  const session = useWorld((s) => s.session)
  const pastTime = usePastLock((s) => s.view?.time ?? null)
  const worldDate = useMarkerDates((s) => s.worldDate)
  return dayOf(session, pastTime, worldDate)
}

export function useMarkerCalendar(): CalendarConfig {
  return markerCalendarOf(useWorld((s) => s.session))
}

/** What Main reads markers for when no campaign is open (Main uses the campaign's clock otherwise). */
export const markerAt = (): MarkerDate | null => useMarkerDates.getState().worldDate
