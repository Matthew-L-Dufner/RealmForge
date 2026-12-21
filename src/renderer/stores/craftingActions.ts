import type { CraftingProjectRecord, CraftResult, CraftSalvageInput, CraftStartInput } from '@shared/domain'
import type { CraftPatch } from '@preload/types'
import { errorMessage } from '../lib/utils'
import { useLoot, useParty } from './codexStores'
import { useCrafting } from './craftingStore'
import { advanceTime } from './gameClock'
import { blockedInPast } from './pastLock'
import { logToLiveSession } from './sessionLogStore'
import { clockIdle } from './trackerStore'
import { useUi } from './uiStore'
import { useWorld } from './worldStore'

const toast = (m: string, tone: 'info' | 'success' | 'error' = 'success') => useUi.getState().toast(m, tone)

/** Pending edits to sheets, loot and the clock must reach Main before it changes them. */
async function flushForCraft() {
  await Promise.all([useParty.getState().flush(), useLoot.getState().flush(), useWorld.getState().flushCampaign()])
}

/** Puts what Main wrote into the stores (no save: it is already written). */
function applyResult(res: CraftResult) {
  for (const c of res.characters) useParty.getState().upsert(c)
  for (const l of res.loot.upserted) useLoot.getState().upsert(l)
  for (const id of res.loot.removed) useLoot.getState().drop(id)
  for (const p of res.projects) useCrafting.getState().put(p)
  for (const id of res.removed) useCrafting.getState().drop(id)
}

const crafterName = (p: Pick<CraftingProjectRecord, 'characterId'>) => useParty.getState().items.find((c) => c.id === p.characterId)?.name ?? 'The party'

/** The session log line for a project that just ended. */
export function finishLine(p: CraftingProjectRecord): string {
  const who = crafterName(p)
  if (p.status === 'success') return `${who} finished ${p.name}: ${p.resultQty > 1 ? `${p.resultQty} ` : ''}${p.resultName || p.name}`
  const back = p.outputs.map((o) => `${o.qty} ${o.name}`).join(', ')
  return `${who}’s ${p.name} failed${p.check?.ruined ? ', the materials are ruined' : back ? ` (${back} back)` : ''}`
}

function reportFinished(res: CraftResult) {
  for (const p of res.projects.filter((x) => x.status !== 'active')) {
    logToLiveSession('loot', finishLine(p))
    toast(finishLine(p), p.status === 'success' ? 'success' : 'info')
  }
}

/** Starts a project: materials out of loot, the check kept. The clock doesn't move until work is done. */
export async function startProject(input: CraftStartInput): Promise<CraftingProjectRecord | null> {
  if (blockedInPast()) return null
  try {
    await flushForCraft()
    const res = await window.api.crafting.start(input)
    applyResult(res)
    const p = res.projects[0]!
    logToLiveSession('loot', `${crafterName(p)} started ${p.name} (${p.blocksTotal} block${p.blocksTotal === 1 ? '' : 's'}, DC ${p.dc})`)
    toast(`Started ${p.name}`)
    return p
  } catch (err) {
    toast(errorMessage(err), 'error')
    return null
  }
}

/**
 * Works on projects: the clock moves first by `minutes` (the work is done when the time is over,
 * so a revert to the start takes it back), then each project gets its blocks; finished ones end.
 */
export async function workProjects(work: { id: string; blocks: number }[], minutes: number): Promise<boolean> {
  if (blockedInPast() || !work.length) return false
  try {
    await flushForCraft()
    if (minutes > 0) {
      advanceTime(minutes, 'crafting')
      await clockIdle()
      await useWorld.getState().flushCampaign()
    }
    const res = await window.api.crafting.work(work)
    applyResult(res)
    reportFinished(res)
    return true
  } catch (err) {
    toast(errorMessage(err), 'error')
    return false
  }
}

/** Ends a project now, by its check or the outcome the DM picks. */
export async function finishProject(id: string, success: boolean | null): Promise<void> {
  if (blockedInPast()) return
  try {
    await flushForCraft()
    const res = await window.api.crafting.finish(id, success)
    applyResult(res)
    reportFinished(res)
  } catch (err) {
    toast(errorMessage(err), 'error')
  }
}

export async function updateProject(id: string, patch: CraftPatch): Promise<void> {
  if (blockedInPast()) return
  try {
    useCrafting.getState().put(await window.api.crafting.update(id, patch))
  } catch (err) {
    toast(errorMessage(err), 'error')
  }
}

/** Takes a project back (or cancels an active one): its loot, XP and materials as they were. The clock stays. */
export async function undoProject(id: string): Promise<void> {
  if (blockedInPast()) return
  const p = useCrafting.getState().items.find((x) => x.id === id)
  try {
    await flushForCraft()
    applyResult(await window.api.crafting.undo(id))
    if (p) logToLiveSession('loot', `${p.status === 'active' ? 'Cancelled' : 'Undid'} ${p.kind === 'salvage' ? `salvaging ${p.name}` : p.name}`)
    toast(p?.status === 'active' ? 'Project cancelled, materials back' : 'Undone', 'info')
  } catch (err) {
    toast(errorMessage(err), 'error')
  }
}

/** Takes an item apart: the clock moves by the salvage time first. */
export async function salvageItem(input: CraftSalvageInput, minutes: number): Promise<boolean> {
  if (blockedInPast()) return false
  try {
    await flushForCraft()
    if (minutes > 0) {
      advanceTime(minutes, 'salvage')
      await clockIdle()
      await useWorld.getState().flushCampaign()
    }
    const res = await window.api.crafting.salvage(input)
    applyResult(res)
    const p = res.projects[0]!
    const back = p.outputs.map((o) => `${o.qty} ${o.name}`).join(', ') || 'nothing usable'
    logToLiveSession('loot', `${crafterName(p)} took apart ${p.name}: ${back}`)
    toast(`Salvaged ${p.name}: ${back}`)
    return true
  } catch (err) {
    toast(errorMessage(err), 'error')
    return false
  }
}
