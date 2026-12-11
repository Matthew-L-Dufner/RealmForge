import { create } from 'zustand'
import { DEFAULT_PLAYER_SETTINGS, type PlayerViewSettings, type ViewRect } from '../lib/playerFrame'

/** What the Player View window shows. Session-only: a fresh session starts on the active map. */
interface PlayerViewState {
  open: boolean
  settings: PlayerViewSettings
  /** The DM's visible map rectangle per map (for "follow my view"). */
  dmViews: Record<string, ViewRect>
  setOpen(open: boolean): void
  setSettings(patch: Partial<PlayerViewSettings>): void
  setDmView(mapId: string, rect: ViewRect): void
  showHandout(id: string): void
  showMap(mapId?: string | null): void
  reset(): void
}

export const usePlayerView = create<PlayerViewState>((set, get) => ({
  open: false,
  settings: DEFAULT_PLAYER_SETTINGS,
  dmViews: {},
  setOpen: (open) => set({ open }),
  setSettings: (patch) => set({ settings: { ...get().settings, ...patch } }),
  setDmView: (mapId, rect) => set({ dmViews: { ...get().dmViews, [mapId]: rect } }),
  showHandout: (id) => set({ settings: { ...get().settings, mode: 'handout', handoutId: id } }),
  showMap: (mapId = null) => set({ settings: { ...get().settings, mode: 'map', mapId } }),
  reset: () => set({ settings: DEFAULT_PLAYER_SETTINGS, dmViews: {} })
}))
