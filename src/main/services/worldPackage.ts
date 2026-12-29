/**
 * `.rfworld` files: a whole world in one ZIP, used to export / import a world and for backups.
 *
 *   manifest.json   format + version, kind (export / manual / auto backup), the world, its
 *                   campaigns, the last migration, a fingerprint and the file list
 *   world.db        a consistent copy of the database (SQLite online backup, journal mode DELETE)
 *   files/<path>    every file in the world's maps/, tokens/ and handouts/ folders
 *
 * Backups of the backups/ folder itself are never included.
 */
import crypto from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import Database from 'better-sqlite3'
import { bundledMigrations } from '../db/migrate'
import { ASSET_FOLDERS, resolveAssetPath } from './assetStore'
import { fitsInZip, tooLargeForZip, writeZipAsync, ZipFile, type ZipInput } from './zip'

export const WORLD_FILE_EXTENSION = '.rfworld'
export const WORLD_FORMAT = 'realmforge-world'
export const WORLD_FORMAT_VERSION = 1
const WHAT = 'RealmForge world file'
const DB_ENTRY = 'world.db'
const MANIFEST_ENTRY = 'manifest.json'
const MAX_MANIFEST_BYTES = 32 * 1024 * 1024

export type WorldFileKind = 'export' | 'manual' | 'auto'

export interface WorldFileManifest {
  format: typeof WORLD_FORMAT
  version: number
  kind: WorldFileKind
  /** Why it was made ("Before restore"), or empty. */
  label: string
  createdAt: number
  appVersion: string | null
  world: { id: string; name: string; description: string }
  campaigns: { id: string; name: string }[]
  /** Last migration applied to world.db (null for a database without any). */
  migration: string | null
  /** Same fingerprint = same database and same files: an automatic backup is skipped. */
  fingerprint: string
  dbBytes: number
  /** World-relative paths of the files under files/. */
  files: string[]
  fileBytes: number
  /** Phase 25: map videos left out (an automatic backup of still frames only); restoring keeps the world's own. */
  leftOut: string[]
}

/** A world-relative asset path (`maps/x.png`) that is safe to write under the world folder. */
export function isAssetPath(rel: unknown): rel is string {
  if (typeof rel !== 'string' || rel.includes('\\') || rel.includes('\0')) return false
  const parts = rel.split('/')
  return (
    parts.length >= 2 &&
    (ASSET_FOLDERS as readonly string[]).includes(parts[0]!) &&
    parts.every((p) => p.length > 0 && p !== '.' && p !== '..')
  )
}

/** Every regular file in the world's asset folders, as sorted world-relative paths (symlinks and dotfiles skipped). */
export function listWorldFiles(worldDir: string): { rel: string; abs: string; bytes: number }[] {
  const out: { rel: string; abs: string; bytes: number }[] = []
  const walk = (abs: string, rel: string) => {
    let dirents: fs.Dirent[]
    try {
      dirents = fs.readdirSync(abs, { withFileTypes: true })
    } catch {
      return
    }
    for (const d of dirents) {
      if (d.name.startsWith('.') || d.name.endsWith('.part')) continue
      const childAbs = path.join(abs, d.name)
      const childRel = `${rel}/${d.name}`
      if (d.isDirectory()) walk(childAbs, childRel)
      else if (d.isFile()) out.push({ rel: childRel, abs: childAbs, bytes: fs.statSync(childAbs).size })
    }
  }
  for (const folder of ASSET_FOLDERS) walk(path.join(worldDir, folder), folder)
  return out.sort((a, b) => (a.rel < b.rel ? -1 : a.rel > b.rel ? 1 : 0))
}

function knownMigrations(): Set<string> {
  return new Set(bundledMigrations().map((m) => m.name))
}

interface DbFacts {
  world: { id: string; name: string; description: string }
  campaigns: { id: string; name: string }[]
  migrations: string[]
}

