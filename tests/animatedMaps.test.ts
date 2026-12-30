import fs from 'node:fs'
import path from 'node:path'
import Database from 'better-sqlite3'
import { drizzle } from 'drizzle-orm/better-sqlite3'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import type { WorldDb } from '../src/main/db/client'
import { bundledMigrations, runMigrations } from '../src/main/db/migrate'
import * as repo from '../src/main/db/repo'
import * as schema from '../src/main/db/schema'
import { pngFromDataUrl } from '../src/main/ipc/maps'
import { byteRange, videoFileResponse, videoTypeOf } from '../src/main/services/assetRange'
import { importMapFiles, pairVideosWithVtts } from '../src/main/services/mapImporter'
import { gifFrameCount, mp4MoovInfo, readVideoInfo, webmHeadInfo } from '../src/main/services/videoInfo'
import { parseVttFor } from '../src/main/services/vttParser'
import { applyBundle } from '../src/main/services/bundleImporter'
import { resolveBundleImages } from '../src/main/services/bundleImages'
import { readFolderFile, readImportFile, scanImportFolder } from '../src/main/services/importFiles'
import { stageVideoFile, VideoStage } from '../src/main/services/videoStage'
import { emptyBundle, normalizeBundle, VIDEO_TOKEN } from '../src/shared/importBundle'
import { guessImageKind, videoReview } from '../src/renderer/lib/folderImport'
import { kindOptions } from '../src/renderer/lib/importReview'
import { crc32, fitsInZip, tooLargeForZip, writeZip, ZipFile } from '../src/main/services/zip'
import { openDatabase } from '../src/main/db/client'
import { BackupManager } from '../src/main/services/backupManager'
import { readWorldManifest, restoreWorldFile } from '../src/main/services/worldPackage'
import {
  gifDelay,
  gifFrameAt,
  loopDistance,
  loopPosition,
  mediaOf,
  needsSeek,
  pauseClock,
  PLAYING,
  posterSize,
  posterTime,
  resumeClock,
  stillPath
} from '../src/renderer/lib/mapMedia'
import { buildPlayerFrame, DEFAULT_PLAYER_SETTINGS, type FrameInputs } from '../src/renderer/lib/playerFrame'
import { buildSharedViews } from '../src/renderer/lib/sharedViews'
import {
  ASSET_MAX_BYTES,
  frameAssetPaths,
  isSharedView,
  sharedAssetPaths,
  sharedWithStills,
  withRemoteStills
} from '../src/shared/gameProtocol'
import type { PlayerFrame } from '../src/shared/playerView'
import type { MapRecord } from '../src/shared/domain'
import { fakePng, makeTempDir, removeDir } from './helpers'

/* ------------------------- synthetic video files ------------------------- */

const u32 = (n: number) => {
  const b = Buffer.alloc(4)
  b.writeUInt32BE(n >>> 0)
  return b
}
const box = (type: string, ...parts: Buffer[]) => {
  const body = Buffer.concat(parts)
  return Buffer.concat([u32(body.length + 8), Buffer.from(type, 'latin1'), body])
}
const mvhd = (timescale: number, duration: number) => box('mvhd', Buffer.alloc(12), u32(timescale), u32(duration), Buffer.alloc(80))
const tkhd = (w: number, h: number) => box('tkhd', Buffer.alloc(76), u32(w * 65536), u32(h * 65536))
const hdlr = (type: string) => box('hdlr', Buffer.alloc(8), Buffer.from(type, 'latin1'), Buffer.alloc(13))
const trak = (handler: string, w: number, h: number) => box('trak', tkhd(w, h), box('mdia', hdlr(handler)))
const ftyp = (brand = 'isom') => box('ftyp', Buffer.from(brand, 'latin1'), u32(512), Buffer.from('isomiso2mp41', 'latin1'))

/** An MP4 with its `moov` after the frames (`mdat`), as most encoders write it. */
function fakeMp4(w: number, h: number, seconds: number, brand = 'isom'): Buffer {
  return Buffer.concat([
    ftyp(brand),
    box('mdat', Buffer.alloc(100_000, 7)),
    box('moov', mvhd(1000, seconds * 1000), trak('soun', 0, 0), trak('vide', w, h))
  ])
}

/** An EBML element with an 8-byte size (or unknown size). */
const el = (id: number[], data: Buffer | null) => {
  const size = Buffer.alloc(8)
  size[0] = 0x01
  if (data) size.writeUIntBE(data.length, 2, 6)
  else size.fill(0xff, 1)
  return Buffer.concat([Buffer.from(id), size, data ?? Buffer.alloc(0)])
}
const uintEl = (id: number[], v: number, bytes = 2) => {
  const b = Buffer.alloc(bytes)
  b.writeUIntBE(v, 0, bytes)
  return el(id, b)
}

function fakeWebm(w: number, h: number, durationMs: number, display?: { w: number; h: number }): Buffer {
  const dur = Buffer.alloc(8)
  dur.writeDoubleBE(durationMs)
  const video = Buffer.concat([
    uintEl([0xb0], w),
    uintEl([0xba], h),
    ...(display ? [uintEl([0x54, 0xb0], display.w), uintEl([0x54, 0xba], display.h)] : [])
  ])
  return Buffer.concat([
    el([0x1a, 0x45, 0xdf, 0xa3], el([0x42, 0x82], Buffer.from('webm'))),
    el([0x18, 0x53, 0x80, 0x67], null),
    el([0x15, 0x49, 0xa9, 0x66], Buffer.concat([uintEl([0x2a, 0xd7, 0xb1], 1_000_000, 3), el([0x44, 0x89], dur)])),
    el(
      [0x16, 0x54, 0xae, 0x6b],
      Buffer.concat([
        el([0xae], Buffer.concat([uintEl([0x83], 2, 1)])),
        el([0xae], Buffer.concat([uintEl([0x83], 1, 1), el([0xe0], video)]))
      ])
    ),
    el([0x1f, 0x43, 0xb6, 0x75], Buffer.alloc(5000, 3))
  ])
}

