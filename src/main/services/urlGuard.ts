import path from 'node:path'
import { fileURLToPath } from 'node:url'

export interface UrlGuardOptions {
  /** Vite dev-server origin (`ELECTRON_RENDERER_URL`) when running `npm run dev`, else undefined. */
  devUrl?: string | undefined
  /** Folder holding the bundled renderer pages (`out/renderer`) in production builds. */
  rendererDir: string
}

/**
 * Builds a predicate that answers "is this URL one of RealmForge's own pages?".
 * Used to restrict navigation and to reject IPC calls from any other origin.
 * Electron-free so it can be unit-tested.
 */
export function createUrlGuard({ devUrl, rendererDir }: UrlGuardOptions): (url: string) => boolean {
  const devOrigin = devUrl ? safeOrigin(devUrl) : null
  const root = path.resolve(rendererDir)
  return (url: string): boolean => {
    let parsed: URL
    try {
      parsed = new URL(url)
    } catch {
      return false
    }
    if (devOrigin) return parsed.origin === devOrigin
    if (parsed.protocol !== 'file:') return false
    let file: string
    try {
      file = fileURLToPath(parsed)
    } catch {
      return false
    }
    const rel = path.relative(root, path.resolve(file))
    return rel.length > 0 && !rel.startsWith('..') && !path.isAbsolute(rel)
  }
}

function safeOrigin(url: string): string | null {
  try {
    const origin = new URL(url).origin
    return origin === 'null' ? null : origin
  } catch {
    return null
  }
}
