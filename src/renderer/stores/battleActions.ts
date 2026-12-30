/**
 * Battle map actions: setting a fight's tokens out on a map, moving (snapped to the grid),
 * hiding and removing them, and keeping what the party saw revealed. Tokens live on the
 * encounter's combatants, so they save, revert and export with the encounter.
 */
import type { CharacterRecord, Combatant, CombatToken, CreatureRecord, EncounterRecord, MapRecord } from '@shared/domain'
import { healthOf } from '@shared/playerView'
import { snapToken, tokenPx, tokenSquares, tokensOn, sideOf, visionReveals, withTokensSetOut, type BattleTokenView, type Vec } from '../lib/battleMap'
import { partyVision, type VisionInputs } from '../lib/playerFrame'
import { fitsFogArea, sightFog, unionRings } from '../lib/vision'
import { useCreatures, useEncounters, useParty, useWiki } from './codexStores'
import { useWorld } from './worldStore'
import { useMapState } from './mapStateStore'
import { useMaps } from './mapStore'
import { blockedInPast } from './pastLock'
import { usePlayerView } from './playerViewStore'
import { useUi } from './uiStore'

/** The stat block a combatant's size comes from: its world creature's, else its own copy. */
export function statsOf(c: Combatant, creatures: readonly CreatureRecord[] = useCreatures.getState().items) {
  const creature = c.kind === 'creature' && c.refId ? creatures.find((x) => x.id === c.refId) : undefined
  return creature?.stats ?? c.stats
}

const encounter = (id: string) => useEncounters.getState().items.find((e) => e.id === id)

function setCombatants(enc: EncounterRecord, combatants: Combatant[], immediate = true) {
  useEncounters.getState().update(enc.id, { combatants }, immediate)
}

export function patchCombatantOf(encId: string, id: string, patch: Partial<Combatant>, immediate = true): void {
  const enc = encounter(encId)
  if (!enc) return
  setCombatants(enc, enc.combatants.map((c) => (c.id === id ? { ...c, ...patch } : c)), immediate)
}

export function patchToken(encId: string, id: string, patch: Partial<CombatToken>): void {
  const enc = encounter(encId)
  const c = enc?.combatants.find((x) => x.id === id)
  if (!enc || !c?.token) return
  patchCombatantOf(encId, id, { token: { ...c.token, ...patch } })
}

export function removeToken(encId: string, id: string): void {
  patchCombatantOf(encId, id, { token: null })
}

/** Takes every token of the fight off the maps. */
export function clearTokens(encId: string): void {
  const enc = encounter(encId)
  if (!enc) return
  setCombatants(enc, enc.combatants.map((c) => (c.token ? { ...c, token: null } : c)))
}

/** What vision needs, from the stores (the DM's window). */
export function currentVisionInputs(): VisionInputs {
  const session = useWorld.getState().session
  const enc = useEncounters.getState()
  return {
    settings: usePlayerView.getState().settings,
    encounters: enc.items,
    selectedEncounterId: enc.selectedId,
    mapStates: useMapState.getState().states,
    party: useParty.getState().items,
    wiki: useWiki.getState().items,
    campaign: session?.campaigns.find((c) => c.id === session.activeCampaignId) ?? null
  }
}

/**
 * Adds what the party sees to the map's fog (vision with "keep revealed" on): circles around these
 * points by distance; in *What they can see* mode, the party's whole sight now, merged into the kept
 * sight at the end of the fog list when no other edit came between, so the list stays short.
 */
export function keepVision(mapId: string, points: Vec[], opts: { sightOnly?: boolean } = {}): void {
  const s = usePlayerView.getState().settings
  const map = useMaps.getState().maps.find((m) => m.id === mapId)
  const state = useMapState.getState().states[mapId]
  if (!map || !state?.fogEnabled || !s.visionFt || !s.visionKeep) return
  const vision = partyVision(currentVisionInputs(), map)
  // A door opened or a light lit changes only what walls and darkness let through.
  if (opts.sightOnly && !vision?.sight) return
  if (vision?.sight) {
    if (vision.sight.length === 0) return
    const last = state.fog[state.fog.length - 1]
    if (last?.type === 'area' && last.mode === 'reveal' && last.rings?.length) {
      const merged = unionRings(last.rings, vision.sight)
      if (fitsFogArea(merged)) {
        useMapState.getState().setFog(mapId, [...state.fog.slice(0, -1), { ...last, rings: merged }])
        return
      }
    }
    const shape = sightFog(vision.sight)
    if (shape && fitsFogArea(vision.sight)) useMapState.getState().addFog(mapId, shape, map.width, map.height)
    return
  }
  if (points.length === 0) return
  for (const shape of visionReveals(map, points, s.visionFt)) useMapState.getState().addFog(mapId, shape, map.width, map.height)
}

