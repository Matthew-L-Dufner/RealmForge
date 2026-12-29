import { app, BrowserWindow, clipboard, dialog, safeStorage } from 'electron'
import fs from 'node:fs'
import path from 'node:path'
import { randomUUID } from 'node:crypto'
import type { FolderFile, ImportFile } from '../../preload/types'
import { BUNDLE_EXTENSION, normalizeBundle } from '../../shared/importBundle'
import { connection } from '../db/client'
import * as timeline from '../db/timeline'
import { applyBundle } from '../services/bundleImporter'
import { analyzeWithClaude, CLAUDE_MODEL, describeApiError } from '../services/claudeAnalyzer'
import { IMAGE_IMPORT_EXTENSIONS, IMPORT_EXTENSIONS, readFolderFile, readImportFile, scanImportFolder, VIDEO_IMPORT_EXTENSIONS } from '../services/importFiles'
import { SecretStore } from '../services/secretStore'
import { handle } from './handle'
import type { MainContext } from './context'

/** Import from documents and bundles, and the optional Claude API analysis. */
export function registerImportIpc(ctx: MainContext): void {
  const { worlds } = ctx
  const secrets = new SecretStore(path.join(app.getPath('userData'), 'claude-api-key.bin'), safeStorage)
  let inFlight: AbortController | null = null
  const status = () => ({ hasKey: !!secrets.get(), persisted: secrets.persisted, model: CLAUDE_MODEL })

  handle('app:copyText', (_e, text) => clipboard.writeText(String(text).slice(0, 2_000_000)))

  /** The folder being imported: only files listed by its scan can be read, one at a time. */
  let folder: { id: string; dir: string; files: Map<string, FolderFile> } | null = null
  const openFolder = (dir: string): ImportFile => {
    const scan = scanImportFolder(dir)
    const id = randomUUID()
    folder = { id, dir, files: new Map(scan.files.map((f) => [f.path, f])) }
    return { kind: 'folder', id, ...scan }
  }
  const readPath = (file: string): ImportFile => (fs.statSync(file).isDirectory() ? openFolder(file) : readImportFile(file))

  handle('import:openFile', async (e) => {
    const win = BrowserWindow.fromWebContents(e.sender) ?? undefined
    const opts: Electron.OpenDialogOptions = {
      title: 'Import into RealmForge',
      properties: ['openFile'],
      filters: [
        { name: 'Documents, images, map videos & bundles', extensions: IMPORT_EXTENSIONS },
        { name: 'RealmForge bundle', extensions: ['json'] },
        { name: 'PDF', extensions: ['pdf'] },
        { name: 'Word', extensions: ['docx'] },
        { name: 'Text', extensions: ['txt', 'md', 'markdown'] },
        { name: 'Images', extensions: IMAGE_IMPORT_EXTENSIONS },
        { name: 'Map videos (MP4, WebM)', extensions: VIDEO_IMPORT_EXTENSIONS }
      ]
    }
    const res = win ? await dialog.showOpenDialog(win, opts) : await dialog.showOpenDialog(opts)
    const file = res.filePaths[0]
    if (res.canceled || !file) return null
    return readImportFile(file)
  })

  handle('import:openCalendar', async (e) => {
    const win = BrowserWindow.fromWebContents(e.sender) ?? undefined
    const opts: Electron.OpenDialogOptions = {
      title: 'Import a calendar',
      properties: ['openFile'],
      filters: [
        { name: 'Calendars and documents', extensions: ['json', 'docx', 'txt', 'md', 'markdown', 'pdf'] },
        { name: 'Calendar exports (JSON)', extensions: ['json'] },
        { name: 'Documents', extensions: ['docx', 'txt', 'md', 'markdown', 'pdf'] }
      ]
    }
    const res = win ? await dialog.showOpenDialog(win, opts) : await dialog.showOpenDialog(opts)
    const file = res.filePaths[0]
    if (res.canceled || !file) return null
    return readImportFile(file)
  })

  handle('import:openFolder', async (e) => {
    const win = BrowserWindow.fromWebContents(e.sender) ?? undefined
    const opts: Electron.OpenDialogOptions = { title: 'Import a folder', buttonLabel: 'Import folder', properties: ['openDirectory'] }
    const res = win ? await dialog.showOpenDialog(win, opts) : await dialog.showOpenDialog(opts)
    const dir = res.filePaths[0]
    if (res.canceled || !dir) return null
    return openFolder(dir)
  })

  handle('import:readPath', (_e, file) => {
    if (typeof file !== 'string' || !path.isAbsolute(file)) throw new Error('Invalid file path.')
    return readPath(file)
  })

  handle('import:folderFile', (_e, id, rel) => {
    if (!folder || folder.id !== id) throw new Error('This folder import has ended. Choose the folder again.')
    const file = typeof rel === 'string' ? folder.files.get(rel) : undefined
    if (!file) throw new Error('Not part of this folder import.')
    return readFolderFile(folder.dir, file)
  })

  handle('import:apply', (_e, raw) => {
    // The renderer's bundle is validated again here: Main never trusts its shape.
    const { bundle } = normalizeBundle(raw)
    const campaignId = worlds.activeCampaignId
    // An import can touch a lot at once: keep an autosave to go back to.
    if (campaignId) timeline.autoSave(connection.db, campaignId, `Before importing “${bundle.name || 'bundle'}”`)
    return applyBundle(connection.db, worlds.requireDir(), campaignId, bundle)
  })

  handle('import:saveBundle', async (e, raw) => {
    const { bundle } = normalizeBundle(raw)
    const win = BrowserWindow.fromWebContents(e.sender) ?? undefined
    const opts: Electron.SaveDialogOptions = {
      title: 'Save bundle',
      defaultPath: `${(bundle.name || 'import').replace(/[<>:"/\\|?*\x00-\x1f]/g, '_')}${BUNDLE_EXTENSION}`,
      filters: [{ name: 'RealmForge bundle', extensions: ['json'] }]
    }
    const res = win ? await dialog.showSaveDialog(win, opts) : await dialog.showSaveDialog(opts)
    if (res.canceled || !res.filePath) return false
    fs.writeFileSync(res.filePath, JSON.stringify(bundle, null, 2))
    return true
  })

  handle('ai:status', () => status())
  handle('ai:setKey', (_e, key) => {
    const clean = typeof key === 'string' ? key.trim() : ''
    if (clean && !/^sk-ant-[\w-]{10,}$/.test(clean)) throw new Error('That doesn’t look like an Anthropic API key (it starts with “sk-ant-”).')
    secrets.set(clean || null)
    return status()
  })

  handle('ai:analyze', async (_e, text, label, hint) => {
    const key = secrets.get()
    if (!key) throw new Error('Add your Claude API key in Settings › AI import first.')
    inFlight?.abort()
    const ctrl = new AbortController()
    inFlight = ctrl
    try {
      return await analyzeWithClaude(key, String(text), String(label).slice(0, 200), ctrl.signal, typeof hint === 'string' ? hint.slice(0, 500) : '')
    } catch (err) {
      throw new Error(describeApiError(err))
    } finally {
      if (inFlight === ctrl) inFlight = null
    }
  })

  handle('ai:cancel', () => {
    inFlight?.abort()
    inFlight = null
  })
}