/** A GIF with `frames` frames, each with a graphic control block (delay) and one tiny image. */
function fakeGif(frames: number, w = 40, h = 30): Buffer {
  const head = Buffer.alloc(13)
  head.write('GIF89a', 0, 'ascii')
  head.writeUInt16LE(w, 6)
  head.writeUInt16LE(h, 8)
  head[10] = 0x80
  const parts = [head, Buffer.alloc(6)]
  for (let i = 0; i < frames; i++) {
    parts.push(Buffer.from([0x21, 0xf9, 0x04, 0x00, 0x0a, 0x00, 0x00, 0x00]))
    const desc = Buffer.alloc(10)
    desc[0] = 0x2c
    desc.writeUInt16LE(w, 5)
    desc.writeUInt16LE(h, 7)
    parts.push(desc, Buffer.from([0x02, 0x02, 0x4c, 0x01, 0x00]))
  }
  parts.push(Buffer.from([0x3b]))
  return Buffer.concat(parts)
}

describe('video info', () => {
  it('reads an MP4’s picture size and length from its moov box', () => {
    expect(mp4MoovInfo(box('moov', mvhd(600, 6000), trak('vide', 1920, 1080)))).toEqual({ width: 1920, height: 1080, duration: 10 })
    // The audio track is skipped; a moov with no video track gives no size.
    expect(mp4MoovInfo(box('moov', mvhd(1000, 2500), trak('soun', 0, 0)))).toEqual({ width: null, height: null, duration: 2.5 })
  })

  it('reads a WebM’s size and length from its head, preferring the display size', () => {
    expect(webmHeadInfo(fakeWebm(1280, 720, 12500))).toEqual({ width: 1280, height: 720, duration: 12.5 })
    expect(webmHeadInfo(fakeWebm(1280, 720, 4000, { w: 1600, h: 900 }))).toMatchObject({ width: 1600, height: 900 })
    expect(webmHeadInfo(Buffer.from('not a webm'))).toEqual({ width: null, height: null, duration: null })
  })

  it('reads files from disk: moov after the frames, WebM, QuickTime refused', () => {
    const dir = makeTempDir()
    try {
      const mp4 = path.join(dir, 'tavern.mp4')
      fs.writeFileSync(mp4, fakeMp4(2560, 1440, 30))
      expect(readVideoInfo(mp4)).toEqual({ format: 'mp4', width: 2560, height: 1440, duration: 30 })
      const webm = path.join(dir, 'river.webm')
      fs.writeFileSync(webm, fakeWebm(800, 600, 9000))
      expect(readVideoInfo(webm)).toEqual({ format: 'webm', width: 800, height: 600, duration: 9 })
      const mov = path.join(dir, 'clip.mp4')
      fs.writeFileSync(mov, fakeMp4(100, 100, 1, 'qt  '))
      expect(readVideoInfo(mov)).toBeNull()
      const junk = path.join(dir, 'junk.mp4')
      fs.writeFileSync(junk, Buffer.from('hello'))
      expect(readVideoInfo(junk)).toBeNull()
    } finally {
      removeDir(dir)
    }
  })

  it('counts a GIF’s frames', () => {
    expect(gifFrameCount(fakeGif(1))).toBe(1)
    expect(gifFrameCount(fakeGif(5))).toBe(5)
    expect(gifFrameCount(fakeGif(5), 2)).toBe(2)
    expect(gifFrameCount(fakePng(10, 10))).toBe(0)
  })
})

/* ------------------------------- importing ------------------------------- */

