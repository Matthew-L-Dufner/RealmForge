import { app, BrowserWindow, clipboard, dialog, safeStorage } from 'electron'
import fs from 'node:fs'
import path from 'node:path'
import type { ImportFile } from '../../preload/types'
import { BUNDLE_EXTENSION, normalizeBundle, type DocBlock, type ImportBundle } from '../../shared/importBundle'
import { convertMonsterFile, homebreweryToText, looksLikeHomebrewery, MONSTER_FORMAT_LABEL } from '../../shared/monsterFormats'
import { connection } from '../db/client'
import * as timeline from '../db/timeline'
import { applyBundle } from '../services/bundleImporter'
import { analyzeWithClaude, CLAUDE_MODEL, describeApiError } from '../services/claudeAnalyzer'
import { extractDocx } from '../services/docxText'
import { SecretStore } from '../services/secretStore'
import { handle } from './handle'
import type { MainContext } from './context'

const MAX_IMPORT_BYTES = 200 * 1024 * 1024
export const IMPORT_EXTENSIONS = ['json', 'pdf', 'docx', 'txt', 'md', 'markdown']

/** Plain text / markdown: paragraphs by blank lines, `#` headings. */
export function textToBlocks(text: string): DocBlock[] {
  return text
    .replace(/\r\n?/g, '\n')
    .split(/\n\s*\n/)
    .flatMap((para): DocBlock[] => {
      const lines = para.split('\n').filter((l) => l.trim())
      const out: DocBlock[] = []
      let body: string[] = []
      for (const l of lines) {
        const h = /^(#{1,6})\s+(.+)$/.exec(l.trim())
        if (h) {
          if (body.length) out.push({ text: body.join('\n'), level: 0 })
          body = []
          out.push({ text: h[2]!.trim(), level: h[1]!.length })
        } else body.push(l.trim())
      }
      if (body.length) out.push({ text: body.join('\n'), level: 0 })
      return out
    })
}

const MAX_NOTES = 5000
const MAX_NOTES_BYTES = 50 * 1024 * 1024
const NOTE_EXTENSIONS = new Set(['.md', '.markdown'])
/** Guards against dropping a whole drive: folders deeper than this, or more entries, are not read. */
const MAX_NOTES_DEPTH = 12
const MAX_NOTES_ENTRIES = 50_000

/**
 * Reads every markdown note under a folder (an Obsidian vault or any notes folder). Hidden
 * folders (`.obsidian`, `.trash`, `.git`), `node_modules` and symbolic links are skipped.
 */
export function readNotesFolder(dir: string): ImportFile {
  const fileName = path.basename(dir)
  const notes: { path: string; text: string }[] = []
  const skipped: string[] = []
  let bytes = 0
  let seen = 0
  const walk = (abs: string, rel: string[]) => {
    if (rel.length > MAX_NOTES_DEPTH) return void skipped.push(rel.join('/') + '/')
    const entries = fs.readdirSync(abs, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))
    for (const ent of entries) {
      if (++seen > MAX_NOTES_ENTRIES) throw new Error(`${fileName} has too many files to be a notes folder. Choose the vault or notes folder itself.`)
      if (ent.name.startsWith('.') || ent.name === 'node_modules' || ent.isSymbolicLink()) continue
      const full = path.join(abs, ent.name)
      if (ent.isDirectory()) {
        walk(full, [...rel, ent.name])
        continue
      }
      if (!ent.isFile() || !NOTE_EXTENSIONS.has(path.extname(ent.name).toLowerCase())) continue
      const relPath = [...rel, ent.name].join('/')
      const size = fs.statSync(full).size
      if (notes.length >= MAX_NOTES || bytes + size > MAX_NOTES_BYTES) {
        skipped.push(relPath)
        continue
      }
      bytes += size
      notes.push({ path: relPath, text: fs.readFileSync(full, 'utf8') })
    }
  }
  walk(dir, [])
  if (notes.length === 0) throw new Error(`${fileName} has no markdown (.md) notes.`)
  return { kind: 'notes', fileName, notes, skipped }
}

