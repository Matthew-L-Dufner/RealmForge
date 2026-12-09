import { describe, expect, it } from 'vitest'
import { readImageInfo } from '../src/main/services/imageInfo'
import { fakeJpeg, fakePng } from './helpers'

describe('readImageInfo', () => {
  it('reads PNG dimensions', () => {
    expect(readImageInfo(fakePng(1400, 900))).toEqual({ format: 'png', width: 1400, height: 900 })
  })

  it('reads JPEG dimensions', () => {
    expect(readImageInfo(fakeJpeg(640, 480))).toEqual({ format: 'jpg', width: 640, height: 480 })
  })

  it('reads WebP (VP8X) dimensions', () => {
    const buf = Buffer.alloc(30)
    buf.write('RIFF', 0, 'ascii')
    buf.write('WEBP', 8, 'ascii')
    buf.write('VP8X', 12, 'ascii')
    buf.writeUIntLE(2047, 24, 3)
    buf.writeUIntLE(1023, 27, 3)
    expect(readImageInfo(buf)).toEqual({ format: 'webp', width: 2048, height: 1024 })
  })

  it('reads SVG dimensions from width/height or viewBox', () => {
    expect(readImageInfo(Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="800" height="600"></svg>'))).toEqual(
      { format: 'svg', width: 800, height: 600 }
    )
    expect(
      readImageInfo(Buffer.from('<?xml version="1.0"?>\n<svg viewBox="0 0 1200 300" xmlns="http://www.w3.org/2000/svg"/>'))
    ).toEqual({ format: 'svg', width: 1200, height: 300 })
  })

  it('returns null for unknown data', () => {
    expect(readImageInfo(Buffer.from('hello world'))).toBeNull()
  })
})
