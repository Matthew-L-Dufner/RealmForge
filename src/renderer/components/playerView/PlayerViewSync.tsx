import { useEffect } from 'react'
import { buildPlayerFrame } from '../../lib/playerFrame'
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
import { useWorld } from '../../stores/worldStore'

const PUBLISH_DELAY_MS = 80

/**
 * Builds a player-safe frame whenever anything it shows changes and sends it to the Player View
 * and, while the campaign is hosted, to players on their own PCs with each one's own sheet
 * (paused while the DM views the past).
 */
export function PlayerViewSync() {
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | null = null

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
      const frame = buildPlayerFrame({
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
        campaign
      })
      if (tv) void window.api.playerView.publish(frame).catch(() => undefined)
      if (connected.length > 0) {
        const loot = useLoot.getState().items
        const opts = { xpMode: xpModeFor(campaign?.xpMode ?? 'xp', rules), deathSaves: rules.deathSaves?.hidden !== true && campaign?.rules !== '3.5e' }
        const sheets = useParty
          .getState()
          .items.filter((c) => connected.includes(c.id))
          .map((c) => buildPlayerSheet(c, loot, opts))
        void window.api.host.publish(frame, sheets).catch(() => undefined)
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
      }),
      useTrackers.subscribe(schedule),
      useQuests.subscribe(schedule),
      useKnowledge.subscribe(schedule),
      useWiki.subscribe(schedule),
      useCreatures.subscribe(schedule),
      useHouseRules.subscribe(schedule),
      useWorld.subscribe(schedule),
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
