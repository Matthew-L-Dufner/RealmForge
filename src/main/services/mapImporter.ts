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
import { readFoundryScene, type FoundryScene } from '../../shared/foundryScene'
import { scaleVtt } from '../../shared/walls'

/** Pictures, Universal VTT files and (Phase 26) Foundry VTT scene exports, imported with their picture. */
export const MAP_FILE_EXTENSIONS: string[] = [...IMAGE_EXTENSIONS, ...VIDEO_EXTENSIONS, ...VTT_EXTENSIONS, 'json']
/** Scene files larger than this are not scenes (a scene export with walls is well under it). */
const MAX_SCENE_BYTES = 50 * 1024 * 1024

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

const isPicture = (f: string) => {
  const ext = path.extname(f).slice(1).toLowerCase()
  return (IMAGE_EXTENSIONS as readonly string[]).includes(ext) || isVideoExtension(ext)
}
const stem = (f: string) => path.basename(f, path.extname(f)).toLowerCase()

/** Reads a Foundry scene export, or explains why the JSON file isn't one. */
export function readSceneFile(file: string): FoundryScene {
  if (fs.statSync(file).size > MAX_SCENE_BYTES) throw new Error('This JSON file is too large to be a Foundry VTT scene.')
  let raw: unknown
  try {
    raw = JSON.parse(fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, ''))
  } catch {
    throw new Error('Not valid JSON.')
  }
  const scene = readFoundryScene(raw, path.basename(file, path.extname(file)))
  if (!scene) throw new Error('Not a Foundry VTT scene export. Bundles and other JSON files go through Import (the top bar).')
  return scene
}

/**
 * Phase 26: Foundry scene files and their pictures among the files picked: the file the scene names,
 * else a picture named like the scene file or the scene, else the only picture when there is one scene.
 */
export function pairScenesWithPictures(files: string[], scenes: Map<string, FoundryScene>): Map<string, string> {
  const pictures = files.filter(isPicture)
  const pairs = new Map<string, string>()
  const taken = new Set<string>()
  const pick = (scene: string, pic: string | undefined) => {
    if (!pic || taken.has(pic)) return false
    pairs.set(scene, pic)
    taken.add(pic)
    return true
  }
  for (const [file, scene] of scenes) {
    const named = scene.imageFile?.toLowerCase()
    if (named && pick(file, pictures.find((p) => path.basename(p).toLowerCase() === named))) continue
    if (pick(file, pictures.find((p) => stem(p) === stem(file) || stem(p) === scene.name.toLowerCase()))) continue
    if (named && pick(file, pictures.find((p) => stem(p) === path.basename(named, path.extname(named))))) continue
  }
  const left = pictures.filter((p) => !taken.has(p))
  const unpaired = [...scenes.keys()].filter((f) => !pairs.has(f))
  if (unpaired.length === 1 && scenes.size === 1 && left.length === 1) pick(unpaired[0]!, left[0])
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

/** A Foundry scene's map: its picture copied in, with the grid, walls and lights fitted to the picture. */
function sceneMap(campaignDir: string, scene: FoundryScene, pic: string, parentMapId: string | null) {
  const video = isVideoExtension(path.extname(pic))
  let picture: { width: number; height: number }
  let media: 'video' | 'gif' | null = null
  if (video) {
    picture = readMapVideo(pic, null).picture
    media = 'video'
  } else {
    const buf = fs.readFileSync(pic)
    const info = readImageInfo(buf)
    if (!info) throw new Error(`${path.basename(pic)} is not a picture RealmForge can read.`)
    picture = info
    if (info.format === 'gif' && gifFrameCount(buf, 2) > 1) media = 'gif'
  }
  const fit = picture.width / scene.width
  return {
    name: scene.name,
    parentMapId,
    kind: 'vtt' as const,
    imagePath: importAssetFile(campaignDir, pic, 'maps'),
    media,
    width: picture.width,
    height: picture.height,
    gridType: scene.grid.type,
    gridVisible: scene.grid.type !== 'none',
    gridSize: scene.grid.size * fit,
    gridOffsetX: scene.grid.offsetX * fit,
    gridOffsetY: scene.grid.offsetY * fit,
    gridColor: '#ffffff',
    gridOpacity: 0.25,
    distancePerCell: scene.grid.distancePerCell,
    distanceUnit: scene.grid.unit,
    vtt: scaleVtt(scene.walls, fit),
    lighting: scene.lighting,
    wallsBlockSight: scene.wallsBlockSight
  }
}

/** Imports images, videos, animated GIFs, Universal VTT files and Foundry scenes into the world folder + database. */
export function importMapFiles(
  campaignDir: string,
  db: WorldDb,
  files: string[],
  parentMapId: string | null = null
): MapImportResult {
  const result: MapImportResult = { imported: [], errors: [] }
  const pairs = pairVideosWithVtts(files)
  const paired = new Set(pairs.values())
  // Phase 26: Foundry scene files take their picture with them.
  const scenes = new Map<string, FoundryScene>()
  for (const file of files) {
    if (path.extname(file).toLowerCase() !== '.json') continue
    try {
      scenes.set(file, readSceneFile(file))
    } catch (err) {
      result.errors.push({ file: path.basename(file), message: err instanceof Error ? err.message : String(err) })
    }
  }
  const scenePictures = pairScenesWithPictures(files, scenes)
  for (const pic of scenePictures.values()) paired.add(pic)

  for (const file of files) {
    const ext = path.extname(file).slice(1).toLowerCase()
    const name = path.basename(file, path.extname(file))
    if (paired.has(file)) continue
    try {
      if (ext === 'json') {
        const scene = scenes.get(file)
        if (!scene) continue
        const pic = scenePictures.get(file)
        if (!pic) throw new Error(`Import the scene’s picture${scene.imageFile ? ` (${scene.imageFile})` : ''} together with it.`)
        result.imported.push(insertMap(db, sceneMap(campaignDir, scene, pic, parentMapId)))
      } else if (isVtt(ext)) {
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
            vtt: parsed.data,
            lighting: parsed.lighting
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
            vtt: vtt?.data ?? null,
            lighting: vtt?.lighting ?? null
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
