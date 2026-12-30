/**
 * Reading files and folders chosen for import (Electron-free, unit-tested). Nothing here writes:
 * files are only read, and only through the checks below. The renderer turns what is read into
 * an import bundle for review.
 */
import fs from 'node:fs'
import path from 'node:path'
import type { FolderFile, FolderFileType, FolderSkip, ImportFile } from '../../preload/types'
import { BUNDLE_EXTENSION, MAX_BUNDLE_IMAGE_BYTES, emptyBundle, normalizeBundle, type DocBlock } from '../../shared/importBundle'
import { CALENDAR_SOURCE_LABEL, isCalendarFile, isFantasyCalendar, isSimpleCalendar, readCalendar } from '../../shared/calendarImport'
import { markdownToDocBlocks } from '../../shared/docText'
import { convertMonsterFile, homebreweryToText, looksLikeHomebrewery, MONSTER_FORMAT_LABEL } from '../../shared/monsterFormats'
import { foundrySceneBundle, readFoundryScene } from '../../shared/foundryScene'
import { OVERLAY_SCHEMA, isOverlayPack } from '../../shared/speciesOverlay'
import { resolveBundleImages } from './bundleImages'
import { extractDocx } from './docxText'
import { readImageInfo } from './imageInfo'
import { isUnplayableVideoExtension, MAX_MAP_VIDEO_BYTES, unplayableVideoMessage, UNPLAYABLE_VIDEO_EXTENSIONS, VIDEO_EXTENSIONS } from './videoInfo'
import { stageVideoFile, VTT_PAIR_EXTENSIONS } from './videoStage'

export const MAX_IMPORT_BYTES = 200 * 1024 * 1024
export const DOCUMENT_EXTENSIONS = ['json', 'pdf', 'docx', 'txt', 'md', 'markdown']
export const IMAGE_IMPORT_EXTENSIONS = ['png', 'jpg', 'jpeg', 'webp', 'gif']
/** Phase 25: map videos (staged, not read: see `videoStage.ts`). */
export const VIDEO_IMPORT_EXTENSIONS: string[] = [...VIDEO_EXTENSIONS]
export const IMPORT_EXTENSIONS = [...DOCUMENT_EXTENSIONS, ...IMAGE_IMPORT_EXTENSIONS, ...VIDEO_IMPORT_EXTENSIONS]

/** Plain text / markdown: paragraphs by blank lines, `#` headings, emphasis and table markup stripped. */
export function textToBlocks(text: string): DocBlock[] {
  return markdownToDocBlocks(text)
}

const mb = (n: number) => `${Math.round(n / (1024 * 1024))} MB`

/** Reads an image after checking its header: PNG, JPEG, WebP or GIF only (no SVG). */
function readImage(file: string, data: Buffer): ImportFile {
  const fileName = path.basename(file)
  let info: ReturnType<typeof readImageInfo> = null
  try {
    info = readImageInfo(data)
  } catch {
    info = null // a truncated header
  }
  if (!info || info.format === 'svg' || !info.width || !info.height) throw new Error(`${fileName} is not a PNG, JPEG, WebP or GIF image.`)
  if (data.byteLength > MAX_BUNDLE_IMAGE_BYTES) throw new Error(`${fileName} is larger than ${mb(MAX_BUNDLE_IMAGE_BYTES)}. Import big maps on the Maps page.`)
  return { kind: 'image', fileName, format: info.format, width: info.width, height: info.height, data: new Uint8Array(data.buffer, data.byteOffset, data.byteLength) }
}

/**
 * Reads a file chosen for import. Throws user-facing errors. A bundle's map images named by file
 * are read from the bundle's folder, or from `root` (a folder import's folder) when given.
 */
