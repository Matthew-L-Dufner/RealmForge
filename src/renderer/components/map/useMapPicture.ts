/**
 * Phase 25: a map's picture for Konva, moving or still. Shared by the DM's map, the Player View and
 * joined-game windows (URLs through `useAssetUrl()`):
 *  - a video map plays a muted, looping `<video>` that seeks to where every window's loop should be
 *    (`loopPosition`, from the wall clock) when it drifts; while it loads, can't play or `still` is set,
 *    its still frame (poster) shows instead;
 *  - an animated GIF is decoded with `ImageDecoder` (no dependency) and drawn frame by frame on a
 *    canvas, each frame at its own delay, in step with the same clock;
 *  - anything else is a plain image.
 * `onFrame` runs whenever a new frame is ready, so only the layer holding the picture is redrawn.
 */
import { useEffect, useRef, useState } from 'react'
import type { MapMedia } from '@shared/domain'
import { gifFrameAt, loopElapsed, loopPosition, needsSeek, type MediaClock } from '../../lib/mapMedia'
import { useAssetUrl } from '../assetUrl'
import { useHtmlImage, type ImageStatus } from './useHtmlImage'

export interface MapPictureSource {
  imagePath: string
  media: MapMedia | null
  posterPath: string | null
}

export interface MapPicture {
  image: CanvasImageSource | null
  /** Its size in pixels (a video's decoded size; null until known). */
  natural: { width: number; height: number } | null
  status: ImageStatus
  /** The picture is moving (a video or GIF playing). */
  moving: boolean
  /** Why a video shows as a still frame: it can't play here, or only its still frame was sent. */
  note: 'unplayable' | null
  /** A video's length in seconds (null for anything else, or until known). */
  duration: number | null
  /** The `<video>` element, for the DM window's still-frame maker. */
  video: HTMLVideoElement | null
}

export interface MapPictureOptions {
  /** Play now (the map is on screen, the window is visible, animation is on). */
  play: boolean
  clock: MediaClock
  /** Show the still frame only (animation off on this screen, or the video wasn't sent). */
  still?: boolean
  onFrame?: () => void
}

interface DecodedFrame {
  image: { displayWidth: number; displayHeight: number; duration: number | null; close(): void }
}
interface ImageDecoderLike {
  tracks: { ready: Promise<unknown>; selectedTrack: { frameCount: number } | null }
  completed: Promise<unknown>
  decode(o: { frameIndex: number }): Promise<DecodedFrame>
  close(): void
}
type ImageDecoderCtor = new (init: { data: ArrayBuffer; type: string }) => ImageDecoderLike
const ImageDecoderClass = (): ImageDecoderCtor | undefined => (globalThis as unknown as { ImageDecoder?: ImageDecoderCtor }).ImageDecoder

type VideoWithFrames = HTMLVideoElement & { requestVideoFrameCallback?: (cb: () => void) => number; cancelVideoFrameCallback?: (id: number) => void }

/** Whether the window is shown (not minimised or hidden behind another on its own desktop tab). */
export function useDocumentVisible(): boolean {
  const [visible, setVisible] = useState(() => typeof document === 'undefined' || document.visibilityState !== 'hidden')
  useEffect(() => {
    const on = () => setVisible(document.visibilityState !== 'hidden')
    document.addEventListener('visibilitychange', on)
    return () => document.removeEventListener('visibilitychange', on)
  }, [])
  return visible
}

/** How often a playing video checks it is still in step with the clock. */
const SYNC_MS = 1000

