import path from 'node:path'
import { pathToFileURL } from 'node:url'
import { app, BrowserWindow, net, protocol, safeStorage, session, shell } from 'electron'
import { ASSET_SCHEME, PLAYER_FRAME_EVENT, PLAYER_STATUS_EVENT, REMOTE_SCHEME } from '../preload/types'
import { BLANK_FRAME, type PlayerFrame } from '../shared/playerView'
import { connection } from './db/client'
import { registerIpc } from './ipc'
import { GameService } from './ipc/game'
import { setIpcChannelGuard, setIpcSenderGuard } from './ipc/handle'
import { byteRange, MEDIA_CORS, videoFileResponse, videoTypeOf } from './services/assetRange'
import { resolveAssetPath } from './services/assetStore'
import { createUrlGuard } from './services/urlGuard'
import { WorldManager } from './services/worldManager'

// Must run before `app.ready`: lets the renderer load local world assets through
// `rforge-asset://world/<relative path>` without disabling webSecurity.
protocol.registerSchemesAsPrivileged([
  {
    scheme: ASSET_SCHEME,
    privileges: { standard: true, secure: true, supportFetchAPI: true, stream: true, corsEnabled: true }
  },
  // Files of a game joined on another PC (Phase 22a), from memory: `rforge-remote://game/<path>`.
  {
    scheme: REMOTE_SCHEME,
    privileges: { standard: true, secure: true, supportFetchAPI: true, corsEnabled: true, stream: true }
  }
])

/** Invite links (`realmforge://join?...`) open RealmForge, which asks before joining. */
const INVITE_PROTOCOL = 'realmforge'

const isDev = !app.isPackaged && !!process.env['ELECTRON_RENDERER_URL']
const BG = '#0f1117'

let mainWindow: BrowserWindow | null = null
let playerWindow: BrowserWindow | null = null
/** A game joined on another PC (Phase 22a). */
let joinWindow: BrowserWindow | null = null
let worlds: WorldManager
let game: GameService
/** Latest Player View frame from the DM window (replayed when the window opens). */
let playerFrame: PlayerFrame = BLANK_FRAME

function sendPlayerStatus(open: boolean): void {
  if (mainWindow && !mainWindow.isDestroyed()) mainWindow.webContents.send(PLAYER_STATUS_EVENT, open)
}

function publishPlayerFrame(frame: PlayerFrame): void {
  playerFrame = frame
  if (playerWindow && !playerWindow.isDestroyed()) playerWindow.webContents.send(PLAYER_FRAME_EVENT, frame)
}

function loadPage(win: BrowserWindow, page: 'renderer' | 'player-view', query?: Record<string, string>): void {
  if (isDev) {
    const q = query ? `?${new URLSearchParams(query).toString()}` : ''
    void win.loadURL(`${process.env['ELECTRON_RENDERER_URL']}/${page}/index.html${q}`)
  } else {
    void win.loadFile(path.join(__dirname, '..', 'renderer', page, 'index.html'), query ? { query } : undefined)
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
    joinWindow?.close()
  })
  // An invite link that opened the app waits until the window can show it.
  mainWindow.webContents.once('did-finish-load', () => game.offerInvite(process.argv))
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
    // A clip handout shown on the table plays without anyone clicking the TV.
    webPreferences: { ...secureWebPreferences(), autoplayPolicy: 'no-user-gesture-required' }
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

/** The window a player watches a joined game in: the Player View page in its remote mode. */
function openJoinWindow(): void {
  if (joinWindow && !joinWindow.isDestroyed()) {
    joinWindow.show()
    joinWindow.focus()
    return
  }
  joinWindow = new BrowserWindow({
    width: 1280,
    height: 800,
    title: 'RealmForge — Joined game',
    backgroundColor: '#000000',
    autoHideMenuBar: true,
    webPreferences: { ...secureWebPreferences(), autoplayPolicy: 'no-user-gesture-required' }
  })
  joinWindow.on('closed', () => {
    joinWindow = null
    game.leave(null)
  })
  joinWindow.webContents.on('before-input-event', (event, input) => {
    if (input.type !== 'keyDown' || !joinWindow) return
    if (input.key === 'F11') {
      event.preventDefault()
      joinWindow.setFullScreen(!joinWindow.isFullScreen())
    } else if (input.key === 'Escape' && joinWindow.isFullScreen()) {
      event.preventDefault()
      joinWindow.setFullScreen(false)
    }
  })
  loadPage(joinWindow, 'player-view', { remote: '1' })
}

function closeJoinWindow(): void {
  joinWindow?.close()
}