/** Reads the world row, campaigns and applied migrations of a database file (checking it isn't damaged). */
function inspectDatabase(file: string, what: string): DbFacts {
  let db: Database.Database
  try {
    db = new Database(file, { readonly: true, fileMustExist: true })
  } catch {
    throw new Error(`The ${what} has no usable database.`)
  }
  try {
    const ok = db.pragma('quick_check', { simple: true })
    if (ok !== 'ok') throw new Error(`The ${what}'s database is damaged.`)
    const tables = new Set((db.prepare(`SELECT name FROM sqlite_master WHERE type = 'table'`).all() as { name: string }[]).map((r) => r.name))
    if (!tables.has('worlds')) throw new Error(`The ${what} has no RealmForge world in it.`)
    const worlds = db.prepare('SELECT id, name, description FROM worlds').all() as DbFacts['world'][]
    if (worlds.length !== 1) throw new Error(`The ${what} has no RealmForge world in it.`)
    const campaigns = tables.has('campaigns')
      ? (db.prepare('SELECT id, name FROM campaigns ORDER BY created_at, name').all() as DbFacts['campaigns'])
      : []
    const migrations = tables.has('__rf_migrations')
      ? (db.prepare('SELECT name FROM __rf_migrations ORDER BY name').all() as { name: string }[]).map((r) => r.name)
      : []
    return { world: worlds[0]!, campaigns, migrations }
  } finally {
    db.close()
  }
}

function assertCompatible(migrations: (string | null)[]): void {
  const known = knownMigrations()
  if (migrations.some((m) => m !== null && !known.has(m))) {
    throw new Error('This world was saved by a newer version of RealmForge. Update the app to open it.')
  }
}

function removeQuietly(file: string): void {
  try {
    fs.rmSync(file, { force: true })
  } catch {
    /* best effort */
  }
}

export interface WriteWorldOptions {
  kind: WorldFileKind
  label?: string
  appVersion?: string | null
  /** When the new fingerprint equals this one, nothing is written and `null` is returned. */
  skipIfFingerprint?: string | null
  /** Phase 25: leave map videos out (their still frames stay in). */
  stillsOnly?: boolean
  now?: number
}

/** Each map picture's (and still frame's) map name, by world-relative path, read from a database file. */
function mapNames(dbFile: string): Map<string, string> {
  const db = new Database(dbFile, { readonly: true, fileMustExist: true })
  try {
    const cols = (db.prepare(`PRAGMA table_info(maps)`).all() as { name: string }[]).map((c) => c.name)
    const rows = db.prepare(`SELECT name, image_path AS p${cols.includes('poster_path') ? ', poster_path AS still' : ''} FROM maps`).all() as { name: string; p: string; still?: string | null }[]
    const out = new Map<string, string>()
    for (const r of rows) {
      out.set(r.p, r.name)
      if (r.still) out.set(r.still, `${r.name} (still frame)`)
    }
    return out
  } finally {
    db.close()
  }
}

/** World-relative paths of the world's map videos, read from a database file. */
function mapVideoPaths(dbFile: string): Set<string> {
  const db = new Database(dbFile, { readonly: true, fileMustExist: true })
  try {
    const cols = (db.prepare(`PRAGMA table_info(maps)`).all() as { name: string }[]).map((c) => c.name)
    if (!cols.includes('media')) return new Set()
    return new Set((db.prepare(`SELECT image_path AS p FROM maps WHERE media = 'video'`).all() as { p: string }[]).map((r) => r.p))
  } finally {
    db.close()
  }
}

/**
 * Writes a `.rfworld` file from an open world connection. The database is copied with SQLite's
 * online backup (consistent while the app keeps working), then zipped with the asset files.
 */
