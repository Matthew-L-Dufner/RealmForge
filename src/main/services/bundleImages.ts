/**
 * Map images a bundle names by file (`"image": { "file": "Brindle Vale.png" }`), read when the
 * bundle is opened for import (Electron-free, unit-tested). Files are looked up inside one folder
 * only: the bundle's own folder for a single file, the imported folder for a folder import. A path
 * is tried as written (next to the bundle, then from the folder's top), then the file name is
 * looked for anywhere in the folder, with any image extension. Hidden names, `node_modules` and
 * links are never followed; every file is checked to be a real image by its header. Nothing is
 * written. Found images go into the bundle as data URLs (SVG files as markup), so the review and
 * the import see an ordinary bundle.
 */
import fs from 'node:fs'
import path from 'node:path'
import { MAX_BUNDLE_IMAGE_BYTES, bundleImageFile, type BundleMap, type ImportBundle } from '../../shared/importBundle'
import { readImageInfo } from './imageInfo'

/** Limits on reading a bundle's map images and on looking for them by name. */
export const BUNDLE_IMAGE_LIMITS = {
  /** All the images one bundle names, together. */
  totalBytes: 300 * 1024 * 1024,
  /** Folder levels searched for a file name. */
  depth: 6,
  /** Folder entries looked at while searching. */
  entries: 20_000
}

const IMAGE_EXTS = new Set(['png', 'jpg', 'jpeg', 'webp', 'svg'])
const MIME: Record<string, string> = { png: 'image/png', jpg: 'image/jpeg', webp: 'image/webp' }

export interface BundleImagesResult {
  bundle: ImportBundle
  warnings: string[]
  /** The files read, relative to the root folder (with `/`). */
  files: string[]
}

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
function findFile(ref: string, bundleDir: string, root: string, realRoot: string, images: () => string[]): { full: string; others: number } | null {
  const parts = ref.split('/')
  for (const base of [bundleDir, root]) {
    const full = path.join(base, ...parts)
    if (inside(root, realRoot, full) && isPlainFile(full)) return { full, others: 0 }
  }
  const name = lower(parts[parts.length - 1]!)
  const all = images()
  let matches = all.filter((p) => lower(p.split('/').pop()!) === name)
  if (!matches.length) matches = all.filter((p) => lower(stem(p.split('/').pop()!)) === lower(stem(name)))
  if (!matches.length) return null
  const tail = lower(ref)
  matches.sort((a, b) => {
    const ta = lower(a).endsWith(tail) ? 0 : 1
    const tb = lower(b).endsWith(tail) ? 0 : 1
    return ta - tb || a.split('/').length - b.split('/').length || a.localeCompare(b)
  })
  const full = path.join(root, ...matches[0]!.split('/'))
  return inside(root, realRoot, full) && isPlainFile(full) ? { full, others: matches.length - 1 } : null
}

/**
 * Reads the map images a bundle names by file. `bundleFile` is the bundle's path; `root` is the
 * folder files may come from (default: the bundle's folder). A map whose file can't be found or
 * read keeps no image (with a warning), so it updates the world's map of that name if there is one.
 */
export function resolveBundleImages(bundle: ImportBundle, bundleFile: string, root = path.dirname(bundleFile)): BundleImagesResult {
  const warnings: string[] = []
  const files: string[] = []
  if (!bundle.maps.some((m) => m.image && 'file' in m.image)) return { bundle, warnings, files }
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
  /** Each file is read once, however many maps name it. */
  const read = new Map<string, { image: NonNullable<BundleMap['image']> } | { error: string }>()
  const readOne = (full: string, rel: string): { image: NonNullable<BundleMap['image']> } | { error: string } => {
    try {
      const size = fs.statSync(full).size
      if (size > MAX_BUNDLE_IMAGE_BYTES) return { error: `${rel} is larger than 40 MB. Import big maps on the Maps page.` }
      if (total + size > BUNDLE_IMAGE_LIMITS.totalBytes) return { error: `${rel} was not read: the bundle's images are over 300 MB together.` }
      const data = fs.readFileSync(full)
      let info: ReturnType<typeof readImageInfo> = null
      try {
        info = readImageInfo(data)
      } catch {
        info = null // a truncated header
      }
      if (!info) return { error: `${rel} is not a PNG, JPEG, WebP or SVG image.` }
      if (info.format === 'gif') return { error: `${rel} is a GIF; map images must be PNG, JPEG, WebP or SVG.` }
      total += size
      return { image: info.format === 'svg' ? { svg: data.toString('utf8').replace(/^\uFEFF/, '') } : { dataUrl: `data:${MIME[info.format]};base64,${data.toString('base64')}` } }
    } catch (err) {
      return { error: `${rel} could not be read (${err instanceof Error ? err.message : String(err)}).` }
    }
  }
  const maps = bundle.maps.map((m): BundleMap => {
    if (!m.image || !('file' in m.image)) return m
    const fail = (why: string): BundleMap => {
      warnings.push(`Map "${m.name}": ${why}`)
      return { ...m, image: null }
    }
    const ref = bundleImageFile(m.image.file)
    if (!ref) return fail(`"${m.image.file}" is not a file name or a path inside the bundle's folder.`)
    const found = findFile(ref, bundleDir, root, realRoot, images)
    if (!found) return fail(`the image file "${ref}" was not found in "${where}" or the folders inside it.`)
    const rel = path.relative(root, found.full).split(path.sep).join('/')
    if (found.others) warnings.push(`Map "${m.name}": ${found.others + 1} files match "${ref}"; used ${rel}.`)
    let got = read.get(found.full)
    if (!got) read.set(found.full, (got = readOne(found.full, rel)))
    if ('error' in got) return fail(got.error)
    files.push(rel)
    return { ...m, image: got.image }
  })
  return { bundle: { ...bundle, maps }, warnings, files: [...new Set(files)] }
}