/** The Player View windows only render frames; they may call nothing else. */
const PLAYER_VIEW_CHANNELS = new Set(['playerView:current', 'playerView:toggleFullscreen'])
const JOIN_WINDOW_CHANNELS = new Set(['join:current', 'join:status', 'join:leave', 'join:act', 'playerView:toggleFullscreen'])
function ipcChannelAllowed(event: Electron.IpcMainInvokeEvent, channel: string): boolean {
  const id = event.sender.id
  if (playerWindow && !playerWindow.isDestroyed() && playerWindow.webContents.id === id) return PLAYER_VIEW_CHANNELS.has(channel)
  if (joinWindow && !joinWindow.isDestroyed() && joinWindow.webContents.id === id) return JOIN_WINDOW_CHANNELS.has(channel)
  return true
}

const REMOTE_TYPES: Record<string, string> = {
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  webp: 'image/webp',
  gif: 'image/gif',
  svg: 'image/svg+xml',
  mp4: 'video/mp4',
  m4v: 'video/mp4',
  webm: 'video/webm'
}

/** Serves a joined game's files from memory (fetched from the DM's PC only when frames show them). */
function registerRemoteProtocol(): void {
  protocol.handle(REMOTE_SCHEME, async (request) => {
    const url = new URL(request.url)
    if (url.hostname !== 'game') return new Response('Not found', { status: 404 })
    let rel: string
    try {
      rel = url.pathname.replace(/^\/+/, '').split('/').map(decodeURIComponent).join('/')
    } catch {
      return new Response('Not found', { status: 404 })
    }
    const type = REMOTE_TYPES[rel.slice(rel.lastIndexOf('.') + 1).toLowerCase()]
    const data = type ? await game.joinAsset(rel) : null
    if (!data) return new Response('Not found', { status: 404 })
    const media = type!.startsWith('video/') || type === 'image/gif'
    const headers = {
      'Content-Type': type!,
      'X-Content-Type-Options': 'nosniff',
      'Cache-Control': 'no-store',
      'Accept-Ranges': 'bytes',
      ...(media ? MEDIA_CORS : {})
    }
    const range = type!.startsWith('video/') ? byteRange(request.headers.get('range'), data.length) : null
    if (range) {
      return new Response(new Uint8Array(data.subarray(range.start, range.end + 1)), {
        status: 206,
        headers: { ...headers, 'Content-Range': `bytes ${range.start}-${range.end}/${data.length}`, 'Content-Length': String(range.end - range.start + 1) }
      })
    }
    return new Response(new Uint8Array(data), { headers })
  })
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
      // Phase 25: map videos (and handout clips) are streamed in the parts the player asks for.
      const video = videoTypeOf(abs)
      if (video) return videoFileResponse(abs, video, request.headers.get('range'))
      const res = await net.fetch(pathToFileURL(abs).toString())
      // An animated GIF map's frames are decoded from its bytes, fetched by the page.
      if (/\.gif$/i.test(abs) && res.ok) {
        const headers = new Headers(res.headers)
        headers.set('Access-Control-Allow-Origin', MEDIA_CORS['Access-Control-Allow-Origin'])
        return new Response(res.body, { status: res.status, headers })
      }
      return res
    } catch {
      return new Response('Not found', { status: 404 })
    }
  })
}

hardenAllWebContents()
setIpcSenderGuard(isAppUrl)
setIpcChannelGuard(ipcChannelAllowed)

const gotLock = app.requestSingleInstanceLock()
if (!gotLock) {
  app.quit()
} else {
  app.on('second-instance', (_event, argv) => {
    if (mainWindow) {
      if (mainWindow.isMinimized()) mainWindow.restore()
      mainWindow.focus()
    }
    // A clicked invite link starts a second copy, which hands its arguments over and quits.
    game?.offerInvite(argv)
  })

  app.whenReady().then(() => {
    app.setAppUserModelId('com.realmforge.app')
    denyAllPermissions()
    worlds = new WorldManager(app.getPath('userData'), app.getVersion())
    game = new GameService({
      worlds,
      userData: app.getPath('userData'),
      cipher: safeStorage,
      getMainWindow: () => mainWindow,
      openJoinWindow,
      closeJoinWindow,
      getJoinWindow: () => joinWindow
    })
    // Installed builds open `realmforge://` invite links (the installer has no protocol list for NSIS).
    if (app.isPackaged) app.setAsDefaultProtocolClient(INVITE_PROTOCOL)
    registerAssetProtocol()
    registerRemoteProtocol()
    registerIpc({
      worlds,
      getMainWindow: () => mainWindow,
      openPlayerView,
      closePlayerView,
      isPlayerViewOpen: () => !!playerWindow && !playerWindow.isDestroyed(),
      publishPlayerFrame,
      playerFrame: () => playerFrame,
      game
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
    void game?.shutdown()
    connection.close()
  })
}