export function readImportFile(file: string, root?: string): ImportFile {
  const fileName = path.basename(file)
  const ext = path.extname(file).slice(1).toLowerCase()
  // Phase 25: a map video is checked and staged, never read whole (it may be up to 1 GB).
  if (VIDEO_IMPORT_EXTENSIONS.includes(ext)) return { kind: 'video', fileName, ...stageVideoFile(file) }
  if (isUnplayableVideoExtension(ext)) throw new Error(unplayableVideoMessage(ext))
  const size = fs.statSync(file).size
  if (size > MAX_IMPORT_BYTES) throw new Error(`${fileName} is larger than 200 MB.`)
  if (ext === 'doc') throw new Error('Old .doc files are not supported. Open it in Word and save it as .docx first.')
  if (!IMPORT_EXTENSIONS.includes(ext)) throw new Error(`Can't import .${ext} files. Use a PDF, Word (.docx), text, image or ${BUNDLE_EXTENSION} file, or a folder.`)
  const data = fs.readFileSync(file)
  if (IMAGE_IMPORT_EXTENSIONS.includes(ext)) return readImage(file, data)
  if (ext === 'json') {
    let raw: unknown
    try {
      raw = JSON.parse(data.toString('utf8').replace(/^\uFEFF/, ''))
    } catch {
      throw new Error(`${fileName} is not valid JSON.`)
    }
    const name = fileName.replace(/\.rforge\.json$|\.overlay\.json$|\.json$/i, '')
    // Species adjustment overlays (.overlay.json: one, a list or { overlays }) become a bundle of overlays.
    if (isOverlayPack(raw)) {
      const { bundle, warnings } = normalizeBundle(raw)
      if (!bundle.name) bundle.name = name
      return { kind: 'bundle', fileName, bundle, warnings: [`Read as species adjustment overlays (${OVERLAY_SCHEMA}).`, ...warnings] }
    }
    // Calendars (Fantasy-Calendar, Simple Calendar, a RealmForge calendar on its own) become a bundle with a calendar.
    if (isFantasyCalendar(raw) || isSimpleCalendar(raw) || (typeof raw === 'object' && raw !== null && Array.isArray((raw as { months?: unknown }).months) && isCalendarFile(raw))) {
      const read = readCalendar(raw)
      if (!read || !read.calendar.months.length) throw new Error(`${fileName} looks like a calendar, but no months could be read from it.`)
      const bundle = emptyBundle(name)
      bundle.calendar = { calendar: read.calendar, today: read.today }
      bundle.events = read.events
      return { kind: 'bundle', fileName, bundle, warnings: [`Read as a ${CALENDAR_SOURCE_LABEL[read.source]}.`, ...read.warnings] }
    }
    // Phase 26: a Foundry VTT scene: its map picture (found by name) with the scene's grid, walls and lights.
    const scene = readFoundryScene(raw, name)
    if (scene) {
      const read = normalizeBundle(foundrySceneBundle(scene))
      const { bundle, warnings, files } = resolveBundleImages(read.bundle, file, root)
      const pictureMissing = bundle.maps[0] && !bundle.maps[0].image
      return {
        kind: 'bundle',
        fileName,
        bundle,
        warnings: [
          'Read as a Foundry VTT scene.',
          ...(pictureMissing ? [`Add the scene’s picture${scene.imageFile ? ` (${scene.imageFile})` : ''} next to it or in the folder; without it the walls go to a map of the same name already in the world.`] : []),
          ...scene.warnings,
          ...read.warnings,
          ...warnings
        ],
        ...(files.length ? { files } : {})
      }
    }
    // Monster files from other tools first; anything else is read as a RealmForge bundle.
    const foreign = convertMonsterFile(raw, name)
    if (foreign) {
      if (foreign.bundle.creatures.length === 0) throw new Error(`${fileName} looks like a ${MONSTER_FORMAT_LABEL[foreign.format]} file, but no creatures could be read from it.`)
      return { kind: 'bundle', fileName, bundle: foreign.bundle, warnings: [`Read as a ${MONSTER_FORMAT_LABEL[foreign.format]} file.`, ...foreign.warnings] }
    }
    const read = normalizeBundle(raw)
    if (!read.bundle.name) read.bundle.name = name
    const { bundle, warnings, files } = resolveBundleImages(read.bundle, file, root)
    return { kind: 'bundle', fileName, bundle, warnings: [...read.warnings, ...warnings], ...(files.length ? { files } : {}) }
  }
  if (ext === 'pdf') {
    if (data.subarray(0, 5).toString('latin1') !== '%PDF-') throw new Error(`${fileName} is not a PDF file.`)
    return { kind: 'pdf', fileName, data: new Uint8Array(data.buffer, data.byteOffset, data.byteLength) }
  }
  if (ext === 'docx') return { kind: 'document', fileName, blocks: extractDocx(data) }
  const text = data.toString('utf8').replace(/^\uFEFF/, '')
  return { kind: 'document', fileName, blocks: textToBlocks(looksLikeHomebrewery(text) ? homebreweryToText(text) : text) }
}

/* --------------------------------- Folders -------------------------------- */

/** Limits that keep a folder import to what a DM's prep folder holds (not a whole drive). */
export const FOLDER_LIMITS = {
  depth: 12,
  entries: 50_000,
  notes: 5000,
  notesBytes: 50 * 1024 * 1024,
  files: 500,
  filesBytes: 2 * 1024 * 1024 * 1024,
  imagesBytes: 300 * 1024 * 1024,
  /** Map videos are listed, not read: they are copied at import. */
  videosBytes: 10 * 1024 * 1024 * 1024
}

