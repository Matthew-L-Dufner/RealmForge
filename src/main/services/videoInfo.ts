/**
 * Phase 25: map videos. Reads an MP4's or WebM's picture size and length from its boxes or elements
 * without loading the whole file (a map video can be hundreds of MB), and counts a GIF's frames.
 * The parsers take buffers and are pure; `readVideoInfo` reads only the parts it needs from disk.
 */
import fs from 'node:fs'
import { detectVideoFormat } from './imageInfo'

export type VideoFormat = 'mp4' | 'webm'

export interface VideoInfo {
  format: VideoFormat
  /** The picture's size in pixels; null when the file doesn't say (the DM's window measures it). */
  width: number | null
  height: number | null
  /** Seconds; null when unknown. */
  duration: number | null
}

/** File names a map video may have. */
export const VIDEO_EXTENSIONS = ['mp4', 'm4v', 'webm'] as const
/** Containers people try that the app's player can't play, with the advice to convert. */
export const UNPLAYABLE_VIDEO_EXTENSIONS = ['avi', 'mkv', 'mov', 'wmv', 'flv', 'mpg', 'mpeg', 'ogv', '3gp', 'm2ts', 'ts'] as const
/** The largest map video. */
export const MAX_MAP_VIDEO_BYTES = 1024 * 1024 * 1024
/** How much of an MP4's `moov` box is read (it lists every frame; a long 4K video's is a few MB). */
const MAX_MOOV_BYTES = 64 * 1024 * 1024
/** How much of a WebM's start is read: its `Tracks` come before the first frames. */
const WEBM_HEAD_BYTES = 4 * 1024 * 1024

export function isVideoExtension(ext: string): boolean {
  return (VIDEO_EXTENSIONS as readonly string[]).includes(ext.toLowerCase().replace(/^\./, ''))
}

export function isUnplayableVideoExtension(ext: string): boolean {
  return (UNPLAYABLE_VIDEO_EXTENSIONS as readonly string[]).includes(ext.toLowerCase().replace(/^\./, ''))
}

/** The message for a video container the app can't play. */
export function unplayableVideoMessage(ext: string): string {
  return `.${ext.toLowerCase().replace(/^\./, '')} videos can't play in RealmForge: convert the file to MP4 (H.264) or WebM, then import that.`
}

/* --------------------------------- MP4 -------------------------------- */

interface Box {
  type: string
  /** Where the box's contents start and end, in the buffer. */
  start: number
  end: number
}

/** The boxes directly inside `buf[from, to)`. */
function boxesIn(buf: Buffer, from: number, to: number): Box[] {
  const out: Box[] = []
  let at = from
  while (at + 8 <= to) {
    let size = buf.readUInt32BE(at)
    const type = buf.toString('latin1', at + 4, at + 8)
    let header = 8
    if (size === 1) {
      if (at + 16 > to) break
      const big = buf.readBigUInt64BE(at + 8)
      if (big > BigInt(to - at)) break
      size = Number(big)
      header = 16
    } else if (size === 0) size = to - at
    if (size < header || at + size > to) break
    out.push({ type, start: at + header, end: at + size })
    at += size
  }
  return out
}

const child = (buf: Buffer, box: Box, type: string) => boxesIn(buf, box.start, box.end).find((b) => b.type === type)

/** Picture size and length from an MP4's `moov` box contents (or a buffer holding the `moov` box itself). */
export function mp4MoovInfo(buf: Buffer): Omit<VideoInfo, 'format'> {
  let moov: Box = { type: 'moov', start: 0, end: buf.length }
  const top = boxesIn(buf, 0, buf.length)
  const asBox = top.length === 1 && top[0]!.type === 'moov' ? top[0]! : null
  if (asBox) moov = asBox
  let duration: number | null = null
  const mvhd = child(buf, moov, 'mvhd')
  if (mvhd && mvhd.end - mvhd.start >= 20) {
    const v = buf[mvhd.start]
    const scale = v === 1 ? buf.readUInt32BE(mvhd.start + 20) : buf.readUInt32BE(mvhd.start + 12)
    const units = v === 1 ? Number(buf.readBigUInt64BE(mvhd.start + 24)) : buf.readUInt32BE(mvhd.start + 16)
    if (scale > 0 && units > 0 && units < 0xffffffff) duration = units / scale
  }
  for (const trak of boxesIn(buf, moov.start, moov.end).filter((b) => b.type === 'trak')) {
    const mdia = child(buf, trak, 'mdia')
    const hdlr = mdia && child(buf, mdia, 'hdlr')
    // hdlr: version/flags (4), pre_defined (4), handler type (4).
    if (!hdlr || hdlr.end - hdlr.start < 12 || buf.toString('latin1', hdlr.start + 8, hdlr.start + 12) !== 'vide') continue
    const tkhd = child(buf, trak, 'tkhd')
    if (!tkhd) continue
    const v = buf[tkhd.start]
    const at = tkhd.start + (v === 1 ? 88 : 76)
    if (at + 8 > tkhd.end) continue
    const width = Math.round(buf.readUInt32BE(at) / 65536)
    const height = Math.round(buf.readUInt32BE(at + 4) / 65536)
    if (width > 0 && height > 0) return { width, height, duration }
  }
  return { width: null, height: null, duration }
}

