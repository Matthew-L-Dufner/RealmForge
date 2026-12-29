/**
 * Phase 25: video files served in parts. A map video can be hundreds of MB, so the asset protocol
 * answers the player's `Range` requests by streaming that part from disk instead of reading the file.
 */
import fs from 'node:fs'
import path from 'node:path'
import { Readable } from 'node:stream'

/**
 * Videos and GIFs are read back by the app's own pages (a video map's still frame drawn on a canvas,
 * a GIF's frames decoded from its bytes), which needs a CORS answer. These schemes are only reachable
 * from the app's own windows, which never show other sites.
 */
export const MEDIA_CORS = { 'Access-Control-Allow-Origin': '*' } as const

/** Content types of the video files the app plays. */
export const VIDEO_TYPES: Record<string, string> = { mp4: 'video/mp4', m4v: 'video/mp4', webm: 'video/webm' }

/** The video content type of a path, or null when it isn't one. */
export function videoTypeOf(file: string): string | null {
  return VIDEO_TYPES[path.extname(file).slice(1).toLowerCase()] ?? null
}

/** A `Range: bytes=a-b` request for part of a video (the player seeks and loops with these). */
export function byteRange(header: string | null, size: number): { start: number; end: number } | null {
  const m = header && /^bytes=(\d*)-(\d*)$/.exec(header.trim())
  if (!m || (!m[1] && !m[2]) || size <= 0) return null
  let start = m[1] ? Number(m[1]) : Math.max(0, size - Number(m[2]))
  let end = m[1] && m[2] ? Number(m[2]) : size - 1
  end = Math.min(end, size - 1)
  if (!Number.isFinite(start) || !Number.isFinite(end) || start > end) return null
  start = Math.max(0, start)
  return { start, end }
}

/** A response with the whole video, or the part a `Range` header asks for (206), streamed from disk. */
export function videoFileResponse(file: string, type: string, rangeHeader: string | null): Response {
  const size = fs.statSync(file).size
  const headers: Record<string, string> = {
    'Content-Type': type,
    'X-Content-Type-Options': 'nosniff',
    'Accept-Ranges': 'bytes',
    ...MEDIA_CORS
  }
  const range = byteRange(rangeHeader, size)
  if (rangeHeader && !range) return new Response(null, { status: 416, headers: { ...headers, 'Content-Range': `bytes */${size}` } })
  const start = range?.start ?? 0
  const end = range?.end ?? size - 1
  const body = size === 0 ? null : (Readable.toWeb(fs.createReadStream(file, { start, end })) as ReadableStream<Uint8Array>)
  headers['Content-Length'] = String(size === 0 ? 0 : end - start + 1)
  if (range) headers['Content-Range'] = `bytes ${start}-${end}/${size}`
  return new Response(body, { status: range ? 206 : 200, headers })
}
