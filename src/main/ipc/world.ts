import path from 'node:path'
import { app, BrowserWindow, dialog, shell } from 'electron'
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
}
