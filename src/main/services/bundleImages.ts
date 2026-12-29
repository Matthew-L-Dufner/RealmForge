/**
 * Images a bundle names by file, read when the bundle is opened for import (Electron-free,
 * unit-tested): map images (`"image": { "file": "Brindle Vale.png" }`), NPC, monster and player
 * character portraits (`"portrait": "art/mira.png"`) and handout images. Files are looked up inside one folder
 * only: the bundle's own folder for a single file, the imported folder for a folder import. A path
 * is tried as written (next to the bundle, then from the folder's top), then the file name is
 * looked for anywhere in the folder, with any image extension. Hidden names, `node_modules` and
 * links are never followed; every file is checked to be a real image by its header. Nothing is
 * written. Found images go into the bundle as data URLs (SVG map files as markup), so the review
 * and the import see an ordinary bundle. Maps may be PNG, JPEG, WebP or SVG; portraits and handouts
 * PNG, JPEG, WebP or GIF.
 * Phase 25: a map may name an MP4/WebM video; it is checked and staged (`videoStage.ts`), not read,
 * and the map gets `{ video: token }`, copied from disk at import.
 */
import fs from 'node:fs'
import path from 'node:path'
import { MAX_BUNDLE_IMAGE_BYTES, bundleImageFile, type BundleHandout, type BundleMap, type BundlePicture, type ImportBundle } from '../../shared/importBundle'
import { readImageInfo, type ImageFormat } from './imageInfo'
import { VIDEO_EXTENSIONS } from './videoInfo'
import { stageVideoFile, videoStage, type VideoStage } from './videoStage'

/** Limits on reading a bundle's images and on looking for them by name. */
export const BUNDLE_IMAGE_LIMITS = {
  /** All the images one bundle names, together. */
  totalBytes: 300 * 1024 * 1024,
  /** Folder levels searched for a file name. */
  depth: 6,
  /** Folder entries looked at while searching. */
  entries: 20_000
}

const VIDEO_EXTS = new Set<string>(VIDEO_EXTENSIONS)
const IMAGE_EXTS = new Set(['png', 'jpg', 'jpeg', 'webp', 'svg', 'gif', ...VIDEO_EXTS])
/** File extensions looked for by name, for map images and for portraits / handout images. */
const MAP_EXTS = new Set(['png', 'jpg', 'jpeg', 'webp', 'svg', 'gif'])
const PICTURE_EXTS = new Set(['png', 'jpg', 'jpeg', 'webp', 'gif'])
const MIME: Record<string, string> = { png: 'image/png', jpg: 'image/jpeg', webp: 'image/webp', gif: 'image/gif' }

export interface BundleImagesResult {
  bundle: ImportBundle
  warnings: string[]
  /** The files read, relative to the root folder (with `/`). */
  files: string[]
}

/** readOne's error for a file whose header is no image's (worded by the caller). */
const NOT_IMAGE = '\0not-an-image'

const lower = (s: string) => s.toLowerCase()
const stem = (name: string) => name.replace(/\.[^.]+$/, '')
const extOf = (name: string) => path.extname(name).slice(1).toLowerCase()

/** `full` is inside `root` (not the root itself), by its path and by its real path. */
function inside(root: string, realRoot: string, full: string): boolean {
  const rel = path.relative(root, full)
  if (!rel || rel.startsWith('..') || path.isAbsolute(rel)) return false
  if (rel.split(path.sep).some((p) => p.startsWith('.') || p === 'node_modules')) return false
  let real: string
  try {
    real = fs.realpathSync(full)
  } catch {
    return false
  }
  const realRel = path.relative(realRoot, real)
  return !!realRel && !realRel.startsWith('..') && !path.isAbsolute(realRel)
}

/** A regular file (not a link) at `full`. */
function isPlainFile(full: string): boolean {
  try {
    return fs.lstatSync(full).isFile()
  } catch {
    return false
  }
}

/** Image files under `root`, relative with `/`, within the search limits. */
function listImages(root: string): string[] {
  const out: string[] = []
  let seen = 0
  const walk = (abs: string, rel: string[]) => {
    if (rel.length > BUNDLE_IMAGE_LIMITS.depth) return
    let entries: fs.Dirent[]
    try {
      entries = fs.readdirSync(abs, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))
    } catch {
      return
    }
    for (const ent of entries) {
      if (++seen > BUNDLE_IMAGE_LIMITS.entries) return
      if (ent.name.startsWith('.') || ent.name === 'node_modules' || ent.isSymbolicLink()) continue
      if (ent.isDirectory()) walk(path.join(abs, ent.name), [...rel, ent.name])
      else if (ent.isFile() && IMAGE_EXTS.has(extOf(ent.name))) out.push([...rel, ent.name].join('/'))
    }
  }
  walk(root, [])
  return out
}

