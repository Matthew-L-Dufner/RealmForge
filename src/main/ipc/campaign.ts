import { app, BrowserWindow, dialog, shell } from 'electron'
import { handle } from './handle'
import type { MainContext } from './context'

export function registerCampaignIpc(ctx: MainContext): void {
  const { campaigns } = ctx

  handle('app:info', () => ({ version: app.getVersion(), platform: process.platform }))

  handle('campaign:create', (_e, { parentDir, name }) => campaigns.create(parentDir, name))
  handle('campaign:open', (_e, dir) => campaigns.open(dir))

  handle('campaign:openDialog', async (e) => {
    const win = BrowserWindow.fromWebContents(e.sender) ?? undefined
    const opts: Electron.OpenDialogOptions = {
      title: 'Open Campaign Folder',
      properties: ['openDirectory']
    }
    const res = win ? await dialog.showOpenDialog(win, opts) : await dialog.showOpenDialog(opts)
    const dir = res.filePaths[0]
    if (res.canceled || !dir) return null
    return campaigns.open(dir)
  })

  handle('campaign:chooseParentDir', async (e) => {
    const win = BrowserWindow.fromWebContents(e.sender) ?? undefined
    const opts: Electron.OpenDialogOptions = {
      title: 'Choose where to store the campaign',
      defaultPath: app.getPath('documents'),
      properties: ['openDirectory', 'createDirectory']
    }
    const res = win ? await dialog.showOpenDialog(win, opts) : await dialog.showOpenDialog(opts)
    return res.canceled ? null : (res.filePaths[0] ?? null)
  })

  handle('campaign:close', () => {
    ctx.closePlayerView()
    campaigns.close()
  })
  handle('campaign:active', () => campaigns.info())
  handle('campaign:update', (_e, patch) => campaigns.update(patch))
  handle('campaign:recent', () => campaigns.listRecent())
  handle('campaign:removeRecent', (_e, dir) => campaigns.removeRecent(dir))
  handle('campaign:backup', () => campaigns.backup())
  handle('campaign:revealFolder', async () => {
    const dir = campaigns.requireDir()
    await shell.openPath(dir)
  })
}
