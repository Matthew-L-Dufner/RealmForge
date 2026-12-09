import path from 'node:path'
import { pathToFileURL } from 'node:url'
import { app, BrowserWindow, net, protocol, shell } from 'electron'
import { ASSET_SCHEME } from '../preload/types'
import { connection } from './db/client'
import { registerIpc } from './ipc'
import { resolveAssetPath } from './services/assetStore'
import { CampaignManager } from './services/campaignManager'

// Must run before `app.ready`: lets the renderer load local campaign assets through
// `rforge-asset://campaign/<relative path>` without disabling webSecurity.
protocol.registerSchemesAsPrivileged([
  {
    scheme: ASSET_SCHEME,
    privileges: { standard: true, secure: true, supportFetchAPI: true, stream: true, corsEnabled: true }
  }
])

const isDev = !app.isPackaged && !!process.env['ELECTRON_RENDERER_URL']
const BG = '#0f1117'

let mainWindow: BrowserWindow | null = null
let playerWindow: BrowserWindow | null = null
let campaigns: CampaignManager

function loadPage(win: BrowserWindow, page: 'renderer' | 'player-view'): void {
  if (isDev) {
    void win.loadURL(`${process.env['ELECTRON_RENDERER_URL']}/${page}/index.html`)
  } else {
    void win.loadFile(path.join(__dirname, '..', 'renderer', page, 'index.html'))
  }
}

function hardenWebContents(win: BrowserWindow): void {
  // Never open new windows or navigate away from the bundled app; RealmForge is offline-only.
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (url.startsWith('https://')) void shell.openExternal(url)
    return { action: 'deny' }
  })
  win.webContents.on('will-navigate', (event, url) => {
    const allowed = isDev ? url.startsWith(process.env['ELECTRON_RENDERER_URL'] ?? '') : url.startsWith('file:')
    if (!allowed) event.preventDefault()
  })
}

function secureWebPreferences(): Electron.WebPreferences {
  return {
    preload: path.join(__dirname, '..', 'preload', 'index.js'),
    contextIsolation: true,
    nodeIntegration: false,
    sandbox: true,
    webSecurity: true,
    spellcheck: true
  }
}

function createMainWindow(): void {
  mainWindow = new BrowserWindow({
    width: 1440,
    height: 900,
    minWidth: 1024,
    minHeight: 640,
    show: false,
    title: 'RealmForge',
    backgroundColor: BG,
    autoHideMenuBar: true,
    webPreferences: secureWebPreferences()
  })
  hardenWebContents(mainWindow)
  mainWindow.once('ready-to-show', () => mainWindow?.show())
  mainWindow.on('closed', () => {
    mainWindow = null
    playerWindow?.close()
  })
  loadPage(mainWindow, 'renderer')
}

function openPlayerView(): void {
  if (playerWindow && !playerWindow.isDestroyed()) {
    playerWindow.show()
    playerWindow.focus()
    return
  }
  playerWindow = new BrowserWindow({
    width: 1280,
    height: 720,
    title: 'RealmForge — Player View',
    backgroundColor: '#000000',
    autoHideMenuBar: true,
    webPreferences: secureWebPreferences()
  })
  hardenWebContents(playerWindow)
  playerWindow.on('closed', () => {
    playerWindow = null
  })
  loadPage(playerWindow, 'player-view')
}

function closePlayerView(): void {
  playerWindow?.close()
}

function registerAssetProtocol(): void {
  protocol.handle(ASSET_SCHEME, async (request) => {
    const dir = campaigns.dir
    const url = new URL(request.url)
    if (!dir || url.hostname !== 'campaign') return new Response('Not found', { status: 404 })
    const abs = resolveAssetPath(dir, url.pathname.replace(/^\/+/, ''))
    if (!abs) return new Response('Forbidden', { status: 403 })
    try {
      return await net.fetch(pathToFileURL(abs).toString())
    } catch {
      return new Response('Not found', { status: 404 })
    }
  })
}

const gotLock = app.requestSingleInstanceLock()
if (!gotLock) {
  app.quit()
} else {
  app.on('second-instance', () => {
    if (mainWindow) {
      if (mainWindow.isMinimized()) mainWindow.restore()
      mainWindow.focus()
    }
  })

  app.whenReady().then(() => {
    app.setAppUserModelId('com.realmforge.app')
    campaigns = new CampaignManager(app.getPath('userData'))
    registerAssetProtocol()
    registerIpc({
      campaigns,
      getMainWindow: () => mainWindow,
      openPlayerView,
      closePlayerView
    })
    createMainWindow()

    app.on('activate', () => {
      if (BrowserWindow.getAllWindows().length === 0) createMainWindow()
    })
  })

  app.on('window-all-closed', () => {
    if (process.platform !== 'darwin') app.quit()
  })

  app.on('before-quit', () => {
    connection.close()
  })
}
