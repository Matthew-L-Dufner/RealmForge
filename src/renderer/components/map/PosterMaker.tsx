/**
 * Phase 25: makes the still frame of every video map that has none (after an import, or for maps
 * imported elsewhere), one video at a time, in the DM's window: the video is decoded here (Main has no
 * decoder), a frame from its first second is drawn on a canvas and Main stores it as a PNG with the
 * size the decoder reports. Mounted in `App`; renders nothing. A video that can't play is tried once
 * a session (the map then says it can't play here).
 */
import { useEffect } from 'react'
import { assetUrl } from '@preload/types'
import type { MapRecord } from '@shared/domain'
import { posterSize, posterTime } from '../../lib/mapMedia'
import { useMaps } from '../../stores/mapStore'

/** How long one video may take to give a frame. */
const POSTER_TIMEOUT_MS = 30_000

const tried = new Set<string>()
let running = false

/** Waits for one of a video's events (or its error, or the time limit). */
function once(el: HTMLVideoElement, event: string): Promise<void> {
  return new Promise((resolve, reject) => {
    const done = (fn: () => void) => {
      el.removeEventListener(event, ok)
      el.removeEventListener('error', fail)
      window.clearTimeout(timer)
      fn()
    }
    const ok = () => done(resolve)
    const fail = () => done(() => reject(new Error('The video can’t play')))
    const timer = window.setTimeout(() => done(() => reject(new Error('The video took too long to load'))), POSTER_TIMEOUT_MS)
    el.addEventListener(event, ok)
    el.addEventListener('error', fail)
  })
}

function blobToDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const r = new FileReader()
    r.onload = () => resolve(String(r.result))
    r.onerror = () => reject(r.error ?? new Error('Could not read the still frame'))
    r.readAsDataURL(blob)
  })
}

/** A still frame of a video map (PNG data URL) and the video's decoded size. */
export async function videoStill(src: string): Promise<{ dataUrl: string; width: number; height: number }> {
  const el = document.createElement('video')
  // The frame is read back from the canvas, so the video is fetched in CORS mode (the asset protocol allows it).
  el.crossOrigin = 'anonymous'
  el.muted = true
  el.preload = 'auto'
  el.src = src
  try {
    await once(el, 'loadeddata')
    const at = posterTime(el.duration)
    if (at > 0) {
      const seeked = once(el, 'seeked')
      el.currentTime = at
      await seeked
    }
    const size = posterSize(el.videoWidth, el.videoHeight)
    if (!size.width) throw new Error('The video has no picture')
    const canvas = document.createElement('canvas')
    canvas.width = size.width
    canvas.height = size.height
    canvas.getContext('2d')!.drawImage(el, 0, 0, size.width, size.height)
    const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/png'))
    if (!blob) throw new Error('Could not draw the still frame')
    return { dataUrl: await blobToDataUrl(blob), width: el.videoWidth, height: el.videoHeight }
  } finally {
    el.removeAttribute('src')
    el.load()
  }
}

async function makeNext(): Promise<void> {
  if (running) return
  const next = useMaps.getState().maps.find((m: MapRecord) => m.media === 'video' && !m.posterPath && !tried.has(m.id))
  if (!next) return
  running = true
  tried.add(next.id)
  try {
    const still = await videoStill(assetUrl(next.imagePath))
    await useMaps.getState().setPoster(next.id, still.dataUrl, { width: still.width, height: still.height })
  } catch {
    // It can't play here: the map shows why, and the next session tries again.
  } finally {
    running = false
  }
  void makeNext()
}

export function PosterMaker() {
  const maps = useMaps((s) => s.maps)
  useEffect(() => {
    void makeNext()
  }, [maps])
  return null
}
