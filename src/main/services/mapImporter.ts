import fs from 'node:fs'
import path from 'node:path'
import type { MapImportResult } from '../../preload/types'
import type { WorldDb } from '../db/client'
import { insertMap } from '../db/repo'
import { importAssetFile, writeAssetBuffer } from './assetStore'
import { IMAGE_EXTENSIONS, readImageInfo } from './imageInfo'
import {
  gifFrameCount,
  isUnplayableVideoExtension,
  isVideoExtension,
  MAX_MAP_VIDEO_BYTES,
  readVideoInfo,
  unplayableVideoMessage,
  VIDEO_EXTENSIONS
} from './videoInfo'
import { parseVtt, parseVttFor, VTT_EXTENSIONS } from './vttParser'

export const MAP_FILE_EXTENSIONS: string[] = [...IMAGE_EXTENSIONS, ...VIDEO_EXTENSIONS, ...VTT_EXTENSIONS]

const DEFAULT_GRID = 70
/** A video whose size its file doesn't state starts at this size; the DM's window measures it when it makes the still frame. */
const UNKNOWN_VIDEO_SIZE = { width: 1920, height: 1080 }

const isVtt = (ext: string) => (VTT_EXTENSIONS as readonly string[]).includes(ext)

/**
 * Video files and the VTT file named like each (an animated map pack's `Tavern.webm` + `Tavern.dd2vtt`):
 * the VTT gives the map its grid, walls and lights and the video its picture.
 */
export function pairVideosWithVtts(files: string[]): Map<string, string> {
  const vtts = new Map<string, string>()
  for (const f of files) {
    const ext = path.extname(f).slice(1).toLowerCase()
    if (isVtt(ext)) vtts.set(path.join(path.dirname(f), path.basename(f, path.extname(f))).toLowerCase(), f)
  }
  const pairs = new Map<string, string>()
  for (const f of files) {
    if (!isVideoExtension(path.extname(f))) continue
    const vtt = vtts.get(path.join(path.dirname(f), path.basename(f, path.extname(f))).toLowerCase())
    if (vtt) pairs.set(f, vtt)
  }
  return pairs
}

/** A map video's size and grid, checked: format, size cap, and the VTT named like it if there is one. */
export function readMapVideo(file: string, vttFile: string | null) {
  const bytes = fs.statSync(file).size
  if (bytes > MAX_MAP_VIDEO_BYTES) throw new Error(`${path.basename(file)} is larger than 1 GB.`)
  const info = readVideoInfo(file)
  if (!info) throw new Error('Not an MP4 or WebM video (QuickTime files can’t play: convert to MP4 or WebM).')
  const picture = info.width && info.height ? { width: info.width, height: info.height } : UNKNOWN_VIDEO_SIZE
  const vtt = vttFile ? parseVttFor(fs.readFileSync(vttFile), picture) : null
  return { info, picture, vtt, bytes }
}

/** Imports images, videos, animated GIFs and Universal VTT files into the world folder + database. */
export function importMapFiles(
  campaignDir: string,
  db: WorldDb,
  files: string[],
  parentMapId: string | null = null
): MapImportResult {
  const result: MapImportResult = { imported: [], errors: [] }
  const pairs = pairVideosWithVtts(files)
  const paired = new Set(pairs.values())

  for (const file of files) {
    const ext = path.extname(file).slice(1).toLowerCase()
    const name = path.basename(file, path.extname(file))
    if (paired.has(file)) continue
    try {
      if (isVtt(ext)) {
        const parsed = parseVtt(fs.readFileSync(file))
        const imagePath = writeAssetBuffer(campaignDir, parsed.image, 'maps', parsed.imageFormat)
        const animated = parsed.imageFormat === 'gif' && gifFrameCount(parsed.image, 2) > 1
        result.imported.push(
          insertMap(db, {
            name,
            parentMapId,
            kind: 'vtt',
            imagePath,
            media: animated ? 'gif' : null,
            width: parsed.width,
            height: parsed.height,
            gridType: 'square',
            gridVisible: true,
            gridSize: parsed.gridSize,
            gridOffsetX: 0,
            gridOffsetY: 0,
            gridColor: '#ffffff',
            gridOpacity: 0.25,
            distancePerCell: 5,
            distanceUnit: 'ft',
            vtt: parsed.data
          })
        )
      } else if (isVideoExtension(ext)) {
        const { picture, vtt } = readMapVideo(file, pairs.get(file) ?? null)
        const imagePath = importAssetFile(campaignDir, file, 'maps')
        result.imported.push(
          insertMap(db, {
            name,
            parentMapId,
            kind: vtt ? 'vtt' : 'image',
            imagePath,
            media: 'video',
            width: picture.width,
            height: picture.height,
            gridType: 'square',
            gridVisible: !!vtt,
            gridSize: vtt?.gridSize ?? DEFAULT_GRID,
            gridOffsetX: 0,
            gridOffsetY: 0,
            gridColor: '#ffffff',
            gridOpacity: 0.25,
            distancePerCell: 5,
            distanceUnit: 'ft',
            vtt: vtt?.data ?? null
          })
        )
      } else if ((IMAGE_EXTENSIONS as readonly string[]).includes(ext)) {
        const buf = fs.readFileSync(file)
        const info = readImageInfo(buf)
        if (!info) throw new Error('Unrecognised or corrupt image file')
        const imagePath = importAssetFile(campaignDir, file, 'maps')
        result.imported.push(
          insertMap(db, {
            name,
            parentMapId,
            kind: 'image',
            imagePath,
            media: info.format === 'gif' && gifFrameCount(buf, 2) > 1 ? 'gif' : null,
            width: info.width,
            height: info.height,
            gridType: 'square',
            // Static images have no known grid until the DM calibrates one.
            gridVisible: false,
            gridSize: DEFAULT_GRID,
            gridOffsetX: 0,
            gridOffsetY: 0,
            gridColor: '#ffffff',
            gridOpacity: 0.25,
            distancePerCell: 5,
            distanceUnit: 'ft',
            vtt: null
          })
        )
      } else if (isUnplayableVideoExtension(ext)) {
        throw new Error(unplayableVideoMessage(ext))
      } else {
        throw new Error(`Unsupported file type ".${ext}"`)
      }
    } catch (err) {
      result.errors.push({ file: path.basename(file), message: err instanceof Error ? err.message : String(err) })
    }
  }
  return result
}
