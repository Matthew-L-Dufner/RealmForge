import fs from 'node:fs'
import path from 'node:path'
import type { MapImportResult } from '../../preload/types'
import type { CampaignDb } from '../db/client'
import { insertMap } from '../db/repo'
import { importAssetFile, writeAssetBuffer } from './assetStore'
import { IMAGE_EXTENSIONS, readImageInfo } from './imageInfo'
import { parseVtt, VTT_EXTENSIONS } from './vttParser'

export const MAP_FILE_EXTENSIONS: string[] = [...IMAGE_EXTENSIONS, ...VTT_EXTENSIONS]

const DEFAULT_GRID = 70

/** Imports static images and Universal VTT files into the campaign folder + database. */
export function importMapFiles(
  campaignDir: string,
  db: CampaignDb,
  files: string[],
  parentMapId: string | null = null
): MapImportResult {
  const result: MapImportResult = { imported: [], errors: [] }

  for (const file of files) {
    const ext = path.extname(file).slice(1).toLowerCase()
    const name = path.basename(file, path.extname(file))
    try {
      if ((VTT_EXTENSIONS as readonly string[]).includes(ext)) {
        const parsed = parseVtt(fs.readFileSync(file))
        const imagePath = writeAssetBuffer(campaignDir, parsed.image, 'maps', parsed.imageFormat)
        result.imported.push(
          insertMap(db, {
            name,
            parentMapId,
            kind: 'vtt',
            imagePath,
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
      } else if ((IMAGE_EXTENSIONS as readonly string[]).includes(ext)) {
        const info = readImageInfo(fs.readFileSync(file))
        if (!info) throw new Error('Unrecognised or corrupt image file')
        const imagePath = importAssetFile(campaignDir, file, 'maps')
        result.imported.push(
          insertMap(db, {
            name,
            parentMapId,
            kind: 'image',
            imagePath,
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
      } else {
        throw new Error(`Unsupported file type ".${ext}"`)
      }
    } catch (err) {
      result.errors.push({ file: path.basename(file), message: err instanceof Error ? err.message : String(err) })
    }
  }
  return result
}