/* -------------------------------- WebM -------------------------------- */

const EBML_SEGMENT = 0x18538067
const EBML_INFO = 0x1549a966
const EBML_TRACKS = 0x1654ae6b
const EBML_TRACK_ENTRY = 0xae
const EBML_TRACK_TYPE = 0x83
const EBML_VIDEO = 0xe0
const EBML_PIXEL_WIDTH = 0xb0
const EBML_PIXEL_HEIGHT = 0xba
const EBML_DISPLAY_WIDTH = 0x54b0
const EBML_DISPLAY_HEIGHT = 0x54ba
const EBML_TIMECODE_SCALE = 0x2ad7b1
const EBML_DURATION = 0x4489
const EBML_CLUSTER = 0x1f43b675

interface Element {
  id: number
  start: number
  /** The end of its contents (the buffer's end for an element of unknown size). */
  end: number
}

/** A variable-length number at `at`: its length and value (`keepMarker` for element ids). */
function vint(buf: Buffer, at: number, keepMarker: boolean): { length: number; value: number; unknown: boolean } | null {
  const first = buf[at]
  if (first === undefined || first === 0) return null
  let length = 1
  while (length <= 8 && !(first & (0x80 >> (length - 1)))) length++
  if (length > 8 || at + length > buf.length) return null
  let value = keepMarker ? first : first & (0xff >> length)
  let allOnes = value === (0xff >> length)
  for (let i = 1; i < length; i++) {
    const b = buf[at + i]!
    value = value * 256 + b
    if (b !== 0xff) allOnes = false
  }
  return { length, value, unknown: !keepMarker && allOnes }
}

function elementsIn(buf: Buffer, from: number, to: number): Element[] {
  const out: Element[] = []
  let at = from
  while (at < to) {
    const id = vint(buf, at, true)
    if (!id) break
    const size = vint(buf, at + id.length, false)
    if (!size) break
    const start = at + id.length + size.length
    const end = size.unknown ? to : Math.min(to, start + size.value)
    out.push({ id: id.value, start, end })
    // A cluster holds the frames (nothing we need comes after it); an element of unknown size runs to the end.
    if (id.value === EBML_CLUSTER || size.unknown) break
    at = end
  }
  return out
}

const uint = (buf: Buffer, e: Element) => {
  let v = 0
  for (let i = e.start; i < e.end; i++) v = v * 256 + buf[i]!
  return v
}

const float = (buf: Buffer, e: Element) =>
  e.end - e.start === 4 ? buf.readFloatBE(e.start) : e.end - e.start === 8 ? buf.readDoubleBE(e.start) : NaN

