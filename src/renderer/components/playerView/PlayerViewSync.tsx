import { useEffect } from 'react'
import { runningEncounter } from '../../lib/battleMap'
import type { PinRecord } from '@shared/domain'
import { buildPlayerFrame, playerMapId, type FrameInputs } from '../../lib/playerFrame'
import { markerAt } from '../../stores/markerTime'
import { buildPlayerSheet } from '../../lib/playerSheet'
import { xpModeFor } from '../../lib/variantRules'
import { useCreatures, useEncounters, useHandouts, useHouseRules, useKnowledge, useLoot, useParty, useQuests, useTrackers, useWiki } from '../../stores/codexStores'
import { connectedCharacterIds, useHosting } from '../../stores/gameStore'
import { useBattle } from '../../stores/battleStore'
import { useMapState } from '../../stores/mapStateStore'
import { currentRules } from '../../stores/houseRulesStore'
import { useMaps } from '../../stores/mapStore'
import { usePastLock } from '../../stores/pastLock'
import { usePlayerView } from '../../stores/playerViewStore'
import { usePlayerActions } from '../../stores/playerActionsStore'
import { currentSharedViews, refreshSharedShops, useSharing } from '../../stores/sharingStore'
import { useShopCounter } from '../../stores/shopStore'
import { useWorld } from '../../stores/worldStore'
import { useMediaClocks } from '../../stores/mapMediaStore'

const PUBLISH_DELAY_MS = 80

/**
 * Builds a player-safe frame whenever anything it shows changes and sends it to the Player View
 * and, while the campaign is hosted, to players on their own PCs with each one's own sheet
 * (paused while the DM views the past).
 */
