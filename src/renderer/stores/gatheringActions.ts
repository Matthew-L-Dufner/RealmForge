import type { GatherInput, GatherResult, ProfessionGain } from '@shared/domain'
import { errorMessage } from '../lib/utils'
import { useLoot, useParty } from './codexStores'
import { useFinds } from './findsStore'
import { advanceTime } from './gameClock'
import { blockedInPast } from './pastLock'
import { logToLiveSession } from './sessionLogStore'
import { clockIdle } from './trackerStore'
import { useUi } from './uiStore'
import { useWorld } from './worldStore'

const toast = (m: string, tone: 'info' | 'success' | 'error' = 'success') => useUi.getState().toast(m, tone)

/** Pending edits to sheets, loot and the clock must reach Main before it changes them. */
async function flushForGather() {
  await Promise.all([useParty.getState().flush(), useLoot.getState().flush(), useWorld.getState().flushCampaign()])
}

/** Puts what Main wrote into the stores (no save: it is already written). */
function applyResult(res: Pick<GatherResult, 'characters' | 'loot'>) {
  for (const c of res.characters) useParty.getState().upsert(c)
  for (const l of res.loot.upserted) useLoot.getState().upsert(l)
  for (const id of res.loot.removed) useLoot.getState().drop(id)
}

export interface GatherRound {
  /** Successful searches with their gather results. */
  finds: GatherInput[]
  /** Field time (and mentor XP) for gatherers who found nothing. */
  others: ProfessionGain[]
  /** Time the round takes on the clock (0 while travelling with nothing gathered). */
  minutes: number
  /** Session log lines. */
  log: string[]
}

/**
 * Ends a round of gathering: the clock moves first (finds are made when the round is over, so a
 * revert to the start of the round takes them back), then each find goes to Main.
 */
export async function recordRound(round: GatherRound): Promise<boolean> {
  if (blockedInPast()) return false
  try {
    await flushForGather()
    if (round.minutes > 0) {
      advanceTime(round.minutes, 'gathering')
      await clockIdle()
      await useWorld.getState().flushCampaign()
    }
    for (const input of round.finds) {
      const res = await window.api.gathering.record(input)
      applyResult(res)
      useFinds.getState().put(res.find)
    }
    if (round.others.length) {
      for (const c of await window.api.gathering.gain(round.others)) useParty.getState().upsert(c)
    }
    for (const line of round.log) logToLiveSession('loot', line)
    const units = round.finds.reduce((s, f) => s + f.units, 0)
    toast(round.finds.length ? `${units} unit${units === 1 ? '' : 's'} gathered` : 'Nothing found this time', round.finds.length ? 'success' : 'info')
    return true
  } catch (err) {
    toast(errorMessage(err), 'error')
    return false
  }
}

/** Takes a find back (its units, XP and field time); the clock stays where it is. */
export async function undoFind(id: string): Promise<void> {
  if (blockedInPast()) return
  try {
    await flushForGather()
    const res = await window.api.gathering.undo(id)
    applyResult(res)
    useFinds.getState().drop(id)
    logToLiveSession('loot', `Undid a find: ${res.find.units} ${res.find.resource}`)
    toast('Find undone', 'info')
  } catch (err) {
    toast(errorMessage(err), 'error')
  }
}

/** A study session: profession XP, and the session's hours on the clock when asked. */
export async function study(input: { characterId: string; profession: string; xp: number; minutes: number; source: string }): Promise<boolean> {
  if (blockedInPast()) return false
  try {
    await flushForGather()
    if (input.minutes > 0) {
      advanceTime(input.minutes, 'study')
      await clockIdle()
    }
    const chars = input.xp > 0 ? await window.api.gathering.gain([{ characterId: input.characterId, profession: input.profession, xp: input.xp, fieldMinutes: 0 }]) : []
    for (const c of chars) useParty.getState().upsert(c)
    const name = useParty.getState().items.find((p) => p.id === input.characterId)?.name ?? 'Someone'
    logToLiveSession('xp', `${name} studied ${input.source}: +${input.xp} ${input.profession} XP`)
    toast(input.xp > 0 ? `+${input.xp} ${input.profession} XP` : 'No XP: this source is below their rank', input.xp > 0 ? 'success' : 'info')
    return true
  } catch (err) {
    toast(errorMessage(err), 'error')
    return false
  }
}