/** Picture size and length from the start of a WebM file. */
export function webmHeadInfo(buf: Buffer): Omit<VideoInfo, 'format'> {
  const top = elementsIn(buf, 0, buf.length)
  const segment = top.find((e) => e.id === EBML_SEGMENT)
  const out: Omit<VideoInfo, 'format'> = { width: null, height: null, duration: null }
  if (!segment) return out
  // The segment may be of unknown size: its children run to the end of what was read.
  const parts: Element[] = []
  let at = segment.start
  while (at < buf.length) {
    const id = vint(buf, at, true)
    const size = id && vint(buf, at + id.length, false)
    if (!id || !size) break
    const start = at + id.length + size.length
    const end = size.unknown ? buf.length : Math.min(buf.length, start + size.value)
    if (id.value === EBML_CLUSTER) break
    parts.push({ id: id.value, start, end })
    at = end
  }
  const info = parts.find((e) => e.id === EBML_INFO)
  if (info) {
    const kids = elementsIn(buf, info.start, info.end)
    const scaleEl = kids.find((e) => e.id === EBML_TIMECODE_SCALE)
    const durEl = kids.find((e) => e.id === EBML_DURATION)
    const scale = scaleEl ? uint(buf, scaleEl) : 1_000_000
    const units = durEl ? float(buf, durEl) : NaN
    if (Number.isFinite(units) && units > 0 && scale > 0) out.duration = (units * scale) / 1e9
  }
  const tracks = parts.find((e) => e.id === EBML_TRACKS)
  if (!tracks) return out
  for (const entry of elementsIn(buf, tracks.start, tracks.end).filter((e) => e.id === EBML_TRACK_ENTRY)) {
    const kids = elementsIn(buf, entry.start, entry.end)
    const type = kids.find((e) => e.id === EBML_TRACK_TYPE)
    const video = kids.find((e) => e.id === EBML_VIDEO)
    if (!video || (type && uint(buf, type) !== 1)) continue
    const v = elementsIn(buf, video.start, video.end)
    const pick = (a: number, b: number) => {
      const el = v.find((e) => e.id === a) ?? v.find((e) => e.id === b)
      return el ? uint(buf, el) : 0
    }
    const width = pick(EBML_DISPLAY_WIDTH, EBML_PIXEL_WIDTH)
    const height = pick(EBML_DISPLAY_HEIGHT, EBML_PIXEL_HEIGHT)
    if (width > 0 && height > 0) {
      out.width = width
      out.height = height
      return out
    }
  }
  return out
}

/* --------------------------------- GIF -------------------------------- */

/** How many frames a GIF has, counting up to `stopAt` (2 tells a still GIF from an animated one). */
export function gifFrameCount(buf: Buffer, stopAt = Infinity): number {
  if (buf.length < 13 || buf.toString('ascii', 0, 3) !== 'GIF') return 0
  let at = 13
  const packed = buf[10]!
  if (packed & 0x80) at += 3 * (1 << ((packed & 0x07) + 1))
  let frames = 0
  const skipSubBlocks = () => {
    while (at < buf.length) {
      const n = buf[at]!
      at += 1
      if (n === 0) return
      at += n
    }
  }
  while (at < buf.length) {
    const block = buf[at]!
    if (block === 0x3b) break
    if (block === 0x21) {
      at += 2
      skipSubBlocks()
    } else if (block === 0x2c) {
      if (at + 10 > buf.length) break
      const local = buf[at + 9]!
      at += 10
      if (local & 0x80) at += 3 * (1 << ((local & 0x07) + 1))
      at += 1 // LZW minimum code size
      skipSubBlocks()
      frames++
      if (frames >= stopAt) break
    } else break
  }
  return frames
}

/* -------------------------------- Files ------------------------------- */

function readAt(fd: number, position: number, length: number): Buffer {
  const buf = Buffer.alloc(length)
  let read = 0
  while (read < length) {
    const n = fs.readSync(fd, buf, read, length - read, position + read)
    if (n === 0) break
    read += n
  }
  return read === length ? buf : buf.subarray(0, read)
}

/**
 * The format, size and length of a video file, reading only its header and the box or elements that
 * describe it. Null when it isn't an MP4 or WebM (QuickTime files are refused like handout clips).
 */
export function readVideoInfo(file: string): VideoInfo | null {
  const fd = fs.openSync(file, 'r')
  try {
    const size = fs.fstatSync(fd).size
    const head = readAt(fd, 0, Math.min(size, 64 * 1024))
    const format = detectVideoFormat(head)
    if (!format) return null
    if (format === 'webm') return { format, ...webmHeadInfo(readAt(fd, 0, Math.min(size, WEBM_HEAD_BYTES))) }
    // MP4: walk the top-level boxes from disk until `moov` (it may come after the frames).
    let at = 0
    while (at + 8 <= size) {
      const h = readAt(fd, at, 16)
      let boxSize = h.readUInt32BE(0)
      const type = h.toString('latin1', 4, 8)
      let header = 8
      if (boxSize === 1 && h.length >= 16) {
        boxSize = Number(h.readBigUInt64BE(8))
        header = 16
      } else if (boxSize === 0) boxSize = size - at
      if (boxSize < header) break
      if (type === 'moov') {
        const length = Math.min(boxSize - header, MAX_MOOV_BYTES)
        return { format, ...mp4MoovInfo(readAt(fd, at + header, length)) }
      }
      at += boxSize
    }
    return { format, width: null, height: null, duration: null }
  } finally {
    fs.closeSync(fd)
  }
}