export async function writeWorldFile(sqlite: Database.Database, worldDir: string, dest: string, opts: WriteWorldOptions): Promise<WorldFileManifest | null> {
  fs.mkdirSync(path.dirname(dest), { recursive: true })
  const snapshot = `${dest}.snapshot`
  const part = `${dest}.part`
  removeQuietly(snapshot)
  try {
    await sqlite.backup(snapshot)
    // A self-contained file: no WAL side files when it is opened elsewhere.
    const copy = new Database(snapshot)
    try {
      copy.pragma('journal_mode = DELETE')
    } finally {
      copy.close()
    }
    const facts = inspectDatabase(snapshot, WHAT)
    const db = await fs.promises.readFile(snapshot)
    const videos = opts.stillsOnly ? mapVideoPaths(snapshot) : new Set<string>()
    const all = listWorldFiles(worldDir)
    const files = all.filter((f) => !videos.has(f.rel))
    const leftOut = all.filter((f) => videos.has(f.rel)).map((f) => f.rel)
    const hash = crypto.createHash('sha256').update(db)
    for (const f of files) hash.update(`\n${f.rel}:${f.bytes}`)
    if (leftOut.length) hash.update(`\nstills:${leftOut.join('\n')}`)
    const fingerprint = hash.digest('hex')
    if (opts.skipIfFingerprint && opts.skipIfFingerprint === fingerprint) return null

    const manifest: WorldFileManifest = {
      format: WORLD_FORMAT,
      version: WORLD_FORMAT_VERSION,
      kind: opts.kind,
      label: opts.label ?? '',
      createdAt: opts.now ?? Date.now(),
      appVersion: opts.appVersion ?? null,
      world: facts.world,
      campaigns: facts.campaigns,
      migration: facts.migrations[facts.migrations.length - 1] ?? null,
      fingerprint,
      dbBytes: db.length,
      files: files.map((f) => f.rel),
      fileBytes: files.reduce((n, f) => n + f.bytes, 0),
      leftOut
    }
    const entries: ZipInput[] = [
      { name: MANIFEST_ENTRY, data: Buffer.from(JSON.stringify(manifest, null, 2), 'utf8') },
      { name: DB_ENTRY, data: db },
      ...files.map((f) => ({ name: `files/${f.rel}`, file: f.abs, store: true }))
    ]
    // Phase 25: map videos can make a world too large for one file: say which maps before writing.
    if (!fitsInZip([{ name: DB_ENTRY, bytes: db.length + 1024 * 1024 }, ...files.map((f) => ({ name: `files/${f.rel}`, bytes: f.bytes }))])) {
      const names = mapNames(snapshot)
      const maps = files.filter((f) => names.has(f.rel)).map((f) => ({ label: names.get(f.rel)!, bytes: f.bytes }))
      const hint =
        opts.kind === 'auto'
          ? 'Turn off “Map videos in automatic backups” in the backup settings, or make those videos smaller (a shorter loop or a lower resolution).'
          : 'Make those videos smaller (a shorter loop or a lower resolution).'
      throw new Error(tooLargeForZip(opts.kind === 'export' ? 'world file' : 'backup', maps, hint))
    }
    await writeZipAsync(part, entries, WHAT)
    await fs.promises.rename(part, dest)
    return manifest
  } finally {
    removeQuietly(snapshot)
    removeQuietly(part)
  }
}

