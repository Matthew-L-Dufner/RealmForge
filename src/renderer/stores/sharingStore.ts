import { create } from 'zustand'
import type { ShopStateRecord } from '@shared/domain'
import type { SharedKind, SharedView } from '@shared/gameProtocol'
import { buildSharedViews, sharedShopIds } from '../lib/sharedViews'
import { errorMessage } from '../lib/utils'
import { useHandouts, useWiki } from './codexStores'
import { useHosting } from './gameStore'
import { useMaps } from './mapStore'
import { useUi } from './uiStore'

/**
 * Sharing with players (Phase 22b): the shares themselves live in Main (with the pairings, in
 * userData); this keeps the campaign state of shared shops, so their views show the party's
 * prices and what is left.
 */
interface SharingState {
  shopStates: Record<string, ShopStateRecord>
  setShopState(state: ShopStateRecord): void
  reset(): void
}

export const useSharing = create<SharingState>((set) => ({
  shopStates: {},
  setShopState: (state) => set((s) => ({ shopStates: { ...s.shopStates, [state.shopId]: state } })),
  reset: () => set({ shopStates: {} })
}))

/** Loads (again) the campaign state of every shared shop. */
export async function refreshSharedShops(): Promise<void> {
  const ids = sharedShopIds(useHosting.getState().status?.shared ?? [])
  const states = await Promise.all(ids.map((id) => window.api.shops.state(id).catch(() => null)))
  const shopStates: Record<string, ShopStateRecord> = {}
  for (const s of states) if (s) shopStates[s.shopId] = s
  useSharing.setState({ shopStates })
}

/** Every shared item as players see it (Main sends each player only theirs). */
export function currentSharedViews(): SharedView[] {
  return buildSharedViews({
    refs: useHosting.getState().status?.shared ?? [],
    wiki: useWiki.getState().items,
    shopStates: useSharing.getState().shopStates,
    handouts: useHandouts.getState().items,
    maps: useMaps.getState().maps
  })
}

const SHARED_WORD: Record<SharedKind, string> = { shop: 'vendor', handout: 'handout', map: 'map' }

export async function shareWithPlayers(kind: SharedKind, refId: string, characterId: string | null, who: string): Promise<void> {
  try {
    useHosting.getState().setStatus(await window.api.host.share({ kind, refId, characterId }))
    if (kind === 'shop') await refreshSharedShops()
    useUi.getState().toast(`Shared the ${SHARED_WORD[kind]} with ${who}`, 'success')
  } catch (err) {
    useUi.getState().toast(errorMessage(err), 'error')
  }
}

export async function stopSharing(id: string): Promise<void> {
  try {
    useHosting.getState().setStatus(await window.api.host.unshare(id))
  } catch (err) {
    useUi.getState().toast(errorMessage(err), 'error')
  }
}
