/**
 * Phase 25: animated maps in the DM's window. Each map's loop clock (session only: every window
 * plays from the same epoch, so only a pause is ever sent) and the DM's own *Animate maps on my
 * screen* switch (`rf.animateMaps`, this computer only).
 */
import { create } from 'zustand'
import { PLAYING, pauseClock, resumeClock, type MediaClock } from '../lib/mapMedia'

interface MapMediaState {
  /** Animated maps move on the DM's screen (the Player View has its own switch). */
  animate: boolean
  clocks: Record<string, MediaClock>
  setAnimate(on: boolean): void
  /** Pauses or plays a map's loop (on every screen that shows it). */
  togglePause(mapId: string): void
}

const readAnimate = (): boolean => {
  try {
    return localStorage.getItem('rf.animateMaps') !== '0'
  } catch {
    return true
  }
}

export const useMediaClocks = create<MapMediaState>((set, get) => ({
  animate: readAnimate(),
  clocks: {},
  setAnimate: (animate) => {
    try {
      localStorage.setItem('rf.animateMaps', animate ? '1' : '0')
    } catch {
      // Not saved; the switch still works this session.
    }
    set({ animate })
  },
  togglePause: (mapId) => {
    const now = Date.now()
    const clock = get().clocks[mapId] ?? PLAYING
    set({ clocks: { ...get().clocks, [mapId]: clock.pausedAt == null ? pauseClock(clock, now) : resumeClock(clock, now) } })
  }
}))

/** A map's loop clock. */
export const clockOf = (clocks: Record<string, MediaClock>, mapId: string): MediaClock => clocks[mapId] ?? PLAYING