describe('importing animated maps', () => {
  let sqlite: Database.Database
  let db: WorldDb
  let dir: string
  let src: string

  beforeEach(() => {
    sqlite = new Database(':memory:')
    sqlite.pragma('foreign_keys = ON')
    runMigrations(sqlite)
    db = drizzle(sqlite, { schema })
    repo.ensureWorldRow(db, 'Valdorn')
    dir = makeTempDir()
    src = makeTempDir()
  })
  afterEach(() => {
    sqlite.close()
    removeDir(dir)
    removeDir(src)
  })

  const write = (name: string, data: Buffer | string) => {
    const file = path.join(src, name)
    fs.writeFileSync(file, data)
    return file
  }

  it('upgrades a database from migration 0021: maps are still pictures', () => {
    const old = new Database(':memory:')
    old.pragma('foreign_keys = ON')
    const all = bundledMigrations()
    runMigrations(old, all.slice(0, 22))
    old.exec(`
      INSERT INTO worlds (id, name) VALUES ('w', 'W');
      INSERT INTO maps (id, world_id, name, kind, image_path, width, height) VALUES ('m', 'w', 'Mill', 'image', 'maps/a.png', 10, 10);
    `)
    expect(runMigrations(old, all)).toEqual(['0022_map_media', '0023_wall_vision'])
    expect(repo.getMap(drizzle(old, { schema }), 'm')).toMatchObject({ media: null, posterPath: null })
    old.close()
  })

  it('imports MP4 and WebM videos as video maps, copied as they are', () => {
    const mp4 = write('Tavern.mp4', fakeMp4(1920, 1080, 20))
    const webm = write('River.WEBM', fakeWebm(1280, 720, 8000))
    const res = importMapFiles(dir, db, [mp4, webm])
    expect(res.errors).toEqual([])
    const [tavern, river] = res.imported
    expect(tavern).toMatchObject({ name: 'Tavern', kind: 'image', media: 'video', width: 1920, height: 1080, posterPath: null, gridVisible: false })
    expect(tavern!.imagePath).toMatch(/^maps\/.+\.mp4$/)
    expect(river).toMatchObject({ name: 'River', media: 'video', width: 1280, height: 720 })
    expect(river!.imagePath).toMatch(/\.webm$/)
    expect(fs.readFileSync(path.join(dir, ...tavern!.imagePath.split('/')))).toEqual(fs.readFileSync(mp4))
  })

  it('a video that doesn’t state its size starts at 1920×1080', () => {
    const file = write('Fog.mp4', Buffer.concat([ftyp(), box('mdat', Buffer.alloc(10))]))
    expect(importMapFiles(dir, db, [file]).imported[0]).toMatchObject({ media: 'video', width: 1920, height: 1080 })
  })

  it('refuses AVI, MKV and QuickTime files with the advice to convert', () => {
    const avi = write('Cave.avi', 'RIFF....AVI ')
    const mkv = write('Cave.mkv', 'x')
    const mov = write('Cave.mp4', fakeMp4(10, 10, 1, 'qt  '))
    const res = importMapFiles(dir, db, [avi, mkv, mov])
    expect(res.imported).toEqual([])
    expect(res.errors.map((e) => e.message)).toEqual([
      expect.stringMatching(/\.avi videos can't play.*MP4 \(H\.264\) or WebM/),
      expect.stringMatching(/\.mkv videos/),
      expect.stringMatching(/QuickTime/)
    ])
  })

  it('refuses a video over 1 GB without reading it', () => {
    const big = path.join(src, 'Huge.mp4')
    fs.writeFileSync(big, ftyp())
    fs.truncateSync(big, 1024 * 1024 * 1024 + 1)
    expect(importMapFiles(dir, db, [big]).errors[0]!.message).toMatch(/larger than 1 GB/)
  })

  it('marks animated GIFs; a GIF with one frame stays a still picture', () => {
    const anim = write('Torch.gif', fakeGif(3))
    const still = write('Sign.gif', fakeGif(1))
    const [a, b] = importMapFiles(dir, db, [anim, still]).imported
    expect(a).toMatchObject({ media: 'gif', width: 40, height: 30 })
    expect(b).toMatchObject({ media: null })
  })

  it('a VTT named like a video gives that map its grid, walls and lights', () => {
    const vtt = {
      format: 0.3,
      resolution: { map_origin: { x: 0, y: 0 }, map_size: { x: 16, y: 9 }, pixels_per_grid: 50 },
      line_of_sight: [[{ x: 0, y: 0 }, { x: 16, y: 0 }]],
      lights: [{ position: { x: 8, y: 4.5 }, range: 4, intensity: 1, color: 'ffffffff', shadows: true }],
      image: fakePng(800, 450).toString('base64')
    }
    const video = write('Crypt.webm', fakeWebm(1920, 1080, 10000))
    const pair = write('crypt.dd2vtt', JSON.stringify(vtt))
    const plain = write('Hall.mp4', fakeMp4(640, 360, 5))
    expect([...pairVideosWithVtts([video, pair, plain]).entries()]).toEqual([[video, pair]])
    const res = importMapFiles(dir, db, [video, pair, plain])
    expect(res.errors).toEqual([])
    expect(res.imported).toHaveLength(2)
    const crypt = res.imported.find((m) => m.name === 'Crypt')!
    // 16 cells across 1920 px: 120 px a cell; the VTT's own picture is not imported.
    expect(crypt).toMatchObject({ kind: 'vtt', media: 'video', width: 1920, height: 1080, gridSize: 120, gridVisible: true })
    expect(crypt.vtt!.walls[0]!.points).toEqual([0, 0, 1920, 0])
    expect(crypt.vtt!.lights[0]).toMatchObject({ position: { x: 960, y: 540 }, range: 480 })
    expect(fs.readdirSync(path.join(dir, 'maps')).filter((f) => f.endsWith('.png'))).toEqual([])
  })

  it('a VTT with no map size is scaled by its own picture', () => {
    const fitted = parseVttFor(
      JSON.stringify({ resolution: { pixels_per_grid: 100 }, line_of_sight: [[{ x: 1, y: 1 }, { x: 2, y: 1 }]], image: fakePng(1000, 500).toString('base64') }),
      { width: 2000, height: 1000 }
    )
    expect(fitted.gridSize).toBe(200)
    expect(fitted.data.walls[0]!.points).toEqual([200, 200, 400, 200])
    // Without a picture or a size, cells are pixels_per_grid apart.
    expect(parseVttFor(JSON.stringify({ resolution: { pixels_per_grid: 70 } }), { width: 700, height: 700 }).gridSize).toBe(70)
  })

  it('a still frame keeps the map as it was, or rescales it to the decoder’s size', () => {
    const video = write('Docks.mp4', Buffer.concat([ftyp(), box('mdat', Buffer.alloc(10))]))
    const docks = importMapFiles(dir, db, [video]).imported[0]!
    const pier = repo.insertMap(db, {
      name: 'Pier', parentMapId: docks.id, kind: 'image', imagePath: 'maps/pier.png', width: 100, height: 100, gridType: 'square',
      gridVisible: false, gridSize: 70, gridOffsetX: 0, gridOffsetY: 0, gridColor: '#fff', gridOpacity: 0.25, distancePerCell: 5, distanceUnit: 'ft', vtt: null
    })
    repo.updateMap(db, pier.id, { footprint: { x: 960, y: 540, width: 192, height: 108 } })
    repo.updateMap(db, docks.id, { gridSize: 96, gridOffsetX: 10, gridOffsetY: 20 })
    const pin = repo.createPin(db, { mapId: docks.id, x: 1920, y: 1080, title: 'Gate', category: 'location', description: '', playerVisible: false, campaignId: null })

    expect(repo.setMapPoster(db, docks.id, 'maps/a.png', { width: 1920, height: 1080 })).toMatchObject({ posterPath: 'maps/a.png', width: 1920, gridSize: 96 })
    const after = repo.setMapPoster(db, docks.id, 'maps/b.png', { width: 960, height: 540 })
    expect(after).toMatchObject({ posterPath: 'maps/b.png', width: 960, height: 540, gridSize: 48, gridOffsetX: 5, gridOffsetY: 10 })
    expect(repo.getMap(db, pier.id)!.footprint).toEqual({ x: 480, y: 270, width: 96, height: 54 })
    expect(repo.listPins(db, docks.id, null).find((p) => p.id === pin.id)).toMatchObject({ x: 960, y: 540 })
    // Nonsense sizes are ignored.
    expect(repo.setMapPoster(db, docks.id, 'maps/c.png', { width: 0, height: 10 })).toMatchObject({ width: 960, posterPath: 'maps/c.png' })
  })

  it('a still frame must be a PNG', () => {
    expect(pngFromDataUrl(`data:image/png;base64,${fakePng(4, 4).toString('base64')}`).length).toBeGreaterThan(8)
    expect(() => pngFromDataUrl('data:image/jpeg;base64,AAAA')).toThrow(/PNG/)
    expect(() => pngFromDataUrl(`data:image/png;base64,${Buffer.from('<svg/>').toString('base64')}`)).toThrow(/PNG/)
    expect(() => pngFromDataUrl(42)).toThrow(/PNG/)
  })
})

/* ------------------------------ serving parts ----------------------------- */

describe('video files served in parts', () => {
  it('reads Range headers', () => {
    expect(byteRange('bytes=0-99', 1000)).toEqual({ start: 0, end: 99 })
    expect(byteRange('bytes=900-', 1000)).toEqual({ start: 900, end: 999 })
    expect(byteRange('bytes=-100', 1000)).toEqual({ start: 900, end: 999 })
    expect(byteRange('bytes=0-5000', 1000)).toEqual({ start: 0, end: 999 })
    expect(byteRange('bytes=2000-', 1000)).toBeNull()
    expect(byteRange('items=0-1', 1000)).toBeNull()
    expect(videoTypeOf('maps/a.M4V')).toBe('video/mp4')
    expect(videoTypeOf('maps/a.webm')).toBe('video/webm')
    expect(videoTypeOf('maps/a.png')).toBeNull()
  })

  it('streams the whole file or the part asked for', async () => {
    const dir = makeTempDir()
    try {
      const file = path.join(dir, 'a.webm')
      const data = Buffer.from(Array.from({ length: 5000 }, (_, i) => i % 251))
      fs.writeFileSync(file, data)
      const whole = videoFileResponse(file, 'video/webm', null)
      expect(whole.status).toBe(200)
      expect(whole.headers.get('accept-ranges')).toBe('bytes')
      expect(Buffer.from(await whole.arrayBuffer())).toEqual(data)
      const part = videoFileResponse(file, 'video/webm', 'bytes=1000-1999')
      expect(part.status).toBe(206)
      expect(part.headers.get('content-range')).toBe('bytes 1000-1999/5000')
      expect(part.headers.get('content-length')).toBe('1000')
      expect(Buffer.from(await part.arrayBuffer())).toEqual(data.subarray(1000, 2000))
      expect(videoFileResponse(file, 'video/webm', 'bytes=9000-').status).toBe(416)
    } finally {
      removeDir(dir)
    }
  })
})

/* ------------------------------ ZIP in parts ------------------------------ */

describe('large files in ZIP archives', () => {
  it('continues a CRC across parts', () => {
    const data = Buffer.from('a map video, in several parts')
    expect(crc32(data.subarray(10), crc32(data.subarray(0, 10)))).toBe(crc32(data))
  })

  it('stores files in parts and extracts them checked', () => {
    const dir = makeTempDir()
    try {
      const big = path.join(dir, 'big.webm')
      // Larger than one part (4 MB), so the copy loops.
      const data = Buffer.alloc(9 * 1024 * 1024 + 123)
      for (let i = 0; i < data.length; i += 4096) data[i] = (i / 4096) % 256
      fs.writeFileSync(big, data)
      const zipFile = path.join(dir, 'a.zip')
      writeZip(zipFile, [
        { name: 'note.json', data: Buffer.from('{"a":1}') },
        { name: 'files/maps/big.webm', file: big, store: true }
      ])
      const zip = ZipFile.open(zipFile)
      try {
        const out = path.join(dir, 'out.webm')
        expect(zip.extractTo('files/maps/big.webm', out)).toBe(true)
        expect(fs.readFileSync(out).equals(data)).toBe(true)
        expect(zip.extractTo('files/maps/missing.webm', out)).toBe(false)
        expect(zip.read('note.json')!.toString()).toBe('{"a":1}')
      } finally {
        zip.close()
      }
      // A damaged entry leaves no file behind.
      const raw = fs.readFileSync(zipFile)
      const at = raw.indexOf(Buffer.from('files/maps/big.webm')) + 'files/maps/big.webm'.length + 5000
      raw[at] = raw[at]! ^ 0xff
      fs.writeFileSync(zipFile, raw)
      const bad = ZipFile.open(zipFile)
      const out = path.join(dir, 'bad.webm')
      try {
        expect(() => bad.extractTo('files/maps/big.webm', out)).toThrow(/checksum/)
        expect(fs.existsSync(out)).toBe(false)
      } finally {
        bad.close()
      }
    } finally {
      removeDir(dir)
    }
  })
})

/* ----------------------------- playing in step ----------------------------- */

describe('map media helpers', () => {
  const still = { media: null, imagePath: 'maps/a.png', posterPath: null }
  const video = { media: 'video' as const, imagePath: 'maps/a.webm', posterPath: 'maps/p.png' }

  it('tells moving maps from stills and picks their still frame', () => {
    expect(mediaOf(still)).toBeNull()
    expect(mediaOf(video)).toBe('video')
    // GIF maps imported before animated maps are tried as animations.
    expect(mediaOf({ media: null, imagePath: 'maps/old.GIF' })).toBe('gif')
    expect(stillPath(video)).toBe('maps/p.png')
    expect(stillPath({ ...video, posterPath: null })).toBeNull()
    expect(stillPath({ media: 'gif', imagePath: 'maps/t.gif', posterPath: null })).toBe('maps/t.gif')
    expect(stillPath(still)).toBe('maps/a.png')
  })

  it('every window finds the same spot in the loop from the wall clock', () => {
    expect(loopPosition(PLAYING, 25_500, 10)).toBeCloseTo(5.5)
    expect(loopPosition({ epoch: 20_000, pausedAt: null }, 25_500, 10)).toBeCloseTo(5.5)
    expect(loopPosition(PLAYING, 1000, 0)).toBe(0)
    expect(loopPosition(PLAYING, 1000, Number.NaN)).toBe(0)
  })

  it('pauses where it is and plays on from there', () => {
    const paused = pauseClock(PLAYING, 12_300)
    expect(paused).toEqual({ epoch: 0, pausedAt: 12_300 })
    expect(pauseClock(paused, 99_000)).toBe(paused)
    expect(loopPosition(paused, 50_000, 10)).toBeCloseTo(2.3)
    const playing = resumeClock(paused, 60_000)
    expect(playing).toEqual({ epoch: 47_700, pausedAt: null })
    expect(loopPosition(playing, 60_000, 10)).toBeCloseTo(2.3)
    expect(resumeClock(playing, 70_000)).toBe(playing)
  })

  it('seeks only when a window drifts, counting across the loop’s end', () => {
    expect(loopDistance(0.1, 9.9, 10)).toBeCloseTo(0.2)
    expect(needsSeek(3, 3.2, 10)).toBe(false)
    expect(needsSeek(3, 3.4, 10)).toBe(true)
    expect(needsSeek(9.95, 0.05, 10)).toBe(false)
    // A paused picture is held to the frame, also across the loop's end.
    expect(needsSeek(0, 3.78, 4, true)).toBe(true)
    expect(needsSeek(3.78, 3.8, 4, true)).toBe(false)
  })

  it('finds a GIF’s frame from its delays, tiny delays shown at 100 ms', () => {
    expect(gifDelay(0)).toBe(100)
    expect(gifDelay(10)).toBe(100)
    expect(gifDelay(null)).toBe(100)
    expect(gifDelay(40)).toBe(40)
    const delays = [50, 0, 150]
    expect(gifFrameAt(delays, 0)).toEqual({ index: 0, nextIn: 50 })
    expect(gifFrameAt(delays, 60)).toEqual({ index: 1, nextIn: 90 })
    expect(gifFrameAt(delays, 160)).toEqual({ index: 2, nextIn: 140 })
    // 300 ms a loop.
    expect(gifFrameAt(delays, 310).index).toBe(0)
    expect(gifFrameAt([], 500)).toEqual({ index: 0, nextIn: 100 })
  })

  it('takes the still frame a second in, no larger than 3072 px', () => {
    expect(posterTime(30)).toBe(1)
    expect(posterTime(1)).toBe(0.5)
    expect(posterTime(Number.NaN)).toBe(0)
    expect(posterSize(1920, 1080)).toEqual({ width: 1920, height: 1080 })
    expect(posterSize(7680, 4320)).toEqual({ width: 3072, height: 1728 })
    expect(posterSize(0, 10)).toEqual({ width: 0, height: 0 })
  })
})

/* ------------------------- Player View and players ------------------------- */

describe('moving maps for the players', () => {
  const videoMap = {
    id: 'm1', name: 'River', imagePath: 'maps/river.webm', posterPath: 'maps/river-still.png', media: 'video',
    width: 1920, height: 1080, gridType: 'square', gridVisible: false, gridSize: 96, gridOffsetX: 0, gridOffsetY: 0,
    gridColor: '#fff', gridOpacity: 0.3, notes: 'DM only: the ford is trapped'
  } as unknown as MapRecord
  const inputs = (over: Partial<FrameInputs> = {}): FrameInputs => ({
    settings: DEFAULT_PLAYER_SETTINGS, activeMapId: 'm1', maps: [videoMap], pins: [], mapStates: {}, dmViews: {},
    handouts: [], encounters: [], party: [], campaign: null, ...over
  })
  const mapScene = (f: PlayerFrame) => {
    if (f.scene.kind !== 'map') throw new Error('not a map')
    return f.scene
  }

  it('sends how the map plays, its still frame and the DM’s pause, nothing else of the map', () => {
    const playing = mapScene(buildPlayerFrame(inputs()))
    expect(playing.media).toEqual({ kind: 'video', epoch: 0, pausedAt: null, still: false })
    expect(playing.posterPath).toBe('maps/river-still.png')
    expect(JSON.stringify(playing)).not.toContain('trapped')
    const paused = mapScene(buildPlayerFrame(inputs({ mediaClocks: { m1: { epoch: 0, pausedAt: 4200 } } })))
    expect(paused.media?.pausedAt).toBe(4200)
    const off = mapScene(buildPlayerFrame(inputs({ settings: { ...DEFAULT_PLAYER_SETTINGS, animateMaps: false } })))
    expect(off.media?.still).toBe(true)
    const still = mapScene(buildPlayerFrame(inputs({ maps: [{ ...videoMap, media: null, imagePath: 'maps/k.png', posterPath: null }] })))
    expect(still.media).toBeNull()
    const gif = mapScene(buildPlayerFrame(inputs({ maps: [{ ...videoMap, media: 'gif', imagePath: 'maps/t.gif', posterPath: null }] })))
    expect(gif.media?.kind).toBe('gif')
    expect(gif.posterPath).toBeNull()
  })

  it('a joined game fetches the video and its still, or only the still for a large video', () => {
    const frame = buildPlayerFrame(inputs())
    expect(frameAssetPaths(frame).sort()).toEqual(['maps/river-still.png', 'maps/river.webm'])
    const small = withRemoteStills(frame, () => 5_000_000)
    expect(small).toBe(frame)
    const big = withRemoteStills(frame, () => ASSET_MAX_BYTES + 1)
    expect(mapScene(big).media).toMatchObject({ still: true, tooBig: true })
    expect(frameAssetPaths(big)).toEqual(['maps/river-still.png'])
    // A file that can't be found is never offered as a video.
    expect(mapScene(withRemoteStills(frame, () => null)).media?.still).toBe(true)
    // The table's own still setting stays as it is.
    const off = buildPlayerFrame(inputs({ settings: { ...DEFAULT_PLAYER_SETTINGS, animateMaps: false } }))
    expect(withRemoteStills(off, () => ASSET_MAX_BYTES + 1)).toBe(off)
  })

  it('a shared video map is its still frame plus the video when it can be sent', () => {
    const views = buildSharedViews({
      refs: [{ id: 's1', kind: 'map', refId: 'm1', characterId: null, at: 0 }],
      maps: [videoMap], handouts: [], wiki: [], shopStates: {}
    })
    expect(views[0]).toMatchObject({ kind: 'map', imagePath: 'maps/river-still.png', videoPath: 'maps/river.webm' })
    expect(isSharedView(views[0])).toBe(true)
    expect(sharedAssetPaths(views).sort()).toEqual(['maps/river-still.png', 'maps/river.webm'])
    const big = sharedWithStills(views, () => ASSET_MAX_BYTES + 1)
    expect(big[0]).toMatchObject({ imagePath: 'maps/river-still.png', videoPath: null })
    expect(sharedAssetPaths(big)).toEqual(['maps/river-still.png'])
    // Before its still frame is made, a video map isn't shared as a broken picture.
    const noStill = buildSharedViews({
      refs: [{ id: 's1', kind: 'map', refId: 'm1', characterId: null, at: 0 }],
      maps: [{ ...videoMap, posterPath: null }], handouts: [], wiki: [], shopStates: {}
    })
    expect(noStill).toEqual([])
  })
})

/* ------------------------ videos in the import review ----------------------- */

describe('map videos in folder and bundle imports', () => {
  let sqlite: Database.Database
  let db: WorldDb
  let world: string
  let folder: string
  const stage = new VideoStage()

  beforeEach(() => {
    sqlite = new Database(':memory:')
    sqlite.pragma('foreign_keys = ON')
    runMigrations(sqlite)
    db = drizzle(sqlite, { schema })
    repo.ensureWorldRow(db, 'Valdorn')
    world = makeTempDir()
    folder = makeTempDir()
  })
  afterEach(() => {
    sqlite.close()
    removeDir(world)
    removeDir(folder)
  })
  const put = (rel: string, data: Buffer | string) => {
    const file = path.join(folder, ...rel.split('/'))
    fs.mkdirSync(path.dirname(file), { recursive: true })
    fs.writeFileSync(file, data)
    return file
  }
  const vttFor16x9 = JSON.stringify({
    format: 0.3,
    resolution: { map_origin: { x: 0, y: 0 }, map_size: { x: 16, y: 9 }, pixels_per_grid: 50 },
    line_of_sight: [[{ x: 0, y: 0 }, { x: 16, y: 0 }]],
    lights: [],
    image: fakePng(800, 450).toString('base64')
  })

  it('a folder lists its videos without reading them; their VTT files and unplayable videos are noted', () => {
    put('Maps/Mill Ford.webm', fakeWebm(1920, 1080, 8000))
    put('Maps/mill ford.dd2vtt', vttFor16x9)
    put('Maps/Lone.dd2vtt', vttFor16x9)
    put('Maps/Docks.avi', 'RIFF....AVI ')
    put('Maps/Docks.mov', Buffer.concat([u32(20), Buffer.from('ftypqt  ', 'latin1'), Buffer.alloc(8)]))
    put('Notes.md', '# Notes')
    const scan = scanImportFolder(folder)
    expect(scan.files).toEqual([{ path: 'Maps/Mill Ford.webm', type: 'video', size: expect.any(Number) }])
    const reason = (p: string) => scan.skipped.find((s) => s.path === p)?.reason ?? ''
    expect(reason('Maps/mill ford.dd2vtt')).toContain('Gives the video Mill Ford.webm its grid')
    expect(reason('Maps/Lone.dd2vtt')).toContain('drop it on the Maps page')
    expect(reason('Maps/Docks.avi')).toContain('convert the file to MP4')
    expect(reason('Maps/Docks.mov')).toContain('convert the file to MP4')
  })

  it('reading a folder video stages it: the window gets a token and what the review shows', () => {
    put('Maps/Mill Ford.webm', fakeWebm(1920, 1080, 8000))
    put('Maps/mill ford.dd2vtt', vttFor16x9)
    const scan = scanImportFolder(folder)
    const f = readFolderFile(folder, scan.files[0]!)
    expect(f).toMatchObject({ kind: 'video', fileName: 'Mill Ford.webm', format: 'webm', width: 1920, height: 1080, duration: 8, vtt: true })
    if (f.kind !== 'video') throw new Error('not a video')
    expect(f.token).toMatch(VIDEO_TOKEN)
    expect(JSON.stringify(f)).not.toContain(folder)
    // A file swapped for something else since the scan is refused.
    fs.writeFileSync(path.join(folder, 'Maps', 'Mill Ford.webm'), 'not a video any more')
    expect(() => readFolderFile(folder, scan.files[0]!)).toThrow(/not an MP4 or WebM/)
  })

  it('a single video file is staged; an unplayable one is refused with advice', () => {
    const f = readImportFile(put('Tavern.mp4', fakeMp4(800, 450, 3)))
    expect(f).toMatchObject({ kind: 'video', format: 'mp4', width: 800, height: 450, vtt: false })
    expect(() => readImportFile(put('Tavern.mkv', 'x'))).toThrow(/\.mkv videos can't play/)
  })

  it('a bundle names a video by file: it is staged, not embedded, and listed as used', () => {
    put('art/River.webm', fakeWebm(1280, 720, 4000))
    const bundleFile = put('world.rforge.json', '{}')
    const bundle = { ...emptyBundle('Valdorn'), maps: [{ name: 'River', image: { file: 'River.webm' }, parent: null, grid: null, pins: [], zones: [] }] }
    const res = resolveBundleImages(bundle, bundleFile, folder, stage)
    expect(res.warnings).toEqual([])
    expect(res.files).toEqual(['art/River.webm'])
    const image = res.bundle.maps[0]!.image as { video: string }
    expect(image.video).toMatch(VIDEO_TOKEN)
    expect(stage.get(image.video)?.file).toBe(path.join(folder, 'art', 'River.webm'))
    // Missing file: no image, so the entry would update a world map of that name.
    const missing = resolveBundleImages({ ...bundle, maps: [{ ...bundle.maps[0]!, image: { file: 'Gone.mp4' } }] }, bundleFile, folder, stage)
    expect(missing.bundle.maps[0]!.image).toBeNull()
    expect(missing.warnings[0]).toMatch(/the video "Gone.mp4" was not found/)
  })

  it('the import copies a staged video with its VTT grid; a made-up token names nothing', () => {
    const file = put('Mill Ford.webm', fakeWebm(1920, 1080, 8000))
    put('Mill Ford.dd2vtt', vttFor16x9)
    const staged = stageVideoFile(file, stage)
    const { bundle } = normalizeBundle({
      name: 'Videos',
      maps: [
        { name: 'Mill Ford', image: { video: staged.token } },
        { name: 'Invented', image: { video: '00000000-0000-4000-8000-000000000000' } }
      ]
    })
    expect(bundle.maps[0]!.image).toEqual({ video: staged.token })
    const res = applyBundle(db, world, null, bundle, stage)
    expect(res.counts.maps).toBe(1)
    expect(res.warnings.join(' ')).toMatch(/Map "Invented" was skipped: its video was not found/)
    const map = repo.listMaps(db).find((m) => m.name === 'Mill Ford')!
    expect(map).toMatchObject({ kind: 'vtt', media: 'video', width: 1920, height: 1080, gridSize: 120, gridVisible: true, posterPath: null })
    expect(map.imagePath).toMatch(/^maps\/[0-9a-f-]+\.webm$/)
    expect(fs.readFileSync(path.join(world, ...map.imagePath.split('/')))).toEqual(fs.readFileSync(file))
    // Anything else in an image is not taken for a token.
    expect(normalizeBundle({ maps: [{ name: 'X', image: { video: '../world.db' } }] }).bundle.maps[0]!.image).toBeNull()
  })

  it('GIF maps come in through bundles; animated ones move', () => {
    const gif = `data:image/gif;base64,${fakeGif(3, 60, 40).toString('base64')}`
    const still = `data:image/gif;base64,${fakeGif(1, 60, 40).toString('base64')}`
    const { bundle } = normalizeBundle({ maps: [{ name: 'Torches', image: { dataUrl: gif } }, { name: 'Sign', image: { dataUrl: still } }] })
    applyBundle(db, world, null, bundle, stage)
    const maps = repo.listMaps(db)
    expect(maps.find((m) => m.name === 'Torches')).toMatchObject({ media: 'gif', width: 60, height: 40 })
    expect(maps.find((m) => m.name === 'Sign')?.media).toBeNull()
  })

  it('the review makes a map row from a video, and GIFs can be maps', () => {
    const rows = videoReview(
      { path: 'Maps/Mill Ford.webm', token: '11111111-1111-4111-8111-111111111111', format: 'webm', width: 1920, height: 1080, duration: 75, size: 12_400_000, vtt: true },
      { map: new Set(), wiki: new Set(), creature: new Set() } as unknown as Parameters<typeof videoReview>[1]
    )
    expect(rows).toHaveLength(1)
    expect(rows[0]).toMatchObject({ kind: 'map', name: 'Mill Ford', include: true })
    expect(rows[0]!.reason).toBe('1920 × 1080 WebM video · 11.8 MB · 1:15: imported as a moving map with the grid, walls and lights of its VTT file')
    expect(kindOptions('map', rows[0]!.source)).toEqual(['map'])
    expect(guessImageKind({ path: 'Maps/Torches.gif', format: 'gif', width: 400, height: 300 })).toBe('map')
    expect(guessImageKind({ path: 'Handouts/Wave.gif', format: 'gif', width: 400, height: 300 })).toBe('handout')
    expect(guessImageKind({ path: 'Wave.gif', format: 'gif', width: 4000, height: 3000 })).toBe('handout')
  })
})

/* ------------------------- backups and 4 GB files ------------------------- */

describe('map videos in backups', () => {
  let root: string
  beforeEach(() => {
    root = makeTempDir()
  })
  afterEach(() => removeDir(root))

  it('automatic backups can keep still frames only; manual ones always carry the videos, and restoring keeps the world’s own', async () => {
    const dir = path.join(root, 'Valdorn')
    for (const f of ['maps', 'tokens', 'handouts']) fs.mkdirSync(path.join(dir, f), { recursive: true })
    const h = openDatabase(path.join(dir, 'world.db'))
    const world = repo.ensureWorldRow(h.db, 'Valdorn')
    fs.writeFileSync(path.join(dir, 'maps', 'river.webm'), fakeWebm(640, 360, 4000))
    fs.writeFileSync(path.join(dir, 'maps', 'river.png'), fakePng(64, 36))
    const map = repo.insertMap(h.db, {
      name: 'River', parentMapId: null, kind: 'image', imagePath: 'maps/river.webm', width: 640, height: 360, media: 'video', gridType: 'square',
      gridVisible: false, gridSize: 70, gridOffsetX: 0, gridOffsetY: 0, gridColor: '#fff', gridOpacity: 0.25, distancePerCell: 5, distanceUnit: 'ft', vtt: null
    })
    repo.setMapPoster(h.db, map.id, 'maps/river.png')
    const ref = { id: world.id, name: world.name, dir }
    const m = new BackupManager(path.join(root, 'state'))
    expect(m.settings(ref.id).videos).toBe(true)
    m.updateSettings(ref.id, { videos: false })
    expect(() => m.updateSettings(ref.id, { videos: 'no' as unknown as boolean })).toThrow(/Invalid/)

    const auto = (await m.create(ref, h.sqlite, 'auto', { now: Date.UTC(2026, 0, 1) }))!
    expect(auto.stillsOnly).toBe(true)
    const autoFiles = readWorldManifest(auto.file)
    expect(autoFiles.files).toEqual(['maps/river.png'])
    expect(autoFiles.leftOut).toEqual(['maps/river.webm'])
    const manual = (await m.create(ref, h.sqlite, 'manual', { now: Date.UTC(2026, 0, 2) }))!
    expect(manual.stillsOnly).toBe(false)
    expect(readWorldManifest(manual.file).files).toEqual(['maps/river.png', 'maps/river.webm'])

    // Restoring the stills-only backup leaves the video in the world folder.
    h.sqlite.pragma('wal_checkpoint(TRUNCATE)')
    h.sqlite.close()
    restoreWorldFile(auto.file, dir, world.id)
    expect(fs.existsSync(path.join(dir, 'maps', 'river.webm'))).toBe(true)
  })

  it('a file that would pass 4 GB names its largest maps', () => {
    expect(fitsInZip([{ name: 'a', bytes: 1024 }])).toBe(true)
    expect(fitsInZip([{ name: 'a', bytes: 3 * 1024 ** 3 }, { name: 'b', bytes: 1.5 * 1024 ** 3 }])).toBe(false)
    const msg = tooLargeForZip(
      'backup',
      [
        { label: 'Docks', bytes: 300 * 1024 ** 2 },
        { label: 'River', bytes: 2.4 * 1024 ** 3 },
        { label: 'Crypt', bytes: 1.1 * 1024 ** 3 },
        { label: 'Mill Ford', bytes: 900 * 1024 ** 2 }
      ],
      'Make those videos smaller.'
    )
    expect(msg).toBe(
      'The backup would be larger than 4 GB, the most a file of this kind can hold. The largest maps are River (2.4 GB), Crypt (1.1 GB), Mill Ford (900 MB). Make those videos smaller.'
    )
  })
})
