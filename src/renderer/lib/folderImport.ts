/**
 * Folder import (pure, unit-tested): one review list for everything read from a folder. Each row
 * remembers the file it came from; images become maps or handouts; images a note shows, and later
 * entries with the same name as an earlier one, start unticked.
 */
import type { FolderSkip } from '@preload/types'
import { emptyBundle, type DocBlock } from '@shared/importBundle'
import { handoutFromImage, mapFromImage, mapRowState, toReview, type ExistingNames, type ReviewItem, type ReviewKind } from './importReview'
import { floorsFromNames } from './floorNames'

export interface FolderImage {
  /** Path inside the folder, with `/`. */
  path: string
  format: 'png' | 'jpg' | 'webp' | 'gif'
  width: number
  height: number
  dataUrl: string
}

const fileTitle = (path: string) => (path.split('/').pop() ?? path).replace(/\.[^.]+$/, '').trim()
const baseName = (path: string) => (path.split('/').pop() ?? path).toLowerCase()

const HANDOUT_WORDS = /\b(handouts?|letters?|notes?|portraits?|tokens?|art|artwork|illustrations?|pictures?|props?|scroll|poster|wanted|journal)\b/i
const MAP_WORDS = /\b(maps?|battle ?maps?|battlemaps?|floor ?plans?|floors?|levels?|dungeons?|regions?|overland|world ?map|grid|encounter ?maps?|cartography)\b/i
/** A map's longer side is usually at least this many pixels; handouts and portraits are smaller. */
export const MAP_MIN_SIDE = 2000

/**
 * Guesses whether an image is a map or a handout: the file name first, then its folders from the
 * innermost out ("Maps/Letter.png" is a handout), then its size. GIFs are always handouts (maps
 * take PNG, JPEG or WebP).
 */
export function guessImageKind(img: Pick<FolderImage, 'path' | 'format' | 'width' | 'height'>): 'map' | 'handout' {
  const parts = img.path.split('/')
  const names = [fileTitle(img.path), ...parts.slice(0, -1).reverse()].map((p) => p.replace(/[_-]+/g, ' '))
  // A GIF is a handout unless its name or folder says map (an animated GIF map moves on the map).
  if (img.format === 'gif') return names.some((n) => MAP_WORDS.test(n) && !HANDOUT_WORDS.test(n)) ? 'map' : 'handout'
  for (const n of names) {
    if (HANDOUT_WORDS.test(n)) return 'handout'
    if (MAP_WORDS.test(n)) return 'map'
  }
  return Math.max(img.width, img.height) >= MAP_MIN_SIDE ? 'map' : 'handout'
}

/** Review rows for one image, as a map or a handout (the DM can switch between the two). */
export function imageReview(img: FolderImage, existing: ExistingNames, kind = guessImageKind(img)): ReviewItem[] {
  const name = fileTitle(img.path)
  const bundle = emptyBundle(name)
  if (kind === 'map') bundle.maps.push(mapFromImage(name, img.dataUrl))
  else bundle.handouts.push(handoutFromImage(name, img.dataUrl))
  const reason = kind === 'map' ? `${img.width} × ${img.height} image: imported as a map` : `${img.width} × ${img.height} image: imported as a handout`
  return toReview(bundle, [], existing).map((it) => ({ ...it, reason }))
}

/** Phase 25: a map video in a folder (or a single file): Main checked it and keeps it under `token`. */
export interface FolderVideo {
  /** Path inside the folder (or the file's name), with `/`. */
  path: string
  token: string
  format: 'mp4' | 'webm'
  width: number | null
  height: number | null
  duration: number | null
  size: number
  /** A VTT export of the same name gives it a grid, walls and lights. */
  vtt: boolean
}