function parseManifest(zip: ZipFile): WorldFileManifest {
  const raw = zip.read(MANIFEST_ENTRY, MAX_MANIFEST_BYTES)
  if (!raw) throw new Error(`Not a ${WHAT}.`)
  let m: Partial<WorldFileManifest>
  try {
    m = JSON.parse(raw.toString('utf8')) as Partial<WorldFileManifest>
  } catch {
    throw new Error(`Not a valid ${WHAT} (the manifest is damaged).`)
  }
  if (m?.format !== WORLD_FORMAT) throw new Error(`Not a ${WHAT}.`)
  if (typeof m.version !== 'number' || m.version > WORLD_FORMAT_VERSION) {
    throw new Error('This world file was made by a newer version of RealmForge. Update the app to open it.')
  }
  if (typeof m.world?.id !== 'string' || typeof m.world.name !== 'string' || !zip.has(DB_ENTRY)) {
    throw new Error(`Not a valid ${WHAT} (the world is missing).`)
  }
  return {
    format: WORLD_FORMAT,
    version: m.version,
    kind: m.kind === 'auto' || m.kind === 'manual' ? m.kind : 'export',
    label: typeof m.label === 'string' ? m.label : '',
    createdAt: typeof m.createdAt === 'number' ? m.createdAt : 0,
    appVersion: typeof m.appVersion === 'string' ? m.appVersion : null,
    world: { id: m.world.id, name: m.world.name, description: typeof m.world.description === 'string' ? m.world.description : '' },
    campaigns: Array.isArray(m.campaigns)
      ? m.campaigns.filter((c) => typeof c?.id === 'string' && typeof c?.name === 'string').map((c) => ({ id: c.id, name: c.name }))
      : [],
    migration: typeof m.migration === 'string' ? m.migration : null,
    fingerprint: typeof m.fingerprint === 'string' ? m.fingerprint : '',
    dbBytes: typeof m.dbBytes === 'number' ? m.dbBytes : 0,
    files: Array.isArray(m.files) ? m.files.filter(isAssetPath) : [],
    fileBytes: typeof m.fileBytes === 'number' ? m.fileBytes : 0,
    leftOut: Array.isArray(m.leftOut) ? m.leftOut.filter(isAssetPath) : []
  }
}

/** Reads and checks a world file's manifest (fast: only the ZIP directory and the manifest are read). */
export function readWorldManifest(file: string): WorldFileManifest {
  const zip = ZipFile.open(file, WHAT)
  try {
    return parseManifest(zip)
  } finally {
    zip.close()
  }
}

/** Checks a database file to be put in place for `worldId` (or any world when null). */
function checkDatabase(file: string, worldId: string | null, what: string): DbFacts {
  const facts = inspectDatabase(file, what)
  assertCompatible(facts.migrations)
  if (worldId && facts.world.id !== worldId) throw new Error(`The ${what} is of another world (${facts.world.name}).`)
  return facts
}

/** Writes the files under files/ into the world folder (missing or different ones only). Returns the paths written. */
function writeAssets(zip: ZipFile, worldDir: string): string[] {
  const written: string[] = []
  for (const name of zip.names()) {
    if (!name.startsWith('files/')) continue
    const rel = name.slice('files/'.length)
    const abs = isAssetPath(rel) ? resolveAssetPath(worldDir, rel) : null
    if (!abs) continue
    const size = zip.sizeOf(name)
    if (fs.existsSync(abs) && fs.statSync(abs).size === size) continue
    fs.mkdirSync(path.dirname(abs), { recursive: true })
    // Copied in parts, so a map video never sits in memory whole.
    if (!zip.extractTo(name, `${abs}.part`)) continue
    fs.renameSync(`${abs}.part`, abs)
    written.push(abs)
  }
  return written
}

function isEmptyDir(dir: string): boolean {
  return !fs.existsSync(dir) || (fs.statSync(dir).isDirectory() && fs.readdirSync(dir).length === 0)
}

/**
 * Gives the world in a database file a new id: the `worlds` row and every `world_id` column
 * (found from the schema, so new world-scoped tables are covered too). Used when an imported
 * world is a second copy of one already on this computer, so the two don't share backups.
 */
