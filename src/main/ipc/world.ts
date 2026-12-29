import fs from 'node:fs'
import path from 'node:path'
import { app, BrowserWindow, dialog, shell } from 'electron'
import * as repo from '../db/repo'
import { connection } from '../db/client'
import { ASSET_FOLDERS } from '../services/assetStore'
import { CAMPAIGN_FILE_EXTENSION } from '../services/campaignPackage'
import { isWorldFolder, sanitizeFolderName } from '../services/worldManager'
import { WORLD_FILE_EXTENSION } from '../services/worldPackage'
import { handle } from './handle'
import type { MainContext } from './context'

/** How often Main checks whether an automatic world backup is due. */
const SCHEDULE_CHECK_MS = 5 * 60_000
/** The first check after a world opens (once the DM window has loaded it). */
const AFTER_OPEN_MS = 5_000

export function registerWorldIpc(ctx: MainContext): void {
  const { worlds } = ctx

  // Automatic backups: checked on a timer and soon after a world opens. Failures are kept for
  // the backups panel (BackupManager.runScheduled never throws for them).
  const tick = () => void worlds.runScheduledBackup().catch(() => undefined)
  setInterval(tick, SCHEDULE_CHECK_MS).unref()
  let afterOpen: NodeJS.Timeout | null = null
  const opened = <T>(session: T): T => {
    if (afterOpen) clearTimeout(afterOpen)
    afterOpen = setTimeout(tick, AFTER_OPEN_MS)
    afterOpen.unref()
    return session
  }
  /** Lets a running backup or export finish before the connection is closed. */
  const beforeSwitch = async () => {
    ctx.closePlayerView()
    await ctx.game.stopHosting(null)
    await worlds.settle()
  }

  handle('app:info', () => ({ version: app.getVersion(), platform: process.platform }))

  handle('world:create', async (_e, { parentDir, name }) => {
    await beforeSwitch()
    return opened(worlds.createWorld(parentDir, name))
  })
  handle('world:quickStart', async (_e, { parentDir, name }) => {
    await beforeSwitch()
    return opened(worlds.quickStartCampaign(parentDir, name))
  })
  handle('world:open', async (_e, dir) => {
    await beforeSwitch()
    return opened(worlds.open(dir))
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
    await beforeSwitch()
    return opened(worlds.open(dir))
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

  handle('world:close', async () => {
    await beforeSwitch()
    worlds.close()
  })
  handle('world:session', () => worlds.session())
  handle('world:update', (_e, patch) => worlds.updateWorld(patch))
  handle('world:recent', () => worlds.listRecent())
  handle('world:removeRecent', (_e, dir) => worlds.removeRecent(dir))
  handle('world:revealFolder', async () => {
    await shell.openPath(worlds.requireDir())
  })

  /* ------------------------- world files & backups ------------------------ */

  const worldFilters = [{ name: 'RealmForge world', extensions: [WORLD_FILE_EXTENSION.slice(1)] }]

  handle('world:export', async (e) => {
    const world = worlds.world()
    if (!world) throw new Error('No world is open')
    const win = BrowserWindow.fromWebContents(e.sender) ?? undefined
    const options: Electron.SaveDialogOptions = {
      title: 'Export world',
      defaultPath: path.join(app.getPath('documents'), `${sanitizeFolderName(world.name)}${WORLD_FILE_EXTENSION}`),
      filters: worldFilters
    }
    const res = win ? await dialog.showSaveDialog(win, options) : await dialog.showSaveDialog(options)
    if (res.canceled || !res.filePath) return null
    const dest = res.filePath.toLowerCase().endsWith(WORLD_FILE_EXTENSION) ? res.filePath : res.filePath + WORLD_FILE_EXTENSION
    const inside = path.relative(world.dir, dest)
    if (!inside.startsWith('..') && !path.isAbsolute(inside) && ASSET_FOLDERS.some((f) => inside.split(path.sep)[0] === f)) {
      throw new Error('Save the world file outside its maps, tokens and handouts folders.')
    }
    await worlds.exportWorld(dest)
    return dest
  })

  handle('world:importFile', async (e, parentDir) => {
    if (typeof parentDir !== 'string' || !path.isAbsolute(parentDir)) throw new Error('Choose where to store the world first.')
    const win = BrowserWindow.fromWebContents(e.sender) ?? undefined
    const options: Electron.OpenDialogOptions = { title: 'Import world', properties: ['openFile'], filters: worldFilters }
    const res = win ? await dialog.showOpenDialog(win, options) : await dialog.showOpenDialog(options)
    const file = res.filePaths[0]
    if (res.canceled || !file) return null
    await beforeSwitch()
    return opened(await worlds.importWorldFile(file, parentDir))
  })

  handle('backups:overview', () => worlds.backupOverview())
  handle('backups:create', (_e, label) => worlds.backup(typeof label === 'string' ? label : undefined))
  handle('backups:updateSettings', (_e, patch) => {
    const clean: { intervalHours?: number; keep?: number; videos?: boolean } = {}
    if (patch?.intervalHours !== undefined) clean.intervalHours = Number(patch.intervalHours)
    if (patch?.keep !== undefined) clean.keep = Number(patch.keep)
    if (patch?.videos !== undefined) clean.videos = patch.videos === true
    const overview = worlds.updateBackupSettings(clean)
    tick()
    return overview
  })
  handle('backups:chooseDir', async (e, reset) => {
    const world = worlds.world()
    if (!world) throw new Error('No world is open')
    if (reset) return worlds.updateBackupSettings({ dir: null })
    const win = BrowserWindow.fromWebContents(e.sender) ?? undefined
    const options: Electron.OpenDialogOptions = {
      title: 'Choose the backup folder',
      defaultPath: worlds.backupOverview().dir,
      properties: ['openDirectory', 'createDirectory']
    }
    const res = win ? await dialog.showOpenDialog(win, options) : await dialog.showOpenDialog(options)
    const dir = res.filePaths[0]
    if (res.canceled || !dir) return null
    const inside = path.relative(world.dir, dir)
    if (!inside.startsWith('..') && !path.isAbsolute(inside) && ASSET_FOLDERS.some((f) => inside.split(path.sep)[0] === f)) {
      throw new Error('Backups can’t go inside the world’s maps, tokens or handouts folders.')
    }
    return worlds.updateBackupSettings({ dir })
  })
  handle('backups:delete', (_e, file) => {
    if (typeof file !== 'string') throw new Error('Invalid backup')
    return worlds.deleteBackup(file)
  })
  handle('backups:restore', async (_e, file, opts) => {
    if (typeof file !== 'string') throw new Error('Invalid backup')
    ctx.closePlayerView()
    await ctx.game.stopHosting(null)
    return worlds.restoreBackup(file, { backupFirst: opts?.backupFirst !== false })
  })
  handle('backups:reveal', async (_e, file) => {
    const overview = worlds.backupOverview()
    if (typeof file === 'string') {
      const b = overview.backups.find((x) => x.file === file)
      if (!b) throw new Error('That backup is no longer there.')
      shell.showItemInFolder(b.file)
      return
    }
    if (overview.dir === overview.defaultDir) fs.mkdirSync(overview.dir, { recursive: true })
    await shell.openPath(overview.dir)
  })

  handle('campaign:create', (_e, input) => worlds.createCampaign(input))
  handle('campaign:open', async (_e, id) => {
    const session = worlds.openCampaign(id)
    await ctx.game.campaignChanged()
    return session
  })
  handle('campaign:leave', async () => {
    ctx.closePlayerView()
    const session = worlds.leaveCampaign()
    await ctx.game.campaignChanged()
    return session
  })
  handle('campaign:update', (_e, id, patch) => worlds.updateCampaign(id, patch))
  handle('campaign:delete', async (_e, id) => {
    const worldId = worlds.session()?.world.id
    const session = worlds.deleteCampaign(id)
    await ctx.game.campaignChanged()
    if (worldId) ctx.game.forgetCampaign(worldId, id)
    return session
  })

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

  handle('campaign:copyToWorld', async (_e, id, args) => {
    if (typeof args?.targetDir !== 'string' || !path.isAbsolute(args.targetDir)) throw new Error('Invalid world folder')
    if (args.move && id === worlds.activeCampaignId) ctx.closePlayerView()
    const result = await worlds.copyCampaignToWorld(id, args.targetDir, { move: !!args.move, wholeWorld: !!args.wholeWorld })
    await ctx.game.campaignChanged()
    return result
  })
}