export function PlayerViewSync() {
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | null = null
    /**
     * Pins of the map players see when it isn't the one open on the DM's screen (a pinned map, or
     * the party's floor of a building), read once per map and marker day.
     */
    let otherPins: { mapId: string; key: string; pins: PinRecord[] } | null = null
    let loadingPins: string | null = null
    const pinsFor = (mapId: string): PinRecord[] => {
      const key = `${mapId}|${JSON.stringify(markerAt() ?? null)}`
      if (otherPins?.key === key) return otherPins.pins
      if (loadingPins !== key) {
        loadingPins = key
        window.api.pins
          .list(mapId, markerAt())
          .then((pins) => {
            otherPins = { mapId, key, pins }
            schedule()
          })
          .catch(() => undefined)
          .finally(() => {
            if (loadingPins === key) loadingPins = null
          })
      }
      return []
    }

    const publish = () => {
      timer = null
      const tv = usePlayerView.getState().open
      const connected = connectedCharacterIds(useHosting.getState().status)
      if (!tv && connected.length === 0) return
      // Players keep seeing the present while the DM looks at the campaign's past.
      if (usePastLock.getState().view) return
      const pv = usePlayerView.getState()
      const maps = useMaps.getState()
      const session = useWorld.getState().session
      const battle = useBattle.getState()
      const campaign = session?.campaigns.find((c) => c.id === session.activeCampaignId) ?? null
      const rules = currentRules()
      const inputs: FrameInputs = {
        settings: pv.settings,
        activeMapId: maps.activeMapId,
        maps: maps.maps,
        pins: maps.pins,
        mapStates: useMapState.getState().states,
        dmViews: pv.dmViews,
        handouts: useHandouts.getState().items,
        encounters: useEncounters.getState().items,
        selectedEncounterId: useEncounters.getState().selectedId,
        areas: battle.areas,
        measure: battle.measure,
        party: useParty.getState().items,
        trackers: useTrackers.getState().items,
        quests: useQuests.getState().items,
        knowledge: useKnowledge.getState().items,
        wiki: useWiki.getState().items,
        creatures: useCreatures.getState().items,
        hideDeathSaves: rules.deathSaves?.hidden === true,
        rolls: usePlayerActions.getState().rolls,
        mediaClocks: useMediaClocks.getState().clocks,
        campaign
      }
      const shown = pv.settings.mode === 'map' ? playerMapId(inputs) : null
      if (shown && shown !== maps.activeMapId) {
        inputs.pins = pinsFor(shown)
        if (!useMapState.getState().states[shown]) void useMapState.getState().load(shown)
      }
      const frame = buildPlayerFrame(inputs)
      if (tv) void window.api.playerView.publish(frame).catch(() => undefined)
      if (connected.length > 0) {
        const loot = useLoot.getState().items
        const encounters = useEncounters.getState()
        const opts = {
          xpMode: xpModeFor(campaign?.xpMode ?? 'xp', rules),
          deathSaves: rules.deathSaves?.hidden !== true && campaign?.rules !== '3.5e',
          encounter: runningEncounter(encounters.items, encounters.selectedId) ?? null
        }
        const sheets = useParty
          .getState()
          .items.filter((c) => connected.includes(c.id))
          .map((c) => buildPlayerSheet(c, loot, opts))
        void window.api.host.publish(frame, sheets, currentSharedViews()).catch(() => undefined)
      }
    }
    const active = () => usePlayerView.getState().open || connectedCharacterIds(useHosting.getState().status).length > 0
    const schedule = () => {
      if (timer || !active()) return
      timer = setTimeout(publish, PUBLISH_DELAY_MS)
    }

    const unsubs = [
      usePlayerView.subscribe(schedule),
      useMaps.subscribe(schedule),
      useMapState.subscribe(schedule),
      useBattle.subscribe((s, prev) => {
        // Picking a token on the DM map changes nothing players see.
        if (s.areas !== prev.areas || s.measure !== prev.measure) schedule()
      }),
      useHandouts.subscribe(schedule),
      useEncounters.subscribe(schedule),
      useParty.subscribe(schedule),
      useLoot.subscribe(schedule),
      useHosting.subscribe((s, prev) => {
        if (s.status !== prev.status) schedule()
        // A new shared vendor (or another campaign): load the shops' state for their views.
        if (JSON.stringify(s.status?.shared ?? []) !== JSON.stringify(prev.status?.shared ?? [])) void refreshSharedShops()
      }),
      usePlayerActions.subscribe((s, prev) => {
        if (s.rolls !== prev.rolls) schedule()
      }),
      useSharing.subscribe(schedule),
      useShopCounter.subscribe((s, prev) => {
        // Settings or a trade at the counter of a shared shop: players see the new prices and stock.
        if (s.state && s.state !== prev.state && (useHosting.getState().status?.shared ?? []).some((r) => r.kind === 'shop' && r.refId === s.state!.shopId)) useSharing.getState().setShopState(s.state)
      }),
      useTrackers.subscribe(schedule),
      // A map paused or played on with M.
      useMediaClocks.subscribe((s, prev) => {
        if (s.clocks !== prev.clocks) schedule()
      }),
      useQuests.subscribe(schedule),
      useKnowledge.subscribe(schedule),
      useWiki.subscribe(schedule),
      useCreatures.subscribe(schedule),
      useHouseRules.subscribe(schedule),
      useWorld.subscribe((s, prev) => {
        schedule()
        // The clock moved: shared shops may have restocked.
        const now = s.session?.campaigns.find((c) => c.id === s.session?.activeCampaignId)?.gameTime
        const before = prev.session?.campaigns.find((c) => c.id === prev.session?.activeCampaignId)?.gameTime
        if (now !== before && (useHosting.getState().status?.shared ?? []).some((r) => r.kind === 'shop')) void refreshSharedShops()
      }),
      usePastLock.subscribe(schedule),
      window.api.playerView.onStatus((open) => {
        usePlayerView.getState().setOpen(open)
        if (open) schedule()
      })
    ]
    void window.api.playerView.isOpen().then((open) => {
      usePlayerView.getState().setOpen(open)
      if (open) schedule()
    })
    return () => {
      for (const u of unsubs) u()
      if (timer) clearTimeout(timer)
    }
  }, [])
  return null
}
