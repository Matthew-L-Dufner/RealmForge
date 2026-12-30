import { BrowserWindow, dialog } from 'electron'
import { connection } from '../db/client'
import * as repo from '../db/repo'
import { deleteAssetFile, writeAssetBuffer } from '../services/assetStore'
import { detectImageFormat } from '../services/imageInfo'
import { importMapFiles, MAP_FILE_EXTENSIONS } from '../services/mapImporter'
import { handle } from './handle'
import type { MainContext } from './context'
import type { PinRecord, ZoneRecord } from '../../shared/domain'
import type { MarkerDate } from '../../shared/markerVersions'

/** The largest still frame (a 4K frame as PNG is a few MB). */
const MAX_POSTER_BYTES = 24 * 1024 * 1024

/** A PNG sent from the DM's window as a data URL, checked by its header. */
export function pngFromDataUrl(dataUrl: unknown): Buffer {
  if (typeof dataUrl !== 'string' || !dataUrl.startsWith('data:image/png;base64,')) throw new Error('The still frame must be a PNG')
  if (dataUrl.length > (MAX_POSTER_BYTES * 4) / 3 + 64) throw new Error('The still frame is too large')
  const png = Buffer.from(dataUrl.slice('data:image/png;base64,'.length), 'base64')
  if (detectImageFormat(png) !== 'png') throw new Error('The still frame must be a PNG')
  return png
}

export function registerMapIpc(ctx: MainContext): void {
  const { worlds } = ctx

  handle('maps:list', () => repo.listMaps(connection.db))
  handle('maps:get', (_e, id) => repo.getMap(connection.db, id) ?? null)

  handle('maps:importDialog', async (e, opts) => {
    const dir = worlds.requireDir()
    const win = BrowserWindow.fromWebContents(e.sender) ?? undefined
    const dialogOpts: Electron.OpenDialogOptions = {
      title: 'Import Map',
      properties: ['openFile', 'multiSelections'],
      filters: [
        { name: 'Maps (images, videos, Universal VTT & Foundry scenes)', extensions: MAP_FILE_EXTENSIONS },
        { name: 'Images', extensions: ['png', 'jpg', 'jpeg', 'webp', 'gif', 'svg'] },
        { name: 'Animated maps (MP4, WebM)', extensions: ['mp4', 'm4v', 'webm'] },
        { name: 'Universal VTT', extensions: ['dd2vtt', 'uvtt', 'df2vtt'] }
      ]
    }
    const res = win ? await dialog.showOpenDialog(win, dialogOpts) : await dialog.showOpenDialog(dialogOpts)
    if (res.canceled) return { imported: [], errors: [] }
    return importMapFiles(dir, connection.db, res.filePaths, opts?.parentMapId ?? null)
  })

  handle('maps:importPaths', (_e, paths, opts) =>
    importMapFiles(worlds.requireDir(), connection.db, paths, opts?.parentMapId ?? null)
  )

  handle('maps:update', (_e, id, patch) => repo.updateMap(connection.db, id, patch))
  handle('maps:floor', (_e, id, change) => repo.changeFloor(connection.db, id, change))

  handle('maps:delete', (_e, id) => {
    const removed = repo.deleteMap(connection.db, id)
    if (removed) deleteAssetFile(worlds.requireDir(), removed.imagePath)
    if (removed?.posterPath) deleteAssetFile(worlds.requireDir(), removed.posterPath)
  })

  // Phase 25: the still frame of a video map, drawn by the DM's window once the video has loaded.
  handle('maps:setPoster', (_e, id, dataUrl, size) => {
    const map = repo.getMap(connection.db, id)
    if (!map) throw new Error('Map not found')
    if (map.media !== 'video') throw new Error('Only video maps have a still frame')
    const png = pngFromDataUrl(dataUrl)
    const dir = worlds.requireDir()
    const posterPath = writeAssetBuffer(dir, png, 'maps', 'png')
    const updated = repo.setMapPoster(connection.db, id, posterPath, size)
    if (map.posterPath && map.posterPath !== posterPath) deleteAssetFile(dir, map.posterPath)
    return updated
  })

  // Phase 26: walls, doors and lights drawn in the Walls panel (world content, like the map itself).
  handle('maps:setVtt', (_e, id, vtt) => repo.setMapVtt(connection.db, id, vtt))

  // Pins and zones are read for the open campaign's day, or the day the World pages show (Phase 23).
  const day = (at?: MarkerDate | null) => repo.markerDay(connection.db, worlds.activeCampaignId, at)
  const campaign = () => {
    const id = worlds.activeCampaignId
    if (!id) throw new Error('Open a campaign to change a pin or zone for it.')
    return id
  }
  handle('pins:list', (_e, mapId, at) => repo.listPins(connection.db, mapId, worlds.activeCampaignId, day(at)))
  handle('pins:rows', (_e, mapId) => repo.pinRows(connection.db, mapId, worlds.activeCampaignId))
  handle('pins:create', (_e, input) => repo.createPin(connection.db, input))
  handle('pins:update', (_e, id, patch) => repo.updatePin(connection.db, id, patch))
  handle('pins:delete', (_e, id) => repo.deletePin(connection.db, id))
  handle('pins:linkingTo', (_e, mapId, at) => repo.listPinsLinkingTo(connection.db, mapId, worlds.activeCampaignId, day(at)))
  handle('pins:addVersion', (_e, id, at) => repo.addMarkerVersion(connection.db, 'pin', id, at) as { before: PinRecord; after: PinRecord })
  handle('pins:forCampaign', (_e, id, removed) => repo.campaignMarkerVersion(connection.db, 'pin', id, campaign(), removed === true) as PinRecord)
  handle('pins:backToWorld', (_e, id) => repo.backToWorldVersion(connection.db, 'pin', id))

  handle('zones:list', (_e, mapId, at) => repo.listZones(connection.db, mapId, worlds.activeCampaignId, day(at)))
  handle('zones:rows', (_e, mapId) => repo.zoneRows(connection.db, mapId, worlds.activeCampaignId))
  handle('zones:create', (_e, input) => repo.createZone(connection.db, input))
  handle('zones:update', (_e, id, patch) => repo.updateZone(connection.db, id, patch))
  handle('zones:delete', (_e, id) => repo.deleteZone(connection.db, id))
  handle('zones:addVersion', (_e, id, at) => repo.addMarkerVersion(connection.db, 'zone', id, at) as { before: ZoneRecord; after: ZoneRecord })
  handle('zones:forCampaign', (_e, id, removed) => repo.campaignMarkerVersion(connection.db, 'zone', id, campaign(), removed === true) as ZoneRecord)
  handle('zones:backToWorld', (_e, id) => repo.backToWorldVersion(connection.db, 'zone', id))

  handle('playerView:open', () => ctx.openPlayerView())
  handle('playerView:close', () => ctx.closePlayerView())
}