/** Reads a file chosen for import. Throws user-facing errors. */
export function readImportFile(file: string): ImportFile {
  const fileName = path.basename(file)
  if (fs.statSync(file).isDirectory()) return readNotesFolder(file)
  const ext = path.extname(file).slice(1).toLowerCase()
  const size = fs.statSync(file).size
  if (size > MAX_IMPORT_BYTES) throw new Error(`${fileName} is larger than 200 MB.`)
  if (ext === 'doc') throw new Error('Old .doc files are not supported. Open it in Word and save it as .docx first.')
  if (!IMPORT_EXTENSIONS.includes(ext)) throw new Error(`Can't import .${ext} files. Use a PDF, Word (.docx), text or ${BUNDLE_EXTENSION} file.`)
  const data = fs.readFileSync(file)
  if (ext === 'json') {
    let raw: unknown
    try {
      raw = JSON.parse(data.toString('utf8').replace(/^﻿/, ''))
    } catch {
      throw new Error(`${fileName} is not valid JSON.`)
    }
    const name = fileName.replace(/\.rforge\.json$|\.json$/i, '')
    // Monster files from other tools first; anything else is read as a RealmForge bundle.
    const foreign = convertMonsterFile(raw, name)
    if (foreign) {
      if (foreign.bundle.creatures.length === 0) throw new Error(`${fileName} looks like a ${MONSTER_FORMAT_LABEL[foreign.format]} file, but no creatures could be read from it.`)
      return { kind: 'bundle', fileName, bundle: foreign.bundle, warnings: [`Read as a ${MONSTER_FORMAT_LABEL[foreign.format]} file.`, ...foreign.warnings] }
    }
    const { bundle, warnings } = normalizeBundle(raw)
    if (!bundle.name) bundle.name = name
    return { kind: 'bundle', fileName, bundle, warnings }
  }
  if (ext === 'pdf') {
    if (data.subarray(0, 5).toString('latin1') !== '%PDF-') throw new Error(`${fileName} is not a PDF file.`)
    return { kind: 'pdf', fileName, data: new Uint8Array(data.buffer, data.byteOffset, data.byteLength) }
  }
  if (ext === 'docx') return { kind: 'document', fileName, blocks: extractDocx(data) }
  const text = data.toString('utf8').replace(/^﻿/, '')
  return { kind: 'document', fileName, blocks: textToBlocks(looksLikeHomebrewery(text) ? homebreweryToText(text) : text) }
}

/** Import from documents and bundles, and the optional Claude API analysis. */
export function registerImportIpc(ctx: MainContext): void {
  const { worlds } = ctx
  const secrets = new SecretStore(path.join(app.getPath('userData'), 'claude-api-key.bin'), safeStorage)
  let inFlight: AbortController | null = null
  const status = () => ({ hasKey: !!secrets.get(), persisted: secrets.persisted, model: CLAUDE_MODEL })

  handle('app:copyText', (_e, text) => clipboard.writeText(String(text).slice(0, 2_000_000)))

  handle('import:openFile', async (e) => {
    const win = BrowserWindow.fromWebContents(e.sender) ?? undefined
    const opts: Electron.OpenDialogOptions = {
      title: 'Import into RealmForge',
      properties: ['openFile'],
      filters: [
        { name: 'Documents & bundles', extensions: IMPORT_EXTENSIONS },
        { name: 'RealmForge bundle', extensions: ['json'] },
        { name: 'PDF', extensions: ['pdf'] },
        { name: 'Word', extensions: ['docx'] },
        { name: 'Text', extensions: ['txt', 'md', 'markdown'] }
      ]
    }
    const res = win ? await dialog.showOpenDialog(win, opts) : await dialog.showOpenDialog(opts)
    const file = res.filePaths[0]
    if (res.canceled || !file) return null
    return readImportFile(file)
  })

  handle('import:openFolder', async (e) => {
    const win = BrowserWindow.fromWebContents(e.sender) ?? undefined
    const opts: Electron.OpenDialogOptions = { title: 'Import a notes folder (Obsidian vault or .md files)', properties: ['openDirectory'] }
    const res = win ? await dialog.showOpenDialog(win, opts) : await dialog.showOpenDialog(opts)
    const dir = res.filePaths[0]
    if (res.canceled || !dir) return null
    return readNotesFolder(dir)
  })

  handle('import:readPath', (_e, file) => {
    if (typeof file !== 'string' || !path.isAbsolute(file)) throw new Error('Invalid file path.')
    return readImportFile(file)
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

  handle('ai:analyze', async (_e, text, label) => {
    const key = secrets.get()
    if (!key) throw new Error('Add your Claude API key in Settings › AI import first.')
    inFlight?.abort()
    const ctrl = new AbortController()
    inFlight = ctrl
    try {
      return await analyzeWithClaude(key, String(text), String(label).slice(0, 200), ctrl.signal)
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
