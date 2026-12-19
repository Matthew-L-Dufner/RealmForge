import { create } from 'zustand'
import { formatDate, harptos, minutesToDate, normalizeCalendar } from '@shared/calendar'
import { errorMessage } from '../lib/utils'
import { flushCodex, useOperations, useParty, useTrackers } from './codexStores'
import { useMaps } from './mapStore'
import { useMapState } from './mapStateStore'
import { logToLiveSession } from './sessionLogStore'
import { useUi } from './uiStore'
import { useActiveCampaign, useWorld } from './worldStore'

/** Live tracker state that isn't saved: which tokens are running away right now. */
export const useTrackerRuntime = create<{ fleeing: string[] }>(() => ({ fleeing: [] }))

let queue: Promise<void> = Promise.resolve()

/**
 * The in-game clock moved forward from `from` to `to`: Main records the campaign's state at
 * `from` (a timeline checkpoint), moves every tracker along its routine, fires operation
 * deadlines and runs the party's species adjustment clocks. Ticks run one after another so overlapping advances stay in order.
 */
export function runTrackerTick(from: number, to: number): Promise<void> {
  queue = queue.then(() => tick(from, to)).catch(() => undefined)
  return queue
}

/** Resolves once every queued clock tick has finished. */
export function clockIdle(): Promise<void> {
  return queue
}

/** Writes every pending campaign edit, so Main reads (and checkpoints) the latest state. */
export async function flushCampaignData(): Promise<void> {
  await Promise.all([
    flushCodex(),
    useMapState.getState().flushAll(),
    useMaps.getState().flushAll(),
    useWorld.getState().flushCampaign()
  ])
}

async function tick(from: number, to: number) {
  if (!(to > from)) return
  try {
    // Main reads positions, routines, the party token and combat HP from the database.
    await flushCampaignData()
    const res = await window.api.timeline.advance(from, to)
    for (const t of res.trackers) useTrackers.getState().upsert(t)
    for (const o of res.operations) useOperations.getState().upsert(o)
    useTrackerRuntime.setState({ fleeing: res.fleeing })
    for (const t of useTrackers.getState().items.filter((x) => res.fleeing.includes(x.id))) {
      useUi.getState().toast(`${t.name} is Bloodied and runs from the party`, 'info')
    }
    for (const f of res.fired) {
      const text = `Operation “${f.operationName}”: ${f.stepTitle || 'a step'} is due (${dateLabel(f.dueAt)})`
      useUi.getState().toast(text, 'info')
      logToLiveSession('note', text)
    }
    // Species adjustment clocks moved on: only the overlay changes (other edits made meanwhile stay).
    if (res.characters?.length) {
      const byId = new Map(res.characters.map((c) => [c.id, c.overlay]))
      useParty.setState((s) => ({ items: s.items.map((c) => (byId.has(c.id) ? { ...c, overlay: byId.get(c.id) ?? null } : c)) }))
    }
    for (const e of res.overlayEvents ?? []) {
      useUi.getState().toast(e.text, e.serious ? 'error' : 'info')
      logToLiveSession('note', e.text)
    }
  } catch (err) {
    useUi.getState().toast(`Tracker: ${errorMessage(err)}`, 'error')
  }
}

function dateLabel(minutes: number): string {
  const session = useWorld.getState().session
  const campaign = session?.campaigns.find((c) => c.id === session.activeCampaignId)
  const cal = normalizeCalendar(campaign?.calendar ?? harptos())
  return formatDate(cal, minutesToDate(cal, minutes))
}

/** In-game "now" of the active campaign (the calendar's start when the clock was never set). */
export function useNow(): number | null {
  const campaign = useActiveCampaign()
  if (!campaign) return null
  return campaign.gameTime ?? normalizeCalendar(campaign.calendar ?? harptos()).start
}