const NOTE_EXTENSIONS = new Set(['md', 'markdown'])
const FILE_TYPES: Record<string, FolderFileType> = {
  pdf: 'pdf',
  docx: 'docx',
  txt: 'text',
  json: 'json',
  png: 'image',
  jpg: 'image',
  jpeg: 'image',
  webp: 'image',
  gif: 'image',
  ...Object.fromEntries(VIDEO_EXTENSIONS.map((e) => [e, 'video' as const]))
}

const GOOGLE_DOCS = 'Google Docs file: on this PC it is only a link to the document. Open it in Google Docs and download it as Word (.docx) or PDF, then import that.'
/** Files that can't be imported but deserve a hint on what to do instead. */
const SKIP_REASONS: Record<string, string> = {
  gdoc: GOOGLE_DOCS,
  gsheet: GOOGLE_DOCS,
  gslides: GOOGLE_DOCS,
  gdraw: GOOGLE_DOCS,
  gform: GOOGLE_DOCS,
  gjam: GOOGLE_DOCS,
  gmap: GOOGLE_DOCS,
  gsite: GOOGLE_DOCS,
  doc: 'Old Word format (.doc): open it in Word and save it as .docx.',
  odt: 'Save it as Word (.docx), PDF or text to import it.',
  rtf: 'Save it as Word (.docx), PDF or text to import it.',
  pages: 'Save it as Word (.docx), PDF or text to import it.',
  dd2vtt: 'VTT map: drop it on the Maps page to keep its grid, walls and lights.',
  uvtt: 'VTT map: drop it on the Maps page to keep its grid, walls and lights.',
  df2vtt: 'VTT map: drop it on the Maps page to keep its grid, walls and lights.',
  svg: 'SVG image: import it on the Maps page.',
  rfcampaign: 'Campaign file: use Import campaign… on the Saves page or the World Hub.',
  rfworld: 'World file: use Import world… on the start screen.',
  lnk: 'Shortcut: shortcuts are not followed.',
  url: 'Shortcut: shortcuts are not followed.',
  ...Object.fromEntries(UNPLAYABLE_VIDEO_EXTENSIONS.map((e) => [e, unplayableVideoMessage(e)]))
}
/** System and lock files that are left out without a note. */
const IGNORED = /^(desktop\.ini|thumbs\.db|~\$.*|~.*\.tmp)$/i
const stemOf = (name: string) => name.replace(/\.[^.]+$/, '').toLowerCase()

export interface FolderScan {
  fileName: string
  notes: { path: string; text: string }[]
  files: FolderFile[]
  skipped: FolderSkip[]
}

/**
 * Lists what a folder import can read. Markdown notes are read now (they are small and need each
 * other to resolve `[[links]]`); other files are listed with their type and size and read one at a
 * time later (`readFolderFile`). Hidden files and folders (`.obsidian`, `.git`, `.trash`),
 * `node_modules` and symbolic links are never entered or read. Throws user-facing errors.
 */
