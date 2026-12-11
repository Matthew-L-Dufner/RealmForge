import { formatSpan, harptos, minutesToDate, normalizeCalendar, type CalendarConfig, type CalendarDate } from '@shared/calendar'
import { logToLiveSession } from './sessionLogStore'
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

/** Moves the in-game clock forward (or back) and notes it in the live session's log. */
export function advanceTime(minutes: number, reason?: string): void {
  const a = active()
  if (!a || !Number.isFinite(minutes) || minutes === 0) return
  const next = Math.max(0, Math.round(a.minutes + minutes))
  useWorld.getState().patchCampaign(a.campaign.id, { gameTime: next })
  const span = formatSpan(next - a.minutes)
  logToLiveSession('time', `${next >= a.minutes ? '+' : '−'}${span}${reason ? ` (${reason})` : ''}`)
  void runTrackerTick(a.minutes, next)
}

/** Sets the in-game clock to an exact time. */
export function setGameTime(minutes: number): void {
  const a = active()
  if (!a) return
  const next = Math.max(0, Math.round(minutes))
  useWorld.getState().patchCampaign(a.campaign.id, { gameTime: next })
  void runTrackerTick(a.minutes, next)
}

export function setCalendar(calendar: CalendarConfig): void {
  const a = active()
  if (!a) return
  useWorld.getState().patchCampaign(a.campaign.id, { calendar })
}