/**
 * The file a reference points to: as written from the bundle's folder or the root, else by name
 * anywhere under the root (the same name first, then the same name with another image extension).
 * Several matches: the one whose path ends like the reference, then the shallowest.
 */
function findFile(ref: string, bundleDir: string, root: string, realRoot: string, images: () => string[], exts: Set<string>): { full: string; others: number } | null {
  const parts = ref.split('/')
  for (const base of [bundleDir, root]) {
    const full = path.join(base, ...parts)
    if (inside(root, realRoot, full) && isPlainFile(full)) return { full, others: 0 }
  }
  const name = lower(parts[parts.length - 1]!)
  const all = images().filter((p) => exts.has(extOf(p)))
  let matches = all.filter((p) => lower(p.split('/').pop()!) === name)
  if (!matches.length) matches = all.filter((p) => lower(stem(p.split('/').pop()!)) === lower(stem(name)))
  if (!matches.length) return null
  const tail = lower(ref)
  // A still picture asked for is found as a still before a GIF (and a GIF as a GIF).
  const moving = (p: string) => (extOf(p) === 'gif' ? 1 : 0)
  const wanted = moving(name)
  matches.sort((a, b) => {
    const ta = lower(a).endsWith(tail) ? 0 : 1
    const tb = lower(b).endsWith(tail) ? 0 : 1
    const ka = moving(a) === wanted ? 0 : 1
    const kb = moving(b) === wanted ? 0 : 1
    return ta - tb || ka - kb || a.split('/').length - b.split('/').length || a.localeCompare(b)
  })
  const full = path.join(root, ...matches[0]!.split('/'))
  return inside(root, realRoot, full) && isPlainFile(full) ? { full, others: matches.length - 1 } : null
}

/** A bundle entry names an image by file. */
const byFile = (img: { file: string } | { dataUrl: string } | { svg: string } | { video: string } | null | undefined): img is { file: string } => !!img && 'file' in img

/**
 * Reads the images a bundle names by file: map images, portraits and handout images. `bundleFile`
 * is the bundle's path; `root` is the folder files may come from (default: the bundle's folder).
 * A map whose file can't be found or read keeps no image (with a warning), so it updates the
 * world's map of that name if there is one; an NPC or character keeps no portrait; a handout
 * keeps its text (or is skipped when it has none).
 */