/** Drops a token where it was let go, snapped to the grid unless `free` (Alt held). */
export function moveToken(encId: string, id: string, x: number, y: number, free = false): void {
  if (blockedInPast()) return
  const enc = encounter(encId)
  const c = enc?.combatants.find((x) => x.id === id)
  const map = c?.token && useMaps.getState().maps.find((m) => m.id === c.token!.mapId)
  if (!enc || !c?.token || !map) return
  const p = free ? { x, y } : snapToken(map, tokenSquares(c, statsOf(c)), { x, y })
  const clamped = { x: Math.max(0, Math.min(map.width, p.x)), y: Math.max(0, Math.min(map.height, p.y)) }
  patchToken(encId, id, clamped)
  if (c.kind === 'pc' && !c.hidden && !c.token.hidden) keepVision(map.id, [clamped])
}

/** Where a fight is set out: around the party token on that map, else the middle of the DM's view, else the middle of the map. */
async function anchorOn(map: MapRecord): Promise<{ at: Vec; party: boolean }> {
  const state = useMapState.getState().states[map.id] ?? (await useMapState.getState().load(map.id))
  if (state && state.partyX !== null && state.partyY !== null) return { at: { x: state.partyX, y: state.partyY }, party: true }
  const v = usePlayerView.getState().dmViews[map.id]
  if (v) return { at: { x: v.x + v.width / 2, y: v.y + v.height / 2 }, party: false }
  return { at: { x: map.width / 2, y: map.height / 2 }, party: false }
}

/**
 * Sets the fight out on the map open on the Maps page: every combatant without a token there
 * (or only `only`) goes next to the party token, enemies a little further in. Opens the map.
 */
export async function setOutTokens(encId: string, only?: string[]): Promise<number> {
  if (blockedInPast()) return 0
  const toast = useUi.getState().toast
  const maps = useMaps.getState()
  const map = maps.maps.find((m) => m.id === maps.activeMapId)
  if (!map) {
    toast('Open the battle map on the Maps page first', 'info')
    return 0
  }
  const anchor = await anchorOn(map)
  const enc = encounter(encId)
  if (!enc) return 0
  const creatures = useCreatures.getState().items
  // The party token keeps its square: the PCs stand around it.
  const { combatants, placed } = withTokensSetOut(map, enc.combatants, anchor.at, (c) => statsOf(c, creatures), only ? new Set(only) : undefined, anchor.party ? [anchor.at] : [])
  if (placed > 0) setCombatants(enc, combatants)
  useEncounters.getState().select(enc.id)
  useUi.getState().setPage('maps')
  if (placed > 0) toast(`Set out ${placed} token${placed === 1 ? '' : 's'} on ${map.name}`, 'success')
  else toast(`Every combatant is already on ${map.name}`, 'info')
  if (placed > 0) keepVision(map.id, tokensOn({ combatants }, map.id).filter((c) => c.kind === 'pc' && !c.hidden && !c.token.hidden).map((c) => c.token))
  return placed
}

/** The DM's view of the tokens on a map: real names and portraits, hidden ones faded. */
export function dmTokenViews(enc: EncounterRecord | undefined, map: MapRecord, party: readonly CharacterRecord[], creatures: readonly CreatureRecord[]): BattleTokenView[] {
  if (!enc) return []
  const turnId = enc.status === 'running' ? enc.turnId : null
  return tokensOn(enc, map.id).map((c) => {
    const pc = c.kind === 'pc' ? party.find((p) => p.id === c.refId) : undefined
    const creature = c.kind === 'creature' && c.refId ? creatures.find((x) => x.id === c.refId) : undefined
    const cur = pc ? pc.hpCurrent : c.hpCurrent
    const max = pc ? pc.hpMax : c.hpMax
    return {
      id: c.id,
      x: c.token.x,
      y: c.token.y,
      size: tokenPx(map, tokenSquares(c, creature?.stats ?? c.stats)),
      label: pc?.name ?? c.name,
      side: sideOf(c),
      portraitPath: pc?.portraitPath ?? creature?.portraitPath ?? null,
      health: c.defeated ? 'down' : healthOf(cur, max),
      conditions: c.conditions.map((k) => k.name),
      defeated: c.defeated,
      current: c.id === turnId,
      hidden: c.hidden || !!c.token.hidden
    }
  })
}
