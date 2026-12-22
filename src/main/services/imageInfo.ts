/**
 * Dependency-free image header sniffing (PNG, JPEG, WebP, GIF, SVG).
 * Used to record map dimensions at import time without decoding pixels.
 */

export type ImageFormat = 'png' | 'jpg' | 'webp' | 'gif' | 'svg'

export interface ImageInfo {
  format: ImageFormat
  width: number
  height: number
}

export const IMAGE_EXTENSIONS = ['png', 'jpg', 'jpeg', 'webp', 'gif', 'svg'] as const

export function detectImageFormat(buf: Buffer): ImageFormat | null {
  if (buf.length >= 8 && buf.readUInt32BE(0) === 0x89504e47 && buf.readUInt32BE(4) === 0x0d0a1a0a) return 'png'
  if (buf.length >= 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return 'jpg'
  if (buf.length >= 12 && buf.toString('ascii', 0, 4) === 'RIFF' && buf.toString('ascii', 8, 12) === 'WEBP')
    return 'webp'
  if (buf.length >= 6 && buf.toString('ascii', 0, 3) === 'GIF') return 'gif'
  const head = buf.toString('utf8', 0, Math.min(buf.length, 1024)).trimStart()
  if (head.startsWith('<svg') || (head.startsWith('<?xml') && head.includes('<svg'))) return 'svg'
  if (head.startsWith('<!--') && head.includes('<svg')) return 'svg'
  return null
}

export function readImageInfo(buf: Buffer): ImageInfo | null {
  const format = detectImageFormat(buf)
  switch (format) {
    case 'png':
      return { format, width: buf.readUInt32BE(16), height: buf.readUInt32BE(20) }
    case 'gif':
      return { format, width: buf.readUInt16LE(6), height: buf.readUInt16LE(8) }
    case 'jpg':
      return jpegSize(buf)
    case 'webp':
      return webpSize(buf)
    case 'svg':
      return svgSize(buf)
    default:
      return null
  }
}

function jpegSize(buf: Buffer): ImageInfo | null {
  let offset = 2
  while (offset + 9 < buf.length) {
    if (buf[offset] !== 0xff) {
      offset++
      continue
    }
    const marker = buf[offset + 1]!
    // Standalone markers without a length field
    if (marker === 0xd8 || marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) {
      offset += 2
      continue
    }
    const length = buf.readUInt16BE(offset + 2)
    const isSof = marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc
    if (isSof) {
      return { format: 'jpg', height: buf.readUInt16BE(offset + 5), width: buf.readUInt16BE(offset + 7) }
    }
    offset += 2 + length
  }
  return null
}

function webpSize(buf: Buffer): ImageInfo | null {
  const chunk = buf.toString('ascii', 12, 16)
  if (chunk === 'VP8X') {
    const width = 1 + buf.readUIntLE(24, 3)
    const height = 1 + buf.readUIntLE(27, 3)
    return { format: 'webp', width, height }
  }
  if (chunk === 'VP8 ') {
    return { format: 'webp', width: buf.readUInt16LE(26) & 0x3fff, height: buf.readUInt16LE(28) & 0x3fff }
  }
  if (chunk === 'VP8L') {
    const b0 = buf[21]!
    const b1 = buf[22]!
    const b2 = buf[23]!
    const b3 = buf[24]!
    const width = 1 + (((b1 & 0x3f) << 8) | b0)
    const height = 1 + (((b3 & 0x0f) << 10) | (b2 << 2) | ((b1 & 0xc0) >> 6))
    return { format: 'webp', width, height }
  }
  return null
}

function svgSize(buf: Buffer): ImageInfo | null {
  const text = buf.toString('utf8', 0, Math.min(buf.length, 8192))
  const tag = /<svg\b[^>]*>/i.exec(text)?.[0]
  if (!tag) return null
  const attr = (name: string) => new RegExp(`\\b${name}\\s*=\\s*["']([^"']+)["']`, 'i').exec(tag)?.[1]
  const num = (v?: string) => {
    if (!v || v.trim().endsWith('%')) return NaN
    return parseFloat(v)
  }
  let width = num(attr('width'))
  let height = num(attr('height'))
  const viewBox = attr('viewBox')
    ?.split(/[\s,]+/)
    .map(Number)
  if ((!Number.isFinite(width) || !Number.isFinite(height)) && viewBox && viewBox.length === 4) {
    const [, , vw, vh] = viewBox as [number, number, number, number]
    if (!Number.isFinite(width) && !Number.isFinite(height)) {
      width = vw
      height = vh
    } else if (!Number.isFinite(width)) {
      width = (height * vw) / vh
    } else {
      height = (width * vh) / vw
    }
  }
  if (!Number.isFinite(width) || !Number.isFinite(height)) return { format: 'svg', width: 1024, height: 1024 }
  return { format: 'svg', width: Math.round(width), height: Math.round(height) }
}

/** MP4 (an ISO file with an `ftyp` box, not QuickTime) or WebM (EBML with the webm doc type), from a file's first bytes. */
export function detectVideoFormat(head: Buffer): 'mp4' | 'webm' | null {
  if (head.length >= 12 && head.toString('latin1', 4, 8) === 'ftyp') return head.toString('latin1', 8, 12) === 'qt  ' ? null : 'mp4'
  if (head.length >= 4 && head[0] === 0x1a && head[1] === 0x45 && head[2] === 0xdf && head[3] === 0xa3) return head.includes('webm', 0, 'latin1') ? 'webm' : null
  return null
}
