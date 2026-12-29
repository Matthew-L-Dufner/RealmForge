/**
 * Phase 25: animated maps. Pure helpers shared by the DM's map, the Player View and joined-game
 * windows: which pictures move, which still stands in for a video, and where in its loop every
 * window should be so they all show the same frame without sending messages (only a pause is sent).
 */
import type { MapMedia, MapRecord } from '@shared/domain'

/**
 * Where a map's loop is: it plays from `epoch` (ms on the wall clock, 0 = since 1970, so every window
 * agrees with no message) and, while paused, stays `pausedAt` ms into it.
 */
export interface MediaClock {
  epoch: number
  /** Ms into the loop where it stopped; null while playing. */
  pausedAt: number | null
}

export const PLAYING: MediaClock = { epoch: 0, pausedAt: null }

/** A window more than this far from where the loop should be seeks (seconds). */
export const DRIFT_SECONDS = 0.25
/** A paused picture shows the same frame on every screen (within about a frame). */
export const PAUSED_DRIFT_SECONDS = 0.04

/** Chromium shows GIF frames with no (or a tiny) delay for 100 ms. */
export const GIF_DEFAULT_DELAY_MS = 100

type MediaFields = Pick<MapRecord, 'media' | 'imagePath'>

/** How a map's picture moves: a video, an animated GIF, or null for a still. Older GIF maps are tried as animations. */
export function mediaOf(map: MediaFields): MapMedia | null {
  if (map.media) return map.media
  return /\.gif$/i.test(map.imagePath) ? 'gif' : null
}

/** The still picture of a map (the floor below, sub-maps on their parent, pickers): a video's poster, else the image itself. */
export function stillPath(map: MediaFields & Pick<MapRecord, 'posterPath'>): string | null {
  return map.media === 'video' ? map.posterPath : map.imagePath
}

/** Ms into the loop since its epoch (or where it was paused). */
export function loopElapsed(clock: MediaClock, now: number): number {
  return clock.pausedAt ?? Math.max(0, now - clock.epoch)
}

/** Seconds into a loop `duration` seconds long. */
export function loopPosition(clock: MediaClock, now: number, duration: number): number {
  if (!(duration > 0) || !Number.isFinite(duration)) return 0
  const s = loopElapsed(clock, now) / 1000
  return s % duration
}

/** Pauses a loop where it is now. */
export function pauseClock(clock: MediaClock, now: number): MediaClock {
  return clock.pausedAt != null ? clock : { epoch: clock.epoch, pausedAt: loopElapsed(clock, now) }
}

/** Plays a paused loop on from where it stopped. */
export function resumeClock(clock: MediaClock, now: number): MediaClock {
  return clock.pausedAt == null ? clock : { epoch: now - clock.pausedAt, pausedAt: null }
}

/** Distance between two positions in a loop (it wraps: 0.1 s and 9.9 s of a 10 s loop are 0.2 s apart). */
export function loopDistance(a: number, b: number, duration: number): number {
  if (!(duration > 0)) return Math.abs(a - b)
  const d = Math.abs(a - b) % duration
  return Math.min(d, duration - d)
}

/** Whether a video at `current` should seek to `target` (both in seconds); a paused one is held to the frame. */
export function needsSeek(current: number, target: number, duration: number, paused = false): boolean {
  return loopDistance(current, target, duration) > (paused ? PAUSED_DRIFT_SECONDS : DRIFT_SECONDS)
}

/** A GIF frame's delay as Chromium shows it (in ms). */
export function gifDelay(ms: number | null | undefined): number {
  return ms == null || !Number.isFinite(ms) || ms <= 10 ? GIF_DEFAULT_DELAY_MS : ms
}

/** Which frame of a GIF shows `elapsed` ms into its loop, and how long until the next one. */
export function gifFrameAt(delays: number[], elapsed: number): { index: number; nextIn: number } {
  if (delays.length === 0) return { index: 0, nextIn: GIF_DEFAULT_DELAY_MS }
  const shown = delays.map(gifDelay)
  const total = shown.reduce((a, b) => a + b, 0)
  let t = ((elapsed % total) + total) % total
  for (let i = 0; i < shown.length; i++) {
    if (t < shown[i]!) return { index: i, nextIn: shown[i]! - t }
    t -= shown[i]!
  }
  return { index: shown.length - 1, nextIn: shown[shown.length - 1]! }
}

/** The size a still frame is drawn at: the video's own, at most `max` on its long side. */
export function posterSize(width: number, height: number, max = 3072): { width: number; height: number } {
  if (!(width > 0) || !(height > 0)) return { width: 0, height: 0 }
  const k = Math.min(1, max / Math.max(width, height))
  return { width: Math.max(1, Math.round(width * k)), height: Math.max(1, Math.round(height * k)) }
}

/** Where a still frame is taken: one second in, or the middle of a shorter video. */
export function posterTime(duration: number): number {
  return Number.isFinite(duration) && duration > 0 ? Math.min(1, duration / 2) : 0
}
