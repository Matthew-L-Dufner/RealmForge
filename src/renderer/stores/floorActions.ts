/**
 * Phase 24: moving between a building's floors. The party token and battle tokens go to another
 * floor at the same spot in the building (`pointOnFloor` through the floors' alignments), and the
 * map states of a building's floors are loaded so the strip and the Player View know where the party is.
 */
import type { MapRecord, PinRecord } from '@shared/domain'
import { buildingFloors, floorDirection, floorLabel, floorTransform, partyFloorId, pointOnFloor, viewOnFloor } from '@shared/floors'
import { normalizeRoutine } from '@shared/tracker'
import { snapToken, tokenSquares } from '../lib/battleMap'
import { keepVision, patchToken, statsOf } from './battleActions'
import { useEncounters, useTrackers } from './codexStores'
import { useMapState } from './mapStateStore'
import { markerAt } from './markerTime'
import { useMaps } from './mapStore'
import { blockedInPast } from './pastLock'
import { logToLiveSession } from './sessionLogStore'
import { useUi } from './uiStore'
import { useWorld } from './worldStore'

const inCampaign = () => !!useWorld.getState().session?.activeCampaignId

/** Loads the map states (fog, party token) of every floor of these maps' buildings. */
export async function loadFloorStates(maps: MapRecord[], ids: string[]): Promise<void> {
  if (!inCampaign()) return
  const want = new Set<string>()
  for (const id of ids) for (const f of buildingFloors(maps, id)) want.add(f.id)
  const store = useMapState.getState()
  await Promise.all([...want].filter((id) => !store.states[id]).map((id) => store.load(id)))
}

/** The floor of `mapId`'s building the party is on (null outside buildings or when it is on none). */
export function partyFloor(maps: MapRecord[], mapId: string): MapRecord | null {
  const floors = buildingFloors(maps, mapId)
  const id = partyFloorId(floors, useMapState.getState().states)
  return floors.find((f) => f.id === id) ?? null
}

/** The floor to go into when entering a building: the party's, else the map itself (its main floor). */
export function enterFloor(maps: MapRecord[], map: MapRecord): MapRecord {
  if (map.floor == null || !inCampaign()) return map
  return partyFloor(maps, map.id) ?? map
}

/**
 * Takes the party token from its floor to `toId` at the same spot (or `at`, in the target's pixels,
 * for stairs). Logged to the live session.
 */
export async function moveParty(toId: string, at?: { x: number; y: number }): Promise<boolean> {
  if (blockedInPast() || !inCampaign()) return false
  const maps = useMaps.getState().maps
  const to = maps.find((m) => m.id === toId)
  if (!to) return false
  await loadFloorStates(maps, [toId])
  const from = partyFloor(maps, toId)
  const states = useMapState.getState()
  const target = states.states[toId] ?? (await states.load(toId))
  if (!target) return false
  const src = from ? states.states[from.id] : undefined
  let spot = at
  if (!spot && from && src && src.partyX !== null && src.partyY !== null) spot = pointOnFloor(from, to, { x: src.partyX, y: src.partyY })
  spot ??= { x: to.width / 2, y: to.height / 2 }
  if (from && from.id !== toId) states.update(from.id, { partyX: null, partyY: null }, true)
  states.update(toId, { partyX: spot.x, partyY: spot.y }, true)
  keepVision(toId, [spot])
  if (from && from.id !== toId) {
    const line = `The party goes ${floorDirection(from, to)} to ${floorLabel(to)} (${to.name})`
    logToLiveSession('note', line)
    useUi.getState().toast(line, 'success')
  }
  return true
}

