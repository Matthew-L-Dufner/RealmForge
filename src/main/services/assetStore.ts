import { randomUUID } from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'

export const ASSET_FOLDERS = ['maps', 'tokens', 'handouts'] as const
export type AssetFolder = (typeof ASSET_FOLDERS)[number]

/** Converts an OS path relative to the campaign folder into the portable form stored in SQLite. */
export function toPortableRelPath(rel: string): string {
  return rel.split(path.sep).join('/')
}

/** Copies an external file into the campaign folder. Returns the portable relative path. */
export function importAssetFile(campaignDir: string, srcPath: string, folder: AssetFolder, asExt?: string): string {
  const ext = asExt ? `.${asExt.replace(/^\./, '')}` : path.extname(srcPath).toLowerCase()
  const fileName = `${randomUUID()}${ext}`
  const dest = path.join(campaignDir, folder, fileName)
  fs.mkdirSync(path.dirname(dest), { recursive: true })
  fs.copyFileSync(srcPath, dest)
  return toPortableRelPath(path.join(folder, fileName))
}

/** Writes an in-memory asset (e.g. an image extracted from a .dd2vtt) into the campaign folder. */
export function writeAssetBuffer(campaignDir: string, data: Buffer, folder: AssetFolder, ext: string): string {
  const fileName = `${randomUUID()}.${ext.replace(/^\./, '')}`
  const dest = path.join(campaignDir, folder, fileName)
  fs.mkdirSync(path.dirname(dest), { recursive: true })
  fs.writeFileSync(dest, data)
  return toPortableRelPath(path.join(folder, fileName))
}

/**
 * Resolves a portable relative asset path (from a `rforge-asset://` URL) to an absolute
 * path inside the campaign folder. Returns null for anything that escapes the folder.
 */
export function resolveAssetPath(campaignDir: string, relPath: string): string | null {
  let decoded: string
  try {
    decoded = decodeURIComponent(relPath)
  } catch {
    return null
  }
  if (decoded.includes('\0')) return null
  const segments = decoded.split(/[\\/]+/).filter((s) => s.length > 0)
  if (segments.length === 0 || segments.some((s) => s === '..' || s === '.')) return null
  if (path.isAbsolute(decoded) || /^[a-zA-Z]:/.test(segments[0]!)) return null
  const root = path.resolve(campaignDir)
  const resolved = path.resolve(root, ...segments)
  const relative = path.relative(root, resolved)
  if (relative.startsWith('..') || path.isAbsolute(relative)) return null
  return resolved
}

export function deleteAssetFile(campaignDir: string, relPath: string): void {
  const abs = resolveAssetPath(campaignDir, relPath)
  if (abs && fs.existsSync(abs)) fs.rmSync(abs, { force: true })
}
