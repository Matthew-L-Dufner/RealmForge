import path from 'node:path'
import { pathToFileURL } from 'node:url'
import { app, BrowserWindow, net, protocol, session, shell } from 'electron'
import { ASSET_SCHEME, PLAYER_FRAME_EVENT, PLAYER_STATUS_EVENT } from '../preload/types'
import { BLANK_FRAME, type PlayerFrame } from '../shared/playerView'
import { connection } from './db/client'
import { registerIpc } from './ipc'
import { setIpcSenderGuard } from './ipc/handle'
import { resolveAssetPath } from './services/assetStore'
import { createUrlGuard } from './services/urlGuard'
import { WorldManager } from './services/worldManager'

// Must run before `app.ready`: lets the renderer load local world assets through
// `rforge-asset://world/<relative path>` without disabling webSecurity.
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
let worlds: WorldManager
/** Latest Player View frame from the DM window (replayed when the window opens). */
let playerFrame: PlayerFrame = BLANK_FRAME

function sendPlayerStatus(open: boolean): void {
  if (mainWindow && !mainWindow.isDestroyed()) mainWindow.webContents.send(PLAYER_STATUS_EVENT, open)
}

function publishPlayerFrame(frame: PlayerFrame): void {
  playerFrame = frame
  if (playerWindow && !playerWindow.isDestroyed()) playerWindow.webContents.send(PLAYER_FRAME_EVENT, frame)
}

function loadPage(win: BrowserWindow, page: 'renderer' | 'player-view'): void {
  if (isDev) {
    void win.loadURL(`${process.env['ELECTRON_RENDERER_URL']}/${page}/index.html`)
  } else {
    void win.loadFile(path.join(__dirname, '..', 'renderer', page, 'index.html'))
  }
}

// Only RealmForge's own pages may be navigated to or call IPC.
const isAppUrl = createUrlGuard({
  devUrl: isDev ? process.env['ELECTRON_RENDERER_URL'] : undefined,
  rendererDir: path.join(__dirname, '..', 'renderer')
})

/** Applied to every web contents the app ever creates (windows, devtools, anything else). */
function hardenAllWebContents(): void {
  app.on('web-contents-created', (_event, contents) => {
    // Never open new windows; plain https links go to the system browser instead.
    contents.setWindowOpenHandler(({ url }) => {
      if (url.startsWith('https://')) void shell.openExternal(url)
      return { action: 'deny' }
    })
    const blockForeign = (event: Electron.Event, url: string): void => {
      if (!isAppUrl(url)) event.preventDefault()
    }
    contents.on('will-navigate', blockForeign)
    contents.on('will-redirect', blockForeign)
    // No <webview> tags are used; refuse any attempt to attach one.
    contents.on('will-attach-webview', (event) => event.preventDefault())
  })
}

/** RealmForge needs no browser permissions (camera, mic, location, notifications, ...). */
function denyAllPermissions(): void {
  session.defaultSession.setPermissionRequestHandler((_wc, _permission, callback) => callback(false))
  session.defaultSession.setPermissionCheckHandler(() => false)
  session.defaultSession.setDevicePermissionHandler(() => false)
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
  playerWindow.on('closed', () => {
    playerWindow = null
    sendPlayerStatus(false)
  })
  // F11 toggles full screen; Esc leaves it.
  playerWindow.webContents.on('before-input-event', (event, input) => {
    if (input.type !== 'keyDown' || !playerWindow) return
    if (input.key === 'F11') {
      event.preventDefault()
      playerWindow.setFullScreen(!playerWindow.isFullScreen())
    } else if (input.key === 'Escape' && playerWindow.isFullScreen()) {
      event.preventDefault()
      playerWindow.setFullScreen(false)
    }
  })
  loadPage(playerWindow, 'player-view')
  sendPlayerStatus(true)
}

/** Closes the Player View and forgets what it showed (world/campaign changes). */
function closePlayerView(): void {
  playerFrame = BLANK_FRAME
  playerWindow?.close()
}

function registerAssetProtocol(): void {
  protocol.handle(ASSET_SCHEME, async (request) => {
    const dir = worlds.dir
    const url = new URL(request.url)
    if (!dir || url.hostname !== 'world') return new Response('Not found', { status: 404 })
    const abs = resolveAssetPath(dir, url.pathname.replace(/^\/+/, ''))
    if (!abs) return new Response('Forbidden', { status: 403 })
    try {
      return await net.fetch(pathToFileURL(abs).toString())
    } catch {
      return new Response('Not found', { status: 404 })
    }
  })
}

hardenAllWebContents()
setIpcSenderGuard(isAppUrl)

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
    denyAllPermissions()
    worlds = new WorldManager(app.getPath('userData'), app.getVersion())
    registerAssetProtocol()
    registerIpc({
      worlds,
      getMainWindow: () => mainWindow,
      openPlayerView,
      closePlayerView,
      isPlayerViewOpen: () => !!playerWindow && !playerWindow.isDestroyed(),
      publishPlayerFrame,
      playerFrame: () => playerFrame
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
