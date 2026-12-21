import type { HandoutRecord, HandoutSourceKind, KnowledgeKind, KnowledgeRecord } from '@shared/domain'
import { errorMessage } from '../lib/utils'
import { useHandouts, useKnowledge } from './codexStores'
import { blockedInPast } from './pastLock'
import { usePlayerView } from './playerViewStore'
import { useUi } from './uiStore'
import { useWorld } from './worldStore'

/**
 * What the party knows, and pushing a wiki page or NPC to the Player View as a handout.
 * Knowledge entries live in Main (`party_knowledge`, campaign content); the quest board shows
 * them with the DM's note for the players.
 */

export interface KnowledgeTarget {
  kind: KnowledgeKind
  id: string
}

/** Something a handout can be made from: a wiki page, an NPC or a World History entry. */
export interface HandoutTarget {
  kind: HandoutSourceKind
  id: string
}

export const isKnowledgeKind = (kind: string): kind is KnowledgeKind => kind === 'wiki' || kind === 'creature'

export function findKnowledge(items: KnowledgeRecord[], target: HandoutTarget): KnowledgeRecord | undefined {
  return items.find((k) => k.entityKind === target.kind && k.entityId === target.id)
}

/** The party's knowledge entry for a wiki page or NPC (undefined when they don't know it). */
export function useKnowledgeOf(target: KnowledgeTarget): KnowledgeRecord | undefined {
  return useKnowledge((s) => findKnowledge(s.items, target))
}

const activeCampaignId = () => useWorld.getState().session?.activeCampaignId ?? null

/** Marks an entry as known (or forgets it). */
export async function setKnown(target: KnowledgeTarget, known: boolean): Promise<void> {
  if (!activeCampaignId()) return
  const store = useKnowledge.getState()
  const prev = findKnowledge(store.items, target)
  if (known && !prev) await store.create({ entityKind: target.kind, entityId: target.id })
  else if (!known && prev) await store.remove(prev.id)
}

/** Shows a handout on the Player View, opening the window if it is closed. */
export async function presentHandout(id: string): Promise<void> {
  usePlayerView.getState().showHandout(id)
  try {
    if (!usePlayerView.getState().open) await window.api.playerView.open()
    useUi.getState().toast('Showing on the Player View', 'success')
  } catch (err) {
    useUi.getState().toast(errorMessage(err), 'error')
  }
}

export interface HandoutDraft {
  title: string
  /** Text for the players (the caption when there is an image). */
  text: string
  /** `portrait` copies the NPC's portrait; `file` asks for an image. */
  image: 'none' | 'portrait' | 'file'
}

/**
 * Makes a handout from a wiki page or NPC (linked back to it, so it is listed on the entry)
 * and shows it to the players. Returns the handout, or null when nothing was shown.
 */
export async function showEntityToPlayers(target: HandoutTarget, draft: HandoutDraft): Promise<HandoutRecord | null> {
  if (blockedInPast()) return null
  const handouts = useHandouts.getState()
  const text = draft.text.trim()
  const created = await handouts.create({
    title: draft.title.trim() || 'Handout',
    kind: 'text',
    text,
    campaignId: activeCampaignId(),
    entityKind: target.kind,
    entityId: target.id
  })
  if (!created) return null
  let handout = created
  try {
    if (draft.image === 'portrait' && target.kind === 'creature') {
      handout = await window.api.handouts.usePortrait(created.id, 'creature', target.id)
    } else if (draft.image === 'file') {
      handout = (await window.api.handouts.chooseImage(created.id)) ?? created
    }
  } catch (err) {
    useUi.getState().toast(errorMessage(err), 'error')
  }
  if (handout.kind === 'text' && !text) {
    // No image was picked and there is nothing to read: don't leave an empty handout behind.
    await handouts.remove(created.id)
    return null
  }
  handouts.upsert(handout)
  await presentHandout(handout.id)
  return handout
}