export function resolveBundleImages(bundle: ImportBundle, bundleFile: string, root = path.dirname(bundleFile), stage: VideoStage = videoStage): BundleImagesResult {
  const warnings: string[] = []
  const files: string[] = []
  const named =
    bundle.maps.some((m) => byFile(m.image)) ||
    bundle.creatures.some((c) => byFile(c.portrait)) ||
    bundle.characters.some((c) => byFile(c.portrait)) ||
    bundle.handouts.some((h) => byFile(h.image))
  if (!named) return { bundle, warnings, files }
  const bundleDir = path.dirname(bundleFile)
  let realRoot: string
  try {
    realRoot = fs.realpathSync(root)
  } catch {
    realRoot = root
  }
  let index: string[] | null = null
  const images = () => (index ??= listImages(root))
  const where = path.basename(root)
  let total = 0
  /** Each file is read once, however many entries name it. */
  const read = new Map<string, { data: Buffer; format: ImageFormat } | { error: string }>()
  const readOne = (full: string, rel: string): { data: Buffer; format: ImageFormat } | { error: string } => {
    try {
      const size = fs.statSync(full).size
      if (size > MAX_BUNDLE_IMAGE_BYTES) return { error: `${rel} is larger than 40 MB.` }
      if (total + size > BUNDLE_IMAGE_LIMITS.totalBytes) return { error: `${rel} was not read: the bundle's images are over 300 MB together.` }
      const data = fs.readFileSync(full)
      let info: ReturnType<typeof readImageInfo> = null
      try {
        info = readImageInfo(data)
      } catch {
        info = null // a truncated header
      }
      if (!info) return { error: NOT_IMAGE }
      total += size
      return { data, format: info.format }
    } catch (err) {
      return { error: `${rel} could not be read (${err instanceof Error ? err.message : String(err)}).` }
    }
  }
  /** The file a reference names, read (or why not; `NOT_IMAGE` when its header isn't an image's). */
  /** The path (relative to the root) each reference was found at. */
  const foundAt = new Map<string, string>()
  const relOf = (file: string) => foundAt.get(file) ?? file
  const load = (label: string, file: string, exts: Set<string>): { data: Buffer; format: ImageFormat; rel: string } | { error: string } => {
    const ref = bundleImageFile(file)
    if (!ref) return { error: `"${file}" is not a file name or a path inside the bundle's folder.` }
    const found = findFile(ref, bundleDir, root, realRoot, images, exts)
    if (!found) return { error: `the image file "${ref}" was not found in "${where}" or the folders inside it.` }
    const rel = path.relative(root, found.full).split(path.sep).join('/')
    foundAt.set(file, rel)
    if (found.others) warnings.push(`${label}: ${found.others + 1} files match "${ref}"; used ${rel}.`)
    let got = read.get(found.full)
    if (!got) read.set(found.full, (got = readOne(found.full, rel)))
    return 'error' in got ? got : { ...got, rel }
  }
  const dataUrl = (data: Buffer, format: ImageFormat) => `data:${MIME[format]};base64,${data.toString('base64')}`

  const maps = bundle.maps.map((m): BundleMap => {
    if (!byFile(m.image)) return m
    const label = `Map "${m.name}"`
    if (VIDEO_EXTS.has(extOf(m.image.file))) {
      // A map video: found like an image, checked and staged (never read into the bundle).
      const ref = bundleImageFile(m.image.file)
      const found = ref ? findFile(ref, bundleDir, root, realRoot, images, VIDEO_EXTS) : null
      if (!ref || !found) {
        warnings.push(`${label}: the video "${ref ?? m.image.file}" was not found in "${where}" or the folders inside it.`)
        return { ...m, image: null }
      }
      const rel = path.relative(root, found.full).split(path.sep).join('/')
      if (found.others) warnings.push(`${label}: ${found.others + 1} files match "${ref}"; used ${rel}.`)
      try {
        const staged = stageVideoFile(found.full, stage)
        files.push(rel)
        return { ...m, image: { video: staged.token } }
      } catch (err) {
        warnings.push(`${label}: ${err instanceof Error ? err.message : String(err)}`)
        return { ...m, image: null }
      }
    }
    const got = load(label, m.image.file, MAP_EXTS)
    let why = 'error' in got ? got.error : ''
    if (why === NOT_IMAGE) why = `${relOf(m.image.file)} is not a PNG, JPEG, WebP, GIF or SVG image.`
    else if ('error' in got && /larger than 40 MB/.test(why)) why = `${why} Import big maps on the Maps page.`
    if (why || 'error' in got) {
      warnings.push(`${label}: ${why}`)
      return { ...m, image: null }
    }
    files.push(got.rel)
    return { ...m, image: got.format === 'svg' ? { svg: got.data.toString('utf8').replace(/^\uFEFF/, '') } : { dataUrl: dataUrl(got.data, got.format) } }
  })
  /** A portrait or handout image read from its file; null (with a warning) when it can't be used. */
  const picture = (label: string, p: BundlePicture): BundlePicture | null => {
    if (!byFile(p)) return p
    const got = load(label, p.file, PICTURE_EXTS)
    let why = 'error' in got ? got.error : got.format === 'svg' ? `${got.rel} is an SVG; portraits and handout images must be PNG, JPEG, WebP or GIF.` : ''
    if (why === NOT_IMAGE) why = `${relOf(p.file)} is not a PNG, JPEG, WebP or GIF image.`
    if (why || 'error' in got) {
      warnings.push(`${label}: ${why}`)
      return null
    }
    files.push(got.rel)
    return { dataUrl: dataUrl(got.data, got.format) }
  }
  const creatures = bundle.creatures.map((c) => {
    if (!byFile(c.portrait)) return c
    const portrait = picture(`${c.kind === 'npc' ? 'NPC' : 'Monster'} "${c.name}"`, c.portrait)
    return portrait ? { ...c, portrait } : { ...c, portrait: null, portraitOnly: false }
  })
  const characters = bundle.characters.map((c) => {
    if (!byFile(c.portrait)) return c
    const portrait = picture(`Player character "${c.name}"`, c.portrait)
    return portrait ? { ...c, portrait } : { ...c, portrait: null, portraitOnly: false }
  })
  const handouts: BundleHandout[] = []
  for (const h of bundle.handouts) {
    if (!byFile(h.image)) {
      handouts.push(h)
      continue
    }
    const image = picture(`Handout "${h.title}"`, h.image)
    if (image) handouts.push({ ...h, kind: 'image', image })
    else if (h.text.trim()) handouts.push({ ...h, kind: 'text', image: null })
    else warnings.push(`Handout "${h.title}" was skipped: it has no text, and its image could not be used.`)
  }
  return { bundle: { ...bundle, maps, creatures, characters, handouts }, warnings, files: [...new Set(files)] }
}
