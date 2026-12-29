/**
 * World backups: `.rfworld` files in the world's backup folder (default `<world>/backups/`, or a
 * folder the DM chooses, e.g. a synced or external drive). Automatic backups run on a schedule
 * while the world is open, are skipped when nothing changed since the newest backup, and only the
 * newest `keep` of them are kept; manual ones stay until deleted. Settings are per world and kept
 * in the app's userData (the folder is a path on this computer). Electron-free, unit-tested.
 */
import fs from 'node:fs'
import path from 'node:path'
import type Database from 'better-sqlite3'
import { BACKUP_INTERVALS, DEFAULT_BACKUP_SETTINGS, type BackupInfo, type BackupOverview, type BackupSettings } from '../../shared/domain'
import { sanitizeFolderName } from './fileNames'
import { inspectLegacyBackup, readWorldManifest, WORLD_FILE_EXTENSION, writeWorldFile } from './worldPackage'

const SETTINGS_FILE = 'backup-settings.json'
/** Database-only copies made by "Back up world" before Phase 11. */
const LEGACY_PATTERN = /^world-.+\.db$/i
const HOUR = 3_600_000

export interface WorldRef {
  id: string
  name: string
  dir: string
}

interface Entry extends BackupInfo {
  fingerprint: string
}

export function normalizeBackupSettings(raw: unknown): BackupSettings {
  const r = (raw && typeof raw === 'object' ? raw : {}) as Partial<BackupSettings>
  const interval = (BACKUP_INTERVALS as readonly number[]).includes(r.intervalHours as number) ? (r.intervalHours as number) : DEFAULT_BACKUP_SETTINGS.intervalHours
  const keep = Number.isInteger(r.keep) && (r.keep as number) >= 1 && (r.keep as number) <= 100 ? (r.keep as number) : DEFAULT_BACKUP_SETTINGS.keep
  const dir = typeof r.dir === 'string' && path.isAbsolute(r.dir) ? r.dir : null
  return { intervalHours: interval, keep, dir, videos: r.videos !== false }
}