export function renewWorldId(dbFile: string, newId: string): void {
  const db = new Database(dbFile)
  try {
    db.pragma('foreign_keys = OFF')
    const old = (db.prepare('SELECT id FROM worlds LIMIT 1').get() as { id: string } | undefined)?.id
    if (!old) throw new Error('The world file has no world in it.')
    const tables = (db.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%'").all() as { name: string }[])
      .map((t) => t.name)
      .filter((t) => (db.prepare(`SELECT name FROM pragma_table_info(?)`).all(t) as { name: string }[]).some((c) => c.name === 'world_id'))
    db.transaction(() => {
      db.prepare('UPDATE worlds SET id = ? WHERE id = ?').run(newId, old)
      for (const t of tables) db.prepare(`UPDATE "${t.replace(/"/g, '""')}" SET world_id = ? WHERE world_id = ?`).run(newId, old)
      if ((db.pragma('foreign_key_check') as unknown[]).length) throw new Error('The world file is damaged (broken references).')
    })()
  } finally {
    db.close()
  }
}

/**
 * Unpacks a world file into a new, empty folder (Import world). The world keeps its id, so its
 * backups still match it (moving to another computer), unless `newId` is given: a second copy of
 * a world already here gets its own id. The folder is removed again if anything fails.
 */
export function extractWorldFile(file: string, targetDir: string, opts: { newId?: string } = {}): WorldFileManifest {
  if (!isEmptyDir(targetDir)) throw new Error(`Folder ${targetDir} already exists and is not empty`)
  const zip = ZipFile.open(file, WHAT)
  const created = !fs.existsSync(targetDir)
  try {
    const manifest = parseManifest(zip)
    assertCompatible([manifest.migration])
    fs.mkdirSync(targetDir, { recursive: true })
    const dbFile = path.join(targetDir, 'world.db')
    fs.writeFileSync(`${dbFile}.part`, zip.read(DB_ENTRY)!)
    checkDatabase(`${dbFile}.part`, manifest.world.id, WHAT)
    if (opts.newId) renewWorldId(`${dbFile}.part`, opts.newId)
    fs.renameSync(`${dbFile}.part`, dbFile)
    writeAssets(zip, targetDir)
    for (const folder of ASSET_FOLDERS) fs.mkdirSync(path.join(targetDir, folder), { recursive: true })
    return opts.newId ? { ...manifest, world: { ...manifest.world, id: opts.newId } } : manifest
  } catch (err) {
    if (created) fs.rmSync(targetDir, { recursive: true, force: true })
    else for (const f of fs.readdirSync(targetDir)) fs.rmSync(path.join(targetDir, f), { recursive: true, force: true })
    throw err
  } finally {
    zip.close()
  }
}

/** Puts a checked database file in place of world.db (and drops stale WAL side files). */
function swapDatabase(worldDir: string, incoming: string): void {
  const dbFile = path.join(worldDir, 'world.db')
  const replaced = `${dbFile}.replaced`
  removeQuietly(replaced)
  for (const side of ['-wal', '-shm']) removeQuietly(dbFile + side)
  const hadDb = fs.existsSync(dbFile)
  if (hadDb) fs.renameSync(dbFile, replaced)
  try {
    fs.renameSync(incoming, dbFile)
  } catch (err) {
    if (hadDb) fs.renameSync(replaced, dbFile)
    throw err
  }
  removeQuietly(replaced)
}

/**
 * Restores a backup over the world in `worldDir`: brings back the files it has (missing or
 * changed ones) and replaces world.db. The world's connection must be closed first. Accepts
 * `.rfworld` files and the database-only `world-*.db` copies of older versions.
 */
export function restoreWorldFile(file: string, worldDir: string, worldId: string): void {
  const incoming = path.join(worldDir, 'world.db.restoring')
  removeQuietly(incoming)
  try {
    if (file.toLowerCase().endsWith(WORLD_FILE_EXTENSION)) {
      const zip = ZipFile.open(file, WHAT)
      try {
        const manifest = parseManifest(zip)
        if (manifest.world.id !== worldId) throw new Error(`This backup is of another world (${manifest.world.name}). Use Import world to open it on its own.`)
        assertCompatible([manifest.migration])
        fs.writeFileSync(incoming, zip.read(DB_ENTRY)!)
        checkDatabase(incoming, worldId, 'backup')
        writeAssets(zip, worldDir)
      } finally {
        zip.close()
      }
    } else {
      fs.copyFileSync(file, incoming)
      checkDatabase(incoming, worldId, 'backup')
    }
    swapDatabase(worldDir, incoming)
  } finally {
    removeQuietly(incoming)
  }
}

/** Facts about a database-only backup made by older versions (`backups/world-*.db`). */
export function inspectLegacyBackup(file: string): DbFacts {
  return inspectDatabase(file, 'backup')
}