const sizeText = (bytes: number) => (bytes >= 1024 * 1024 * 1024 ? `${(bytes / 1024 ** 3).toFixed(1)} GB` : `${Math.max(0.1, bytes / 1024 ** 2).toFixed(1)} MB`)
const lengthText = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`

/** What the review says about a map video: its size, length and VTT grid. */
export function videoReason(v: Omit<FolderVideo, 'path' | 'token'>): string {
  const dims = v.width && v.height ? `${v.width} × ${v.height} ` : ''
  const parts = [`${dims}${v.format === 'webm' ? 'WebM' : 'MP4'} video`, sizeText(v.size), v.duration ? lengthText(v.duration) : null].filter(Boolean)
  return `${parts.join(' · ')}: imported as a moving map${v.vtt ? ' with the grid, walls and lights of its VTT file' : ''}`
}

/** Review rows for a map video (always a map: it is copied from disk at import). */
export function videoReview(v: FolderVideo, existing: ExistingNames): ReviewItem[] {
  const name = fileTitle(v.path)
  const bundle = emptyBundle(name)
  bundle.maps.push({ name, image: { video: v.token }, parent: null, grid: null, pins: [], zones: [] })
  return toReview(bundle, [], existing).map((it) => ({ ...it, reason: videoReason(v) }))
}

/** File names of the images notes show (`![[Map.png]]`, `![alt](img/Map.png)`), lower case. */
export function embeddedFiles(notes: { text: string }[]): Set<string> {
  const out = new Set<string>()
  const add = (target: string) => {
    let t = target.trim().split('|')[0]!.split('#')[0]!.trim()
    if (!t || /^[a-z]+:/i.test(t)) return // web links and data URLs
    try {
      t = decodeURIComponent(t)
    } catch {
      // keep it as written
    }
    out.add(baseName(t.replace(/\\/g, '/')))
  }
  for (const n of notes) {
    for (const m of n.text.matchAll(/!\[\[([^\]]+)\]\]/g)) add(m[1]!)
    for (const m of n.text.matchAll(/!\[[^\]]*\]\(\s*<?([^)>]+?)>?(?:\s+"[^"]*")?\s*\)/g)) add(m[1]!)
  }
  return out
}

export const isEmbedded = (path: string, embedded: Set<string>) => embedded.has(baseName(path))

/** One file's rows, before they are combined. */
export interface FolderPart {
  file: string
  items: ReviewItem[]
  /** Rows read from document text (PDF, Word, text): "Analyze with Claude" can replace these. */
  fromDocument?: boolean
  /** An image file's rows (a map or a handout). */
  image?: boolean
}

/** Why an image a folder's bundle or note uses (as a map image, a portrait or a handout's image) starts unticked. */
export const USED_BY_BUNDLE = 'Another file in this folder uses this image (as a map, a portrait or a handout): tick it to import the image on its own too.'

/**
 * The folder image a note or bundle names (`ref`: a path or a file name, any case): the same path,
 * else a file of that name, preferring one whose path ends like the reference, then the shallowest.
 */
export function findFolderImage(ref: string, paths: string[]): string | null {
  const want = ref.replace(/\\/g, '/').replace(/^(\.\/)+/, '').toLowerCase()
  const exact = paths.find((p) => p.toLowerCase() === want)
  if (exact) return exact
  const name = baseName(want)
  const matches = paths.filter((p) => baseName(p) === name)
  matches.sort((a, b) => {
    const ta = a.toLowerCase().endsWith(`/${want}`) ? 0 : 1
    const tb = b.toLowerCase().endsWith(`/${want}`) ? 0 : 1
    return ta - tb || a.split('/').length - b.split('/').length || a.localeCompare(b)
  })
  return matches[0] ?? null
}

/** Bundle entries that share one name space when imported (wiki pages, creatures, …). */
function nameSpace(kind: ReviewKind): string {
  if (kind === 'location' || kind === 'faction' || kind === 'lore' || kind === 'deity' || kind === 'shop' || kind === 'item') return 'wiki'
  if (kind === 'npc' || kind === 'monster') return 'creature'
  return kind
}

/**
 * Combines files' rows into one list with unique uids. A row whose kind and name repeat an earlier
 * row's is unticked (the first one found is kept) and names the file it repeats (`duplicateOf`).
 * Images a bundle or note of the folder uses (`bundleImages`: their paths, any case: map images,
 * portraits, handout images) start unticked and leave their name to the entry that uses them.
 */
export function combineParts(parts: FolderPart[], bundleImages: Set<string> = new Set()): ReviewItem[] {
  const out: ReviewItem[] = []
  const seen = new Map<string, string>()
  const used = new Set([...bundleImages].map((p) => p.toLowerCase()))
  let n = 0
  for (const part of parts) {
    const byBundle = !!part.image && used.has(part.file.toLowerCase())
    for (const it of part.items) {
      if (byBundle) {
        out.push({ ...it, uid: `r${++n}`, file: it.file ?? part.file, include: false, reason: USED_BY_BUNDLE })
        continue
      }
      // Reactions repeat only with the same source, trigger and target.
      const r = it.kind === 'reaction' ? it.source.reaction : undefined
      const key = `${nameSpace(it.kind)}:${it.name.trim().toLowerCase()}${r ? `|${r.trigger}|${r.target.trim().toLowerCase()}` : ''}`
      const file = it.file ?? part.file
      const first = it.name.trim() ? seen.get(key) : undefined
      const row: ReviewItem = { ...it, uid: `r${++n}`, file, fromDocument: part.fromDocument ?? it.fromDocument }
      if (first !== undefined) Object.assign(row, { include: false, duplicateOf: first })
      else if (it.name.trim()) seen.set(key, file)
      out.push(row)
    }
  }
  return out
}


/**
 * Folder images named like the floors of one building ("Old Mill.png", "Old Mill - Loft.png")
 * become one building (Phase 24); a row that was only a floor word takes the building's name.
 */
export function withFloorGuesses(items: ReviewItem[], worldMaps: Set<string>): ReviewItem[] {
  // Maps already in the world count too: they become updates that join the building.
  const rows = items.filter((it) => it.kind === 'map' && it.source.map?.image && !it.updates && !it.duplicateOf && (it.include || it.exists))
  const changes = new Map(floorsFromNames(rows.map((it) => ({ uid: it.uid, name: it.name, file: it.file, map: it.source.map! }))).map((c) => [c.uid, c]))
  if (!changes.size) return items
  return items.map((it) => {
    const c = changes.get(it.uid)
    if (!c) return it
    const { exists, updates } = mapRowState(c.map, c.name, worldMaps)
    const { updates: _old, ...rest } = it
    return { ...rest, name: c.name, source: { ...it.source, map: c.map }, exists, include: !exists && (it.include || !!updates), ...(updates ? { updates } : {}) }
  })
}

/** The folder's document text in one list, each file under a heading with its name (for Claude). */
export function folderBlocks(docs: { file: string; blocks: DocBlock[] }[]): DocBlock[] {
  return docs.flatMap((d) => [{ text: `File: ${d.file}`, level: 1 }, ...d.blocks])
}

/** Skipped files as review notes: one line per reason, naming the first few files. */
export function skippedWarnings(skipped: FolderSkip[], perReason = 3): string[] {
  const byReason = new Map<string, string[]>()
  for (const s of skipped) byReason.set(s.reason, [...(byReason.get(s.reason) ?? []), s.path])
  return [...byReason.entries()].map(([reason, paths]) => {
    const shown = paths.slice(0, perReason).join(', ')
    const more = paths.length > perReason ? ` and ${paths.length - perReason} more` : ''
    return `Skipped ${shown}${more}: ${reason}`
  })
}

/** The note a notes-folder entry came from (entries are named after their note files). */
export function noteFileFor(name: string, notes: { path: string }[]): string | undefined {
  const key = name.trim().toLowerCase()
  return notes.find((n) => fileTitle(n.path).toLowerCase() === key)?.path
}

/** Rough size of a Claude request: about four characters per token. */
export const approxTokens = (chars: number) => Math.round(chars / 4)