export function useMapPicture(map: MapPictureSource | null, opts: MapPictureOptions): MapPicture {
  const url = useAssetUrl()
  const kind = map?.media ?? (map && /\.gif$/i.test(map.imagePath) ? 'gif' : null)
  const wantVideo = kind === 'video' && !opts.still
  const wantGif = kind === 'gif' && !opts.still
  const onFrame = useRef(opts.onFrame)
  onFrame.current = opts.onFrame
  const clock = useRef(opts.clock)
  clock.current = opts.clock

  /* ------------------------------- video ------------------------------- */
  const [video, setVideo] = useState<{ el: HTMLVideoElement; ready: boolean; failed: boolean } | null>(null)
  const videoSrc = wantVideo && map ? url(map.imagePath) : null
  useEffect(() => {
    setVideo(null)
    if (!videoSrc) return
    const el = document.createElement('video')
    el.muted = true
    el.defaultMuted = true
    el.loop = true
    el.playsInline = true
    el.preload = 'auto'
    let alive = true
    el.onloadeddata = () => alive && setVideo({ el, ready: true, failed: false })
    el.onerror = () => alive && setVideo({ el, ready: false, failed: true })
    el.src = videoSrc
    setVideo({ el, ready: false, failed: false })
    return () => {
      alive = false
      el.onloadeddata = null
      el.onerror = null
      el.pause()
      el.removeAttribute('src')
      el.load()
    }
  }, [videoSrc])

  const videoReady = video?.ready ? video.el : null
  // In step with the clock; paused where the clock says; redraw on each new frame.
  useEffect(() => {
    const el = videoReady as VideoWithFrames | null
    if (!el) return
    const sync = () => {
      const target = loopPosition(clock.current, Date.now(), el.duration)
      if (needsSeek(el.currentTime, target, el.duration, clock.current.pausedAt != null)) el.currentTime = target
    }
    const shouldPlay = opts.play && clock.current.pausedAt == null
    sync()
    if (shouldPlay) void el.play().catch(() => undefined)
    else el.pause()
    let frameId: number | null = null
    const onVideoFrame = () => {
      onFrame.current?.()
      if (el.requestVideoFrameCallback) frameId = el.requestVideoFrameCallback(onVideoFrame)
    }
    let raf: number | null = null
    if (el.requestVideoFrameCallback) frameId = el.requestVideoFrameCallback(onVideoFrame)
    else if (shouldPlay) {
      const loop = () => {
        onFrame.current?.()
        raf = requestAnimationFrame(loop)
      }
      raf = requestAnimationFrame(loop)
    }
    const onSeeked = () => onFrame.current?.()
    el.addEventListener('seeked', onSeeked)
    const timer = shouldPlay ? window.setInterval(sync, SYNC_MS) : null
    onFrame.current?.()
    return () => {
      if (frameId != null) el.cancelVideoFrameCallback?.(frameId)
      if (raf != null) cancelAnimationFrame(raf)
      if (timer != null) window.clearInterval(timer)
      el.removeEventListener('seeked', onSeeked)
    }
    // The clock's values, not its object: frames bring a new object each time.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [videoReady, opts.play, opts.clock.epoch, opts.clock.pausedAt])

  /* -------------------------------- GIF -------------------------------- */
  const gifSrc = wantGif && map ? url(map.imagePath) : null
  const [gif, setGif] = useState<{ canvas: HTMLCanvasElement; decoder: ImageDecoderLike; delays: number[] } | null>(null)
  const [gifFailed, setGifFailed] = useState(false)
  useEffect(() => {
    setGif(null)
    setGifFailed(false)
    const Decoder = ImageDecoderClass()
    if (!gifSrc || !Decoder) return
    let alive = true
    let decoder: ImageDecoderLike | null = null
    void (async () => {
      try {
        const data = await (await fetch(gifSrc)).arrayBuffer()
        if (!alive) return
        decoder = new Decoder({ data, type: 'image/gif' })
        await decoder.tracks.ready
        await decoder.completed
        const count = decoder.tracks.selectedTrack?.frameCount ?? 0
        // One frame: a still picture after all.
        if (!alive || count < 2) return setGifFailed(true)
        const delays: number[] = []
        const canvas = document.createElement('canvas')
        for (let i = 0; i < count; i++) {
          const { image } = await decoder.decode({ frameIndex: i })
          if (i === 0) {
            canvas.width = image.displayWidth
            canvas.height = image.displayHeight
            canvas.getContext('2d')?.drawImage(image as unknown as CanvasImageSource, 0, 0)
          }
          delays.push((image.duration ?? 0) / 1000)
          image.close()
          if (!alive) return
        }
        setGif({ canvas, decoder, delays })
      } catch {
        if (alive) setGifFailed(true)
      }
    })()
    return () => {
      alive = false
      decoder?.close()
    }
  }, [gifSrc])

  useEffect(() => {
    if (!gif) return
    const ctx = gif.canvas.getContext('2d')
    let shown = -1
    let timer: number | null = null
    let alive = true
    const draw = async (index: number) => {
      if (index === shown) return
      shown = index
      try {
        const { image } = await gif.decoder.decode({ frameIndex: index })
        if (!alive) return image.close()
        ctx?.clearRect(0, 0, gif.canvas.width, gif.canvas.height)
        ctx?.drawImage(image as unknown as CanvasImageSource, 0, 0)
        image.close()
        onFrame.current?.()
      } catch {
        // A frame that won't decode keeps the last one.
      }
    }
    const tick = () => {
      const { index, nextIn } = gifFrameAt(gif.delays, loopElapsed(clock.current, Date.now()))
      void draw(index)
      if (opts.play && clock.current.pausedAt == null) timer = window.setTimeout(tick, Math.max(16, nextIn))
    }
    tick()
    return () => {
      alive = false
      if (timer != null) window.clearTimeout(timer)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [gif, opts.play, opts.clock.epoch, opts.clock.pausedAt])

  /* ------------------------------- stills ------------------------------ */
  const videoShows = wantVideo && !!video?.ready
  const gifShows = wantGif && !!gif
  // The still: a video's poster while it loads, can't play or isn't wanted; the image itself otherwise.
  const stillSrc =
    !map || videoShows || gifShows
      ? null
      : kind === 'video'
        ? map.posterPath
          ? url(map.posterPath)
          : null
        : wantGif && !gifFailed && ImageDecoderClass()
          ? null
          : url(map.imagePath)
  const [stillImg, stillStatus] = useHtmlImage(stillSrc)
  // A GIF waits for its frames before falling back to the plain image (which Konva draws as its first frame).
  const gifLoading = wantGif && !gif && !gifFailed && !!ImageDecoderClass()

  if (videoShows && video) {
    return {
      image: video.el,
      natural: { width: video.el.videoWidth, height: video.el.videoHeight },
      status: 'loaded',
      moving: opts.play && opts.clock.pausedAt == null,
      note: null,
      duration: Number.isFinite(video.el.duration) ? video.el.duration : null,
      video: video.el
    }
  }
  if (gifShows && gif) {
    return {
      image: gif.canvas,
      natural: { width: gif.canvas.width, height: gif.canvas.height },
      status: 'loaded',
      moving: opts.play && opts.clock.pausedAt == null,
      note: null,
      duration: gif.delays.reduce((a, b) => a + b, 0) / 1000,
      video: null
    }
  }
  const failedVideo = kind === 'video' && !!video?.failed
  const videoLoading = wantVideo && !video?.failed
  return {
    image: stillImg,
    natural: stillImg ? { width: stillImg.naturalWidth, height: stillImg.naturalHeight } : null,
    status: stillImg ? 'loaded' : videoLoading || gifLoading ? 'loading' : kind === 'video' && !map?.posterPath ? (failedVideo ? 'error' : 'loading') : stillStatus,
    moving: false,
    note: failedVideo ? 'unplayable' : null,
    duration: null,
    video: video?.el ?? null
  }
}
