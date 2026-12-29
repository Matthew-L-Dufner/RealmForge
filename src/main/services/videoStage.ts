/**
 * Phase 25: map videos found by an import (a folder's file, a single dropped file, a file a bundle
 * names) are too large to pass through the window as data URLs. Main checks each one when it is
 * read (a regular file inside the folder, MP4 or WebM by its header, at most 1 GB), keeps its path
 * under a random token, and the review carries only that token (`image: { video: token }`). The
 * import copies the file from disk then (`applyBundle`). A token the renderer didn't get from Main
 * names nothing. Electron-free, unit-tested.
 */
import { randomUUID } from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import { MAX_MAP_VIDEO_BYTES, readVideoInfo, type VideoInfo } from './videoInfo'

/** VTT exports a map video may come with (same name, same folder): they give it its grid, walls and lights. */
export const VTT_PAIR_EXTENSIONS = ['dd2vtt', 'uvtt', 'df2vtt'] as const

export interface StagedVideo {
  /** Absolute path of the video. */
  file: string
  /** Its VTT export (same name), when there is one. */
  vtt: string | null
  info: VideoInfo
  size: number
}

/** What the review shows of a staged video. */
export interface StagedVideoView {
  token: string
  format: VideoInfo['format']
  width: number | null
  height: number | null
  duration: number | null
  size: number
  vtt: boolean
}

/** Tokens kept (the oldest are forgotten): far more than one import's videos. */
const MAX_STAGED = 500
const TOKEN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/

export class VideoStage {
  private items = new Map<string, StagedVideo>()

  add(v: StagedVideo): string {
    const token = randomUUID()
    this.items.set(token, v)
    while (this.items.size > MAX_STAGED) this.items.delete(this.items.keys().next().value!)
    return token
  }

  get(token: unknown): StagedVideo | null {
    return typeof token === 'string' && TOKEN.test(token) ? (this.items.get(token) ?? null) : null
  }

  clear(): void {
    this.items.clear()
  }
}

/** The app's staged videos (one per Main process). */
export const videoStage = new VideoStage()

const plainFile = (full: string): fs.Stats | null => {
  try {
    const st = fs.lstatSync(full)
    return st.isFile() ? st : null
  } catch {
    return null
  }
}

/** The VTT export next to a video with the same name (`Mill Ford.webm` + `Mill Ford.dd2vtt`), if any. */
export function pairedVtt(videoFile: string): string | null {
  const dir = path.dirname(videoFile)
  const stem = path.basename(videoFile).replace(/\.[^.]+$/, '').toLowerCase()
  let names: string[]
  try {
    names = fs.readdirSync(dir)
  } catch {
    return null
  }
  for (const ext of VTT_PAIR_EXTENSIONS) {
    const name = names.find((n) => n.toLowerCase() === `${stem}.${ext}`)
    if (name && plainFile(path.join(dir, name))) return path.join(dir, name)
  }
  return null
}

/**
 * Checks a map video and stages it. Throws a user-facing error for a file that is too large, isn't
 * a regular file or isn't MP4/WebM by its header.
 */
export function stageVideoFile(file: string, stage: VideoStage = videoStage): StagedVideoView {
  const name = path.basename(file)
  const st = plainFile(file)
  if (!st) throw new Error(`${name} is not a file.`)
  if (st.size > MAX_MAP_VIDEO_BYTES) throw new Error(`${name} is larger than 1 GB: make a shorter loop or a smaller video.`)
  const info = readVideoInfo(file)
  if (!info) throw new Error(`${name} is not an MP4 or WebM video (QuickTime .mov files aren't either: convert it to MP4).`)
  const vtt = pairedVtt(file)
  const token = stage.add({ file, vtt, info, size: st.size })
  return { token, format: info.format, width: info.width, height: info.height, duration: info.duration, size: st.size, vtt: !!vtt }
}
