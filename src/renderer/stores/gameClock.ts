import { formatSpan, harptos, minutesToDate, normalizeCalendar, type CalendarConfig, type CalendarDate } from '@shared/calendar'
import { usePastLock } from './pastLock'
import { logToLiveSession } from './sessionLogStore'
import { useTimeTravel } from './timeTravel'
import { runTrackerTick } from './trackerStore'
import { useActiveCampaign, useWorld } from './worldStore'

export interface GameClock {
  campaignId: string
  calendar: CalendarConfig
  minutes: number
  date: CalendarDate
}

/** The active campaign's calendar and in-game time (null outside a campaign). */
export function useGameClock(): GameClock | null {
  const campaign = useActiveCampaign()
  if (!campaign) return null
  const calendar = normalizeCalendar(campaign.calendar ?? harptos())
  const minutes = campaign.gameTime ?? calendar.start
  return { campaignId: campaign.id, calendar, minutes, date: minutesToDate(calendar, minutes) }
}

function active() {
  const session = useWorld.getState().session
  const campaign = session?.campaigns.find((c) => c.id === session.activeCampaignId)
  if (!campaign) return null
  const calendar = normalizeCalendar(campaign.calendar ?? harptos())
  return { campaign, calendar, minutes: campaign.gameTime ?? calendar.start }
}

/**
 * Moves the in-game clock forward and notes it in the live session's log. Moving it back
 * doesn't change the campaign: it shows the campaign as it was then (read-only), and moving
 * forward again from there returns to the present (`timeTravel.ts`).
 */
export function advanceTime(minutes: number, reason?: string): void {
  const a = active()
  if (!a || !Number.isFinite(minutes) || minutes === 0) return
  if (usePastLock.getState().view || minutes < 0) {
    void useTimeTravel.getState().viewAt(a.minutes + minutes)
    return
  }
  const next = Math.max(0, Math.round(a.minutes + minutes))
  useWorld.getState().patchCampaign(a.campaign.id, { gameTime: next })
  const span = formatSpan(next - a.minutes)
  logToLiveSession('time', `${next >= a.minutes ? '+' : '−'}${span}${reason ? ` (${reason})` : ''}`)
  void runTrackerTick(a.minutes, next)
}

/** Sets the in-game clock to an exact time (an earlier time opens the past view, see `advanceTime`). */
export function setGameTime(minutes: number): void {
  const a = active()
  if (!a || !Number.isFinite(minutes)) return
  const next = Math.max(0, Math.round(minutes))
  if (usePastLock.getState().view || next < a.minutes) {
    void useTimeTravel.getState().viewAt(next)
    return
  }
  if (next === a.minutes) return
  useWorld.getState().patchCampaign(a.campaign.id, { gameTime: next })
  void runTrackerTick(a.minutes, next)
}

export function setCalendar(calendar: CalendarConfig): void {
  const a = active()
  if (!a) return
  useWorld.getState().patchCampaign(a.campaign.id, { calendar })
}
