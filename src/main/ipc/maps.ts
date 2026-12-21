import { BrowserWindow, dialog } from 'electron'
import { connection } from '../db/client'
import * as repo from '../db/repo'
import { deleteAssetFile } from '../services/assetStore'
import { importMapFiles, MAP_FILE_EXTENSIONS } from '../services/mapImporter'
import { handle } from './handle'
import type { MainContext } from './context'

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
        { name: 'Maps (images & Universal VTT)', extensions: MAP_FILE_EXTENSIONS },
        { name: 'Images', extensions: ['png', 'jpg', 'jpeg', 'webp', 'gif', 'svg'] },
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

  handle('maps:delete', (_e, id) => {
    const removed = repo.deleteMap(connection.db, id)
    if (removed) deleteAssetFile(worlds.requireDir(), removed.imagePath)
  })

  handle('pins:list', (_e, mapId) => repo.listPins(connection.db, mapId, worlds.activeCampaignId))
  handle('pins:create', (_e, input) => repo.createPin(connection.db, input))
  handle('pins:update', (_e, id, patch) => repo.updatePin(connection.db, id, patch))
  handle('pins:delete', (_e, id) => repo.deletePin(connection.db, id))
  handle('pins:linkingTo', (_e, mapId) => repo.listPinsLinkingTo(connection.db, mapId, worlds.activeCampaignId))

  handle('zones:list', (_e, mapId) => repo.listZones(connection.db, mapId, worlds.activeCampaignId))
  handle('zones:create', (_e, input) => repo.createZone(connection.db, input))
  handle('zones:update', (_e, id, patch) => repo.updateZone(connection.db, id, patch))
  handle('zones:delete', (_e, id) => repo.deleteZone(connection.db, id))

  handle('playerView:open', () => ctx.openPlayerView())
  handle('playerView:close', () => ctx.closePlayerView())
}
