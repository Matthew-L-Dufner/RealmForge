/**
 * Phase 26: walls, doors and lights. Drawing them is a world edit (every campaign sees the same
 * walls), saved at once with an undo stack per map for the session; opening a door or putting a
 * light out belongs to the campaign and lives with its fog (`map_states`).
 */
import { create } from 'zustand'
import type { MapRecord, VttData } from '@shared/domain'
import { doorOpen, lightOn } from '@shared/walls'
import { errorMessage } from '../lib/utils'
import { useMapState } from './mapStateStore'
import { useMaps } from './mapStore'
import { keepVision } from './battleActions'
import { blockedInPast } from './pastLock'
import { useUi } from './uiStore'

const UNDO_DEPTH = 50

interface WallHistory {
  /** Earlier walls per map (session only). */
  history: Record<string, (VttData | null)[]>
}

export const useWallHistory = create<WallHistory>(() => ({ history: {} }))

/** Saves a map's walls, doors and lights (keeping the old ones for undo unless `undoing`). */
export async function setMapWalls(mapId: string, vtt: VttData | null, undoing = false): Promise<MapRecord | null> {
  const maps = useMaps.getState()
  const map = maps.maps.find((m) => m.id === mapId)
  if (!map) return null
  if (!undoing) {
    const stack = [...(useWallHistory.getState().history[mapId] ?? []), map.vtt].slice(-UNDO_DEPTH)
    useWallHistory.setState({ history: { ...useWallHistory.getState().history, [mapId]: stack } })
  }
  // Optimistic: the canvas redraws at once; Main's cleaned copy (with ids) replaces it.
  useMaps.setState({ maps: maps.maps.map((m) => (m.id === mapId ? { ...m, vtt } : m)) })
  try {
    const saved = await window.api.maps.setVtt(mapId, vtt)
    useMaps.setState({ maps: useMaps.getState().maps.map((m) => (m.id === mapId ? { ...m, vtt: saved.vtt } : m)) })
    return saved
  } catch (err) {
    useMaps.setState({ maps: useMaps.getState().maps.map((m) => (m.id === mapId ? { ...m, vtt: map.vtt } : m)) })
    useUi.getState().toast(errorMessage(err), 'error')
    return null
  }
}

/** Takes the last wall edit on this map back. */
export function undoWalls(mapId: string): void {
  const stack = useWallHistory.getState().history[mapId] ?? []
  if (stack.length === 0) return
  const prev = stack[stack.length - 1] ?? null
  useWallHistory.setState({ history: { ...useWallHistory.getState().history, [mapId]: stack.slice(0, -1) } })
  void setMapWalls(mapId, prev, true)
}

/** Opens or closes a door in this campaign. */
export function toggleDoor(map: MapRecord, doorId: string): void {
  if (blockedInPast()) return
  const door = map.vtt?.portals.find((d) => d.id === doorId)
  const state = useMapState.getState().states[map.id]
  if (!door || !state) return
  useMapState.getState().update(map.id, { doors: { ...state.doors, [doorId]: !doorOpen(door, state.doors) } }, true)
  keepVision(map.id, [], { sightOnly: true })
}

/** Lights or puts out a light in this campaign (`on` sets it; missing = the other way). */
export function toggleLight(map: MapRecord, lightId: string, on?: boolean): void {
  if (blockedInPast()) return
  const light = map.vtt?.lights.find((l) => l.id === lightId)
  const state = useMapState.getState().states[map.id]
  if (!light || !state) return
  useMapState.getState().update(map.id, { lights: { ...state.lights, [lightId]: on ?? !lightOn(light, state.lights) } }, true)
  keepVision(map.id, [], { sightOnly: true })
}

/** Every light of the map on or off in this campaign. */
export function setAllLights(map: MapRecord, on: boolean): void {
  if (blockedInPast()) return
  const state = useMapState.getState().states[map.id]
  if (!state || !map.vtt) return
  const lights = { ...state.lights }
  for (const l of map.vtt.lights) if (l.id) lights[l.id] = on
  useMapState.getState().update(map.id, { lights }, true)
  keepVision(map.id, [], { sightOnly: true })
}