export function scanImportFolder(dir: string): FolderScan {
  const fileName = path.basename(dir)
  const notes: FolderScan['notes'] = []
  const files: FolderFile[] = []
  const skipped: FolderSkip[] = []
  const other = new Map<string, number>()
  let notesBytes = 0
  let filesBytes = 0
  let imagesBytes = 0
  let videosBytes = 0
  let seen = 0
  const walk = (abs: string, rel: string[]) => {
    if (rel.length > FOLDER_LIMITS.depth) return void skipped.push({ path: rel.join('/') + '/', reason: 'Folder nested too deep (more than 12 levels).' })
    const entries = fs.readdirSync(abs, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))
    // Phase 25: a VTT export named like a video next to it gives that video map its grid and walls.
    const videoNames = new Map<string, string>()
    for (const ent of entries) if (ent.isFile() && FILE_TYPES[path.extname(ent.name).slice(1).toLowerCase()] === 'video') videoNames.set(stemOf(ent.name), ent.name)
    for (const ent of entries) {
      if (++seen > FOLDER_LIMITS.entries) throw new Error(`${fileName} has too many files. Choose the folder that holds your campaign notes, not a whole drive.`)
      if (ent.name.startsWith('.') || ent.name === 'node_modules' || IGNORED.test(ent.name)) continue
      const relPath = [...rel, ent.name].join('/')
      if (ent.isSymbolicLink()) {
        skipped.push({ path: relPath, reason: 'Link to another place: links are not followed.' })
        continue
      }
      const full = path.join(abs, ent.name)
      if (ent.isDirectory()) {
        walk(full, [...rel, ent.name])
        continue
      }
      if (!ent.isFile()) continue
      const ext = path.extname(ent.name).slice(1).toLowerCase()
      const size = fs.statSync(full).size
      if (NOTE_EXTENSIONS.has(ext)) {
        if (notes.length >= FOLDER_LIMITS.notes || notesBytes + size > FOLDER_LIMITS.notesBytes) {
          skipped.push({ path: relPath, reason: 'Over the limit of 5,000 notes or 50 MB of notes.' })
          continue
        }
        notesBytes += size
        notes.push({ path: relPath, text: fs.readFileSync(full, 'utf8').replace(/^\uFEFF/, '') })
        continue
      }
      const type = FILE_TYPES[ext]
      const video = (VTT_PAIR_EXTENSIONS as readonly string[]).includes(ext) ? videoNames.get(stemOf(ent.name)) : undefined
      if (video) {
        skipped.push({ path: relPath, reason: `Gives the video ${video} its grid, walls and lights.` })
        continue
      }
      if (type === 'video') {
        if (size > MAX_MAP_VIDEO_BYTES) skipped.push({ path: relPath, reason: 'Video larger than 1 GB: make a shorter loop or a smaller video.' })
        else if (files.length >= FOLDER_LIMITS.files || videosBytes + size > FOLDER_LIMITS.videosBytes) skipped.push({ path: relPath, reason: 'Over the folder import’s limit of 500 files or 10 GB of videos.' })
        else {
          videosBytes += size
          files.push({ path: relPath, type, size })
        }
        continue
      }
      if (!type) {
        const reason = SKIP_REASONS[ext]
        if (reason) skipped.push({ path: relPath, reason })
        else other.set(ext, (other.get(ext) ?? 0) + 1)
        continue
      }
      if (size > MAX_IMPORT_BYTES || (type === 'image' && size > MAX_BUNDLE_IMAGE_BYTES)) {
        skipped.push({ path: relPath, reason: type === 'image' ? `Image larger than ${mb(MAX_BUNDLE_IMAGE_BYTES)}: import big maps on the Maps page.` : 'Larger than 200 MB.' })
        continue
      }
      if (files.length >= FOLDER_LIMITS.files || filesBytes + size > FOLDER_LIMITS.filesBytes || (type === 'image' && imagesBytes + size > FOLDER_LIMITS.imagesBytes)) {
        skipped.push({ path: relPath, reason: type === 'image' ? 'Over the folder import’s limit of 300 MB of images.' : 'Over the folder import’s limit of 500 files or 2 GB.' })
        continue
      }
      filesBytes += size
      if (type === 'image') imagesBytes += size
      files.push({ path: relPath, type, size })
    }
  }
  walk(dir, [])
  for (const [ext, n] of [...other.entries()].sort((a, b) => b[1] - a[1])) {
    skipped.push({ path: ext ? `*.${ext}` : 'files without an extension', reason: `${n} file${n === 1 ? '' : 's'} of a kind RealmForge can't import.` })
  }
  if (notes.length === 0 && files.length === 0) {
    // In a synced drive folder the usual cause is Google Docs links: say so first.
    const hint = (skipped.find((s) => s.reason === GOOGLE_DOCS) ?? skipped.find((s) => !s.path.startsWith('*.')))?.reason
    throw new Error(`${fileName} has nothing RealmForge can import (notes, PDFs, Word, text, images, map videos or bundles).${hint ? ` ${hint}` : ''}`)
  }
  return { fileName, notes, files, skipped }
}

/**
 * Reads one file listed by `scanImportFolder(dir)`. The path must stay inside the folder and still
 * be a regular file (not a link) of the listed type; images are checked by their header.
 */
export function readFolderFile(dir: string, file: FolderFile): ImportFile {
  const parts = file.path.split('/')
  if (parts.some((p) => !p || p === '.' || p === '..')) throw new Error('Invalid file path.')
  const full = path.join(dir, ...parts)
  const rel = path.relative(dir, full)
  if (!rel || rel.startsWith('..') || path.isAbsolute(rel)) throw new Error('Invalid file path.')
  const st = fs.lstatSync(full)
  if (!st.isFile()) throw new Error(`${path.basename(full)} is no longer a file.`)
  // A folder on the way may have been swapped for a link since the scan: the real path must still be inside.
  const real = path.relative(fs.realpathSync(dir), fs.realpathSync(full))
  if (!real || real.startsWith('..') || path.isAbsolute(real)) throw new Error('Invalid file path.')
  const ext = path.extname(full).slice(1).toLowerCase()
  if (FILE_TYPES[ext] !== file.type) throw new Error('Invalid file type.')
  return readImportFile(full, dir)
}