/** Puts a battle token on another floor of its building at the same spot, snapped there. */
export function tokenToFloor(encId: string, combatantId: string, toId: string): void {
  if (blockedInPast()) return
  const enc = useEncounters.getState().items.find((e) => e.id === encId)
  const c = enc?.combatants.find((x) => x.id === combatantId)
  const maps = useMaps.getState().maps
  const from = c?.token && maps.find((m) => m.id === c.token!.mapId)
  const to = maps.find((m) => m.id === toId)
  if (!c?.token || !from || !to || from.id === to.id) return
  const p = snapToken(to, tokenSquares(c, statsOf(c)), pointOnFloor(from, to, { x: c.token.x, y: c.token.y }))
  patchToken(encId, combatantId, { mapId: to.id, x: p.x, y: p.y })
  if (c.kind === 'pc' && !c.hidden && !c.token.hidden) keepVision(to.id, [p])
}

/**
 * Moves an NPC/monster tracker to another floor of its building: its spot, patrol path, schedule
 * stops and post move with it; a wander zone belongs to the old floor and is cleared.
 */
export function trackerToFloor(trackerId: string, toId: string): void {
  if (blockedInPast()) return
  const t = useTrackers.getState().items.find((x) => x.id === trackerId)
  const maps = useMaps.getState().maps
  const from = t && maps.find((m) => m.id === t.mapId)
  const to = maps.find((m) => m.id === toId)
  if (!t || !from || !to || from.id === to.id) return
  const on = (p: { x: number; y: number }) => pointOnFloor(from, to, p)
  const r = normalizeRoutine(t.routine)
  const here = on(t)
  const factor = floorTransform(from, to).factor
  useTrackers.getState().update(t.id, {
    mapId: to.id,
    x: here.x,
    y: here.y,
    progress: t.progress * factor,
    routine: {
      ...r,
      path: r.path.map(on),
      schedule: r.schedule.map((s) => ({ ...s, ...on(s) })),
      anchor: r.anchor ? on(r.anchor) : null,
      zoneId: null
    }
  })
}

/**
 * Opens another floor of the building with the same part of it in view (the canvas's last view),
 * moved only if `spot` (in the target's pixels) would be out of sight.
 */
export async function openFloor(to: MapRecord, spot?: { x: number; y: number }): Promise<void> {
  const maps = useMaps.getState()
  const live = maps.liveView
  const from = live && maps.maps.find((m) => m.id === live.mapId)
  const sameBuilding = from && buildingFloors(maps.maps, from.id).some((f) => f.id === to.id)
  if (!live || !from || !sameBuilding) {
    await maps.selectMap(to.id)
    return
  }
  let view = viewOnFloor(from, to, live.view)
  if (spot) {
    const sx = spot.x * view.scale + view.position.x
    const sy = spot.y * view.scale + view.position.y
    const margin = 40
    if (sx < margin || sy < margin || sx > live.size.width - margin || sy > live.size.height - margin) {
      view = { scale: view.scale, position: { x: live.size.width / 2 - spot.x * view.scale, y: live.size.height / 2 - spot.y * view.scale } }
    }
  }
  await maps.enterMap(to.id, view)
}

/**
 * A pin that opens another floor of its building works as stairs: it lands on a pin there that
 * leads back (else the same spot), optionally with the party.
 */
export async function takeStairs(pin: PinRecord, takeParty: boolean): Promise<boolean> {
  const maps = useMaps.getState().maps
  const from = maps.find((m) => m.id === pin.mapId)
  const to = pin.linkedMapId ? maps.find((m) => m.id === pin.linkedMapId) : undefined
  if (!from || !to || !isStairs(maps, pin)) return false
  let spot = pointOnFloor(from, to, pin)
  try {
    const back = (await window.api.pins.list(to.id, markerAt())).find((p) => p.linkedMapId === from.id)
    if (back) spot = { x: back.x, y: back.y }
  } catch {
    // No landing pin: the same spot on the other floor.
  }
  if (takeParty) await moveParty(to.id, spot)
  await openFloor(to, spot)
  return true
}

/** A pin that opens another floor of the building it is on. */
export function isStairs(maps: MapRecord[], pin: Pick<PinRecord, 'mapId' | 'linkedMapId'>): boolean {
  if (!pin.linkedMapId || pin.linkedMapId === pin.mapId) return false
  return buildingFloors(maps, pin.mapId).some((f) => f.id === pin.linkedMapId)
}