/** `2026-12-15 20-31-05` in local time (sortable, safe in file names). */
function stamp(t: number): string {
  const d = new Date(t)
  const p = (n: number) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}-${p(d.getMinutes())}-${p(d.getSeconds())}`
}

const samePath = (a: string, b: string) =>
  process.platform === 'win32' ? path.resolve(a).toLowerCase() === path.resolve(b).toLowerCase() : path.resolve(a) === path.resolve(b)

export class BackupManager {
  /** Manifests read before, by file (re-read when the file's size or time changes). */
  private cache = new Map<string, { mtime: number; size: number; worldId: string | null; entry: Entry | null }>()
  /**
   * Per world folder: when a backup last ran (or found nothing to do) and the last scheduled
   * failure. Keyed by folder as well as id, so two copies of one world keep their own schedule.
   */
  private status = new Map<string, { checkedAt: number | null; lastError: string | null }>()

  private statusKey(world: WorldRef): string {
    const dir = path.resolve(world.dir)
    return `${world.id}\0${process.platform === 'win32' ? dir.toLowerCase() : dir}`
  }

  constructor(
    private readonly stateDir: string,
    private readonly appVersion: string | null = null
  ) {}

  /* ------------------------------- settings ------------------------------ */

  private readAll(): Record<string, unknown> {
    try {
      const raw = JSON.parse(fs.readFileSync(path.join(this.stateDir, SETTINGS_FILE), 'utf8')) as unknown
      return raw && typeof raw === 'object' && !Array.isArray(raw) ? (raw as Record<string, unknown>) : {}
    } catch {
      return {}
    }
  }

  settings(worldId: string): BackupSettings {
    return normalizeBackupSettings(this.readAll()[worldId])
  }

  updateSettings(worldId: string, patch: Partial<BackupSettings>): BackupSettings {
    if (patch.intervalHours !== undefined && !(BACKUP_INTERVALS as readonly number[]).includes(patch.intervalHours)) {
      throw new Error('Choose how often to back up from the list.')
    }
    if (patch.keep !== undefined && !(Number.isInteger(patch.keep) && patch.keep >= 1 && patch.keep <= 100)) {
      throw new Error('Keep between 1 and 100 automatic backups.')
    }
    if (patch.dir !== undefined && patch.dir !== null && (typeof patch.dir !== 'string' || !path.isAbsolute(patch.dir))) {
      throw new Error('Invalid backup folder.')
    }
    if (patch.videos !== undefined && typeof patch.videos !== 'boolean') throw new Error('Invalid backup setting.')
    const all = this.readAll()
    const next = normalizeBackupSettings({ ...this.settings(worldId), ...patch })
    all[worldId] = next
    fs.mkdirSync(this.stateDir, { recursive: true })
    fs.writeFileSync(path.join(this.stateDir, SETTINGS_FILE), JSON.stringify(all, null, 2))
    return next
  }

  defaultDir(world: WorldRef): string {
    return path.join(world.dir, 'backups')
  }

  dirFor(world: WorldRef): string {
    return this.settings(world.id).dir ?? this.defaultDir(world)
  }

  /* -------------------------------- listing ------------------------------ */

  private read(file: string, world: WorldRef, legacyAllowed: boolean): Entry | null {
    let st: fs.Stats
    try {
      st = fs.statSync(file)
    } catch {
      return null
    }
    if (!st.isFile()) return null
    const cached = this.cache.get(file)
    if (cached && cached.mtime === st.mtimeMs && cached.size === st.size) return cached.worldId === world.id ? cached.entry : null
    let worldId: string | null = null
    let entry: Entry | null = null
    try {
      if (file.toLowerCase().endsWith(WORLD_FILE_EXTENSION)) {
        const m = readWorldManifest(file)
        worldId = m.world.id
        entry = {
          file,
          kind: m.kind === 'auto' ? 'auto' : 'manual',
          label: m.label,
          createdAt: m.createdAt || st.mtimeMs,
          bytes: st.size,
          worldName: m.world.name,
          campaigns: m.campaigns.map((c) => c.name),
          fileCount: m.files.length,
          appVersion: m.appVersion,
          fingerprint: m.fingerprint,
          stillsOnly: m.leftOut.length > 0
        }
      } else if (legacyAllowed) {
        const facts = inspectLegacyBackup(file)
        worldId = facts.world.id
        entry = {
          file,
          kind: 'legacy',
          label: 'Database only (older backup)',
          createdAt: Math.round(st.mtimeMs),
          bytes: st.size,
          worldName: facts.world.name,
          campaigns: facts.campaigns.map((c) => c.name),
          fileCount: 0,
          appVersion: null,
          fingerprint: ''
        }
      }
    } catch {
      // Not a backup we can read (damaged, another app's file, from a newer version): leave it out.
    }
    this.cache.set(file, { mtime: st.mtimeMs, size: st.size, worldId, entry })
    return worldId === world.id ? entry : null
  }

  private entries(world: WorldRef): Entry[] {
    const dir = this.dirFor(world)
    const isDefault = samePath(dir, this.defaultDir(world))
    let names: string[]
    try {
      names = fs.readdirSync(dir)
    } catch {
      return []
    }
    const out: Entry[] = []
    for (const name of names) {
      const isWorldFile = name.toLowerCase().endsWith(WORLD_FILE_EXTENSION)
      const isLegacy = isDefault && LEGACY_PATTERN.test(name)
      if (!isWorldFile && !isLegacy) continue
      const e = this.read(path.join(dir, name), world, isLegacy)
      if (e) out.push(e)
    }
    return out.sort((a, b) => b.createdAt - a.createdAt)
  }

  /** The world's backups, newest first. Files of other worlds in the same folder are left out. */
  list(world: WorldRef): BackupInfo[] {
    return this.entries(world).map(({ fingerprint: _f, ...info }) => info)
  }

  find(world: WorldRef, file: string): BackupInfo | null {
    return this.list(world).find((b) => samePath(b.file, file)) ?? null
  }

  private lastActivity(world: WorldRef, backups: BackupInfo[]): number | null {
    const newest = backups.find((b) => b.kind !== 'legacy')?.createdAt ?? null
    const checked = this.status.get(this.statusKey(world))?.checkedAt ?? null
    if (newest === null) return checked
    return checked === null ? newest : Math.max(newest, checked)
  }

  overview(world: WorldRef, now = Date.now()): BackupOverview {
    const settings = this.settings(world.id)
    const dir = this.dirFor(world)
    const defaultDir = this.defaultDir(world)
    const backups = this.list(world)
    const last = this.lastActivity(world, backups)
    const interval = settings.intervalHours * HOUR
    let dirAvailable = samePath(dir, defaultDir)
    try {
      dirAvailable = dirAvailable || fs.statSync(dir).isDirectory()
    } catch {
      /* not reachable */
    }
    return {
      settings,
      dir,
      defaultDir,
      dirAvailable,
      backups,
      totalBytes: backups.reduce((n, b) => n + b.bytes, 0),
      lastBackupAt: backups[0]?.createdAt ?? null,
      nextDueAt: interval > 0 ? (last === null ? now : Math.max(now, last + interval)) : null,
      lastError: this.status.get(this.statusKey(world))?.lastError ?? null
    }
  }

  /** Whether an automatic backup is due (the schedule is on and the interval has passed). */
  due(world: WorldRef, now = Date.now()): boolean {
    const hours = this.settings(world.id).intervalHours
    if (hours <= 0) return false
    const last = this.lastActivity(world, this.list(world))
    return last === null || now - last >= hours * HOUR
  }

  /* ------------------------------- writing ------------------------------- */

  private uniqueFile(dir: string, base: string): string {
    let file = path.join(dir, `${base}${WORLD_FILE_EXTENSION}`)
    for (let n = 2; fs.existsSync(file); n++) file = path.join(dir, `${base} (${n})${WORLD_FILE_EXTENSION}`)
    return file
  }

  /**
   * Writes a backup of the open world. An automatic backup is skipped (returns null) when the
   * world hasn't changed since the newest backup, unless `force` is set; automatic ones are then
   * pruned to the newest `keep`, never touching `protect`.
   */
  async create(
    world: WorldRef,
    sqlite: Database.Database,
    kind: 'manual' | 'auto',
    opts: { label?: string; force?: boolean; now?: number; protect?: string } = {}
  ): Promise<BackupInfo | null> {
    const now = opts.now ?? Date.now()
    const dir = this.dirFor(world)
    const settings = this.settings(world.id)
    if (settings.dir) {
      let ok = false
      try {
        ok = fs.statSync(settings.dir).isDirectory()
      } catch {
        /* missing */
      }
      if (!ok) throw new Error(`The backup folder ${settings.dir} can't be reached. Plug in the drive or choose another folder.`)
    }
    fs.mkdirSync(dir, { recursive: true })
    const previous = kind === 'auto' && !opts.force ? (this.entries(world).find((e) => e.fingerprint)?.fingerprint ?? null) : null
    const file = this.uniqueFile(dir, `${sanitizeFolderName(world.name)} ${stamp(now)}${kind === 'auto' ? ' auto' : ''}`)
    const manifest = await writeWorldFile(sqlite, world.dir, file, {
      kind,
      label: opts.label?.trim().slice(0, 200) ?? '',
      appVersion: this.appVersion,
      skipIfFingerprint: previous,
      // Phase 25: automatic backups may keep map videos' still frames only.
      stillsOnly: kind === 'auto' && !settings.videos,
      now
    })
    const status = this.status.get(this.statusKey(world)) ?? { checkedAt: null, lastError: null }
    this.status.set(this.statusKey(world), { checkedAt: now, lastError: kind === 'auto' ? null : status.lastError })
    if (!manifest) return null
    if (kind === 'auto') this.prune(world, opts.protect)
    return this.find(world, file)
  }

  /** Deletes the oldest automatic backups beyond the `keep` setting. Returns the files removed. */
  prune(world: WorldRef, protect?: string): string[] {
    const keep = this.settings(world.id).keep
    const autos = this.list(world).filter((b) => b.kind === 'auto')
    const removed: string[] = []
    for (const b of autos.slice(keep)) {
      if (protect && samePath(protect, b.file)) continue
      try {
        fs.rmSync(b.file, { force: true })
        removed.push(b.file)
      } catch {
        /* try again next time */
      }
    }
    return removed
  }

  delete(world: WorldRef, file: string): void {
    const b = this.find(world, file)
    if (!b) throw new Error('That backup is no longer there.')
    fs.rmSync(b.file, { force: true })
  }

  /** Runs an automatic backup when one is due. Failures are remembered for the backups panel, not thrown. */
  async runScheduled(world: WorldRef, sqlite: Database.Database, now = Date.now()): Promise<BackupInfo | null> {
    if (!this.due(world, now)) return null
    try {
      return await this.create(world, sqlite, 'auto', { now })
    } catch (err) {
      const status = this.status.get(this.statusKey(world)) ?? { checkedAt: null, lastError: null }
      // Try again at the next check rather than waiting a whole interval.
      this.status.set(this.statusKey(world), { checkedAt: status.checkedAt, lastError: err instanceof Error ? err.message : String(err) })
      return null
    }
  }
}
