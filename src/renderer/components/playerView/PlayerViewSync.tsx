import { useEffect } from 'react'
import { buildPlayerFrame } from '../../lib/playerFrame'
import { useCreatures, useEncounters, useHandouts, useHouseRules, useKnowledge, useParty, useQuests, useTrackers, useWiki } from '../../stores/codexStores'
import { useBattle } from '../../stores/battleStore'
import { useMapState } from '../../stores/mapStateStore'
import { currentRules } from '../../stores/houseRulesStore'
import { useMaps } from '../../stores/mapStore'
import { usePastLock } from '../../stores/pastLock'
import { usePlayerView } from '../../stores/playerViewStore'
import { useWorld } from '../../stores/worldStore'

const PUBLISH_DELAY_MS = 80

/** Builds a player-safe frame whenever anything it shows changes and sends it to the Player View (paused while the DM views the past). */
export function PlayerViewSync() {
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | null = null

    const publish = () => {
      timer = null
      if (!usePlayerView.getState().open) return
      // Players keep seeing the present while the DM looks at the campaign's past.
      if (usePastLock.getState().view) return
      const pv = usePlayerView.getState()
      const maps = useMaps.getState()
      const session = useWorld.getState().session
      const battle = useBattle.getState()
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
        hideDeathSaves: currentRules().deathSaves?.hidden === true,
        campaign: session?.campaigns.find((c) => c.id === session.activeCampaignId) ?? null
      })
      void window.api.playerView.publish(frame).catch(() => undefined)
    }
    const schedule = () => {
      if (timer || !usePlayerView.getState().open) return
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
