import { useEffect, useMemo } from 'react'
import { pxPerFoot } from '@shared/tracker'
import { MEET_RADIUS_FT, nearbySources, shopSources, type LoreSourceRef } from '../../lib/lore'
import { useCreatures, useEncounters, useReactions, useTrackers, useWiki } from '../../stores/codexStores'
import { lorePresence, useLore } from '../../stores/loreStore'
import { useMapState } from '../../stores/mapStateStore'
import { useMaps } from '../../stores/mapStore'
import { useUi } from '../../stores/uiStore'

/**
 * Notices when the party meets a world entry, so its lore reactions come up: a combat with it
 * runs, the party token comes within 60 ft of its pin or tracker token, or its shop counter opens.
 * (Opening an entry's page only shows which of its reactions match the party now: the DM is
 * already looking at them, and an alert there would use up the one for the real meeting.)
 * Renders nothing.
 */
export function LoreWatcher() {
  // Waits until the campaign has loaded, so alerts dedupe against the history (no repeats on reopen).
  const ready = useLore((s) => s.ready)
  const hasReactions = useReactions((s) => s.items.some((r) => !r.muted)) && ready

  // Combat: the creatures of running encounters meet the PCs in them (everyone when none are listed).
  const encounters = useEncounters((s) => s.items)
  const combat = useMemo(() => {
    const running = encounters.filter((e) => e.status === 'running')
    const sources: LoreSourceRef[] = running.flatMap((e) => e.combatants.filter((c) => c.kind === 'creature' && c.refId).map((c) => ({ kind: 'creature' as const, id: c.refId! })))
    const pcs = running.flatMap((e) => e.combatants.filter((c) => c.kind === 'pc' && c.refId).map((c) => c.refId!))
    return { key: `${sources.map((s) => s.id).join(',')}|${pcs.join(',')}`, sources, pcs }
  }, [encounters])
  useEffect(() => {
    if (!hasReactions) return
    lorePresence('combat', combat.sources, combat.pcs.length ? combat.pcs : undefined)
  }, [combat.key, hasReactions])

  // Map: pins and tracker tokens near the party token on the open map.
  const mapId = useMaps((s) => s.activeMapId)
  const map = useMaps((s) => s.maps.find((m) => m.id === s.activeMapId))
  const pins = useMaps((s) => s.pins)
  const trackers = useTrackers((s) => s.items)
  const state = useMapState((s) => (mapId ? s.states[mapId] : undefined))
  const near = useMemo(() => {
    if (!map || state?.partyX == null || state.partyY == null) return []
    return nearbySources({ mapId: map.id, x: state.partyX, y: state.partyY }, pins, trackers, MEET_RADIUS_FT * pxPerFoot(map))
  }, [map, state?.partyX, state?.partyY, pins, trackers])
  const nearKey = near.map((s) => `${s.kind}:${s.id}`).join(',')
  useEffect(() => {
    if (hasReactions) lorePresence('map', near)
  }, [nearKey, hasReactions])

  // Shop counter: the shop page and its shopkeeper.
  const drawer = useUi((s) => s.drawer)
  const shopId = drawer?.kind === 'shop' ? drawer.shopId : null
  useEffect(() => {
    if (!hasReactions) return
    const shop = shopId ? useWiki.getState().items.find((p) => p.id === shopId) : undefined
    lorePresence('shop', shop ? shopSources(shop, useCreatures.getState().items) : [])
  }, [shopId, hasReactions])

  return null
}
