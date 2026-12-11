import path from 'node:path'
import { app, BrowserWindow, dialog, shell } from 'electron'
import * as repo from '../db/repo'
import { connection } from '../db/client'
import { CAMPAIGN_FILE_EXTENSION } from '../services/campaignPackage'
import { isWorldFolder, sanitizeFolderName } from '../services/worldManager'
import { handle } from './handle'
import type { MainContext } from './context'

export function registerWorldIpc(ctx: MainContext): void {
  const { worlds } = ctx

  handle('app:info', () => ({ version: app.getVersion(), platform: process.platform }))

  handle('world:create', (_e, { parentDir, name }) => {
    ctx.closePlayerView()
    return worlds.createWorld(parentDir, name)
  })
  handle('world:quickStart', (_e, { parentDir, name }) => {
    ctx.closePlayerView()
    return worlds.quickStartCampaign(parentDir, name)
  })
  handle('world:open', (_e, dir) => {
    ctx.closePlayerView()
    return worlds.open(dir)
  })

  handle('world:openDialog', async (e) => {
    const win = BrowserWindow.fromWebContents(e.sender) ?? undefined
    const opts: Electron.OpenDialogOptions = {
      title: 'Open World Folder',
      properties: ['openDirectory']
    }
    const res = win ? await dialog.showOpenDialog(win, opts) : await dialog.showOpenDialog(opts)
    const dir = res.filePaths[0]
    if (res.canceled || !dir) return null
    ctx.closePlayerView()
    return worlds.open(dir)
  })

  handle('world:chooseParentDir', async (e) => {
    const win = BrowserWindow.fromWebContents(e.sender) ?? undefined
    const opts: Electron.OpenDialogOptions = {
      title: 'Choose where to store the world',
      defaultPath: app.getPath('documents'),
      properties: ['openDirectory', 'createDirectory']
    }
    const res = win ? await dialog.showOpenDialog(win, opts) : await dialog.showOpenDialog(opts)
    return res.canceled ? null : (res.filePaths[0] ?? null)
  })

  handle('world:defaultParentDir', () => path.join(app.getPath('documents'), 'RealmForge'))

  handle('world:close', () => {
    ctx.closePlayerView()
    worlds.close()
  })
  handle('world:session', () => worlds.session())
  handle('world:update', (_e, patch) => worlds.updateWorld(patch))
  handle('world:recent', () => worlds.listRecent())
  handle('world:removeRecent', (_e, dir) => worlds.removeRecent(dir))
  handle('world:backup', () => worlds.backup())
  handle('world:revealFolder', async () => {
    await shell.openPath(worlds.requireDir())
  })

  handle('campaign:create', (_e, input) => worlds.createCampaign(input))
  handle('campaign:open', (_e, id) => worlds.openCampaign(id))
  handle('campaign:leave', () => {
    ctx.closePlayerView()
    return worlds.leaveCampaign()
  })
  handle('campaign:update', (_e, id, patch) => worlds.updateCampaign(id, patch))
  handle('campaign:delete', (_e, id) => worlds.deleteCampaign(id))

  /* --------------------------- saves & portability ------------------------ */

  const ext = CAMPAIGN_FILE_EXTENSION.slice(1)
  const filters = [{ name: 'RealmForge campaign', extensions: [ext] }]

  handle('campaign:export', async (e, id, opts) => {
    const campaign = repo.getCampaign(connection.db, id)
    if (!campaign) throw new Error('Campaign not found')
    const win = BrowserWindow.fromWebContents(e.sender) ?? undefined
    const options: Electron.SaveDialogOptions = {
      title: 'Export campaign',
      defaultPath: path.join(app.getPath('documents'), `${sanitizeFolderName(campaign.name)}${CAMPAIGN_FILE_EXTENSION}`),
      filters
    }
    const res = win ? await dialog.showSaveDialog(win, options) : await dialog.showSaveDialog(options)
    if (res.canceled || !res.filePath) return null
    const dest = res.filePath.toLowerCase().endsWith(CAMPAIGN_FILE_EXTENSION) ? res.filePath : res.filePath + CAMPAIGN_FILE_EXTENSION
    return worlds.exportCampaign(id, dest, { wholeWorld: !!opts?.wholeWorld })
  })

  handle('campaign:importFile', async (e) => {
    worlds.requireDir()
    const win = BrowserWindow.fromWebContents(e.sender) ?? undefined
    const options: Electron.OpenDialogOptions = { title: 'Import campaign', properties: ['openFile'], filters }
    const res = win ? await dialog.showOpenDialog(win, options) : await dialog.showOpenDialog(options)
    const file = res.filePaths[0]
    if (res.canceled || !file) return null
    return worlds.importCampaignFile(file)
  })

  handle('campaign:duplicate', (_e, id, args) => {
    const name = typeof args?.name === 'string' ? args.name.trim() : ''
    if (!name) throw new Error('Give the new campaign a name')
    return worlds.duplicateCampaign(id, { name, fromSaveId: args.fromSaveId ?? null })
  })

  handle('campaign:chooseWorld', async (e) => {
    const win = BrowserWindow.fromWebContents(e.sender) ?? undefined
    const options: Electron.OpenDialogOptions = {
      title: 'Choose the world folder',
      defaultPath: path.join(app.getPath('documents'), 'RealmForge'),
      properties: ['openDirectory']
    }
    const res = win ? await dialog.showOpenDialog(win, options) : await dialog.showOpenDialog(options)
    const dir = res.filePaths[0]
    if (res.canceled || !dir) return null
    if (!isWorldFolder(dir)) throw new Error('That folder is not a RealmForge world.')
    return dir
  })

  handle('campaign:copyToWorld', (_e, id, args) => {
    if (typeof args?.targetDir !== 'string' || !path.isAbsolute(args.targetDir)) throw new Error('Invalid world folder')
    if (args.move && id === worlds.activeCampaignId) ctx.closePlayerView()
    return worlds.copyCampaignToWorld(id, args.targetDir, { move: !!args.move, wholeWorld: !!args.wholeWorld })
  })
}
