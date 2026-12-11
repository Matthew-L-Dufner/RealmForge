import fs from 'node:fs'
import path from 'node:path'
import type { CampaignInfo, CampaignPatch, RecentWorld, WorldInfo, WorldSession } from '../../shared/domain'
import { connection, openDatabase } from '../db/client'
import {
  buildCampaignPackage,
  duplicateCampaign,
  importCampaignPackage,
  readCampaignFile,
  writeCampaignFile
} from './campaignPackage'
import { deleteAssetFile } from './assetStore'
import * as repo from '../db/repo'
import { ASSET_FOLDERS } from './assetStore'

export const WORLD_DB_FILE = 'world.db'
/** Phase 1 folders stored a single campaign in campaign.db; they open as a world. */
export const LEGACY_DB_FILE = 'campaign.db'
const RECENT_FILE = 'recent-worlds.json'
const LEGACY_RECENT_FILE = 'recent-campaigns.json'
const MAX_RECENT = 10

/** Turns a user-supplied name into a safe Windows/macOS/Linux folder name. */
export function sanitizeFolderName(name: string): string {
  const cleaned = name
    .replace(/[<>:"/\\|?*\u0000-\u001f]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/[. ]+$/, '')
  const reserved = /^(con|prn|aux|nul|com[0-9]|lpt[0-9])$/i
  if (!cleaned || reserved.test(cleaned)) return 'World'
  return cleaned.slice(0, 80)
}

export function isWorldFolder(dir: string): boolean {
  return fs.existsSync(path.join(dir, WORLD_DB_FILE)) || fs.existsSync(path.join(dir, LEGACY_DB_FILE))
}

/** Renames a Phase 1 campaign.db (and its WAL/SHM side files) to world.db. */
function upgradeLegacyFolder(dir: string): void {
  const legacy = path.join(dir, LEGACY_DB_FILE)
  const target = path.join(dir, WORLD_DB_FILE)
  if (fs.existsSync(target) || !fs.existsSync(legacy)) return
  for (const suffix of ['', '-wal', '-shm']) {
    if (fs.existsSync(legacy + suffix)) fs.renameSync(legacy + suffix, target + suffix)
  }
}

/**
 * Owns the lifecycle of the open world folder and the active campaign inside it.
 * Has no Electron dependency so it can be unit-tested; `stateDir` is the app's
 * userData folder in production.
 */
export class WorldManager {
  private activeDir: string | null = null
  private activeCampaign: string | null = null

  constructor(private readonly stateDir: string) {}

  get dir(): string | null {
    return this.activeDir
  }

  get activeCampaignId(): string | null {
    return this.activeCampaign
  }

  requireDir(): string {
    if (!this.activeDir) throw new Error('No world is open')
    return this.activeDir
  }

  /* ------------------------------- worlds ------------------------------- */

  /** Creates a new world folder and opens it on the World Hub (no campaign yet). */
  createWorld(parentDir: string, name: string): WorldSession {
    const trimmed = name.trim()
    if (!trimmed) throw new Error('World name is required')
    const dir = path.join(parentDir, sanitizeFolderName(trimmed))
    if (isWorldFolder(dir)) throw new Error(`A world already exists at ${dir}`)
    if (fs.existsSync(dir) && fs.readdirSync(dir).length > 0) {
      throw new Error(`Folder ${dir} already exists and is not empty`)
    }
    fs.mkdirSync(dir, { recursive: true })
    return this.openInternal(dir, trimmed)
  }

  /** "Jump straight in": creates a world named after the campaign, with that campaign open. */
  quickStartCampaign(parentDir: string, name: string): WorldSession {
    this.createWorld(parentDir, name)
    const campaign = repo.createCampaign(connection.db, { name })
    return this.openCampaign(campaign.id)
  }

  open(dir: string): WorldSession {
    if (!isWorldFolder(dir)) throw new Error(`No ${WORLD_DB_FILE} found in ${dir}`)
    return this.openInternal(dir, path.basename(dir))
  }

  private openInternal(dir: string, fallbackName: string): WorldSession {
    connection.close()
    this.activeDir = null
    this.activeCampaign = null
    upgradeLegacyFolder(dir)
    connection.open(path.join(dir, WORLD_DB_FILE))
    for (const folder of ASSET_FOLDERS) fs.mkdirSync(path.join(dir, folder), { recursive: true })
    repo.ensureWorldRow(connection.db, fallbackName)
    this.activeDir = dir
    const session = this.session()!
    this.touchRecent(session)
    return session
  }

  close(): void {
    connection.close()
    this.activeDir = null
    this.activeCampaign = null
  }

  world(): WorldInfo | null {
    if (!this.activeDir || !connection.isOpen) return null
    const row = repo.getWorldRow(connection.db)
    return row ? { ...row, dir: this.activeDir } : null
  }

  session(): WorldSession | null {
    const world = this.world()
    if (!world) return null
    return { world, campaigns: repo.listCampaigns(connection.db), activeCampaignId: this.activeCampaign }
  }

  updateWorld(patch: { name?: string; description?: string }): WorldInfo {
    const dir = this.requireDir()
    if (patch.name !== undefined && !patch.name.trim()) throw new Error('World name is required')
    const row = repo.updateWorldRow(connection.db, patch)
    this.touchRecent(this.session()!)
    return { ...row, dir }
  }

  /** Writes a consistent snapshot of world.db into `<world>/backups/`. */
  async backup(): Promise<string> {
    const dir = this.requireDir()
    const stamp = new Date().toISOString().replace(/[:.]/g, '-')
    const dest = path.join(dir, 'backups', `world-${stamp}.db`)
    fs.mkdirSync(path.dirname(dest), { recursive: true })
    await connection.sqlite.backup(dest)
    return dest
  }

  /* ------------------------------ campaigns ----------------------------- */

  createCampaign(input: { name: string; description?: string }): CampaignInfo {
    this.requireDir()
    return repo.createCampaign(connection.db, input)
  }

  openCampaign(id: string): WorldSession {
    this.requireDir()
    repo.touchCampaign(connection.db, id)
    this.activeCampaign = id
    const session = this.session()!
    this.touchRecent(session)
    return session
  }

  /** Back to the World Hub. */
  leaveCampaign(): WorldSession {
    this.requireDir()
    this.activeCampaign = null
    return this.session()!
  }

  updateCampaign(id: string, patch: CampaignPatch): CampaignInfo {
    this.requireDir()
    const row = repo.updateCampaign(connection.db, id, patch)
    if (id === this.activeCampaign) this.touchRecent(this.session()!)
    return row
  }

  deleteCampaign(id: string): WorldSession {
    const dir = this.requireDir()
    // The campaign's own handout images go with it (rows cascade with the campaign).
    const images = repo.campaignHandoutImages(connection.db, id)
    repo.deleteCampaign(connection.db, id)
    for (const rel of images) deleteAssetFile(dir, rel)
    if (this.activeCampaign === id) this.activeCampaign = null
    const session = this.session()!
    // Forget it as the "resume" target for this world.
    const recent = this.listRecent().map((r) =>
      r.dir === session.world.dir && r.lastCampaignId === id ? { ...r, lastCampaignId: null, lastCampaignName: null } : r
    )
    this.writeRecent(recent)
    return session
  }

  /* --------------------------- saves & portability ------------------------ */

  /** Writes a `.rfcampaign` file: the campaign, its history and the world content it uses (or the whole world). */
  exportCampaign(id: string, dest: string, opts: { wholeWorld?: boolean } = {}): string {
    const dir = this.requireDir()
    const pkg = buildCampaignPackage(connection.db, dir, id, { wholeWorld: opts.wholeWorld })
    writeCampaignFile(pkg, dest, dir)
    return dest
  }

  /** Adds the campaign in a `.rfcampaign` file to the open world, as a new campaign. */
  importCampaignFile(file: string): CampaignInfo {
    const dir = this.requireDir()
    return importCampaignPackage(connection.db, dir, readCampaignFile(file))
  }

  /** Copies a campaign inside the open world, either whole or branched from one of its saves. */
  duplicateCampaign(id: string, opts: { name: string; fromSaveId?: string | null }): CampaignInfo {
    return duplicateCampaign(connection.db, this.requireDir(), id, opts)
  }

  /**
   * Copies (or moves) a campaign into another world folder, with the world content it uses.
   * The other world is opened next to the current one only for the copy.
   */
  copyCampaignToWorld(
    id: string,
    targetDir: string,
    opts: { move?: boolean; wholeWorld?: boolean } = {}
  ): { campaign: CampaignInfo; worldName: string; session: WorldSession } {
    const dir = this.requireDir()
    if (path.resolve(targetDir) === path.resolve(dir)) throw new Error('That is the world that is open now. Choose another world.')
    if (!isWorldFolder(targetDir)) throw new Error(`No ${WORLD_DB_FILE} found in ${targetDir}`)
    const pkg = buildCampaignPackage(connection.db, dir, id, { wholeWorld: opts.wholeWorld })
    upgradeLegacyFolder(targetDir)
    const target = openDatabase(path.join(targetDir, WORLD_DB_FILE))
    let campaign: CampaignInfo
    let worldName: string
    try {
      for (const folder of ASSET_FOLDERS) fs.mkdirSync(path.join(targetDir, folder), { recursive: true })
      worldName = repo.ensureWorldRow(target.db, path.basename(targetDir)).name
      campaign = importCampaignPackage(target.db, targetDir, pkg)
    } finally {
      try {
        target.sqlite.pragma('wal_checkpoint(TRUNCATE)')
      } catch {
        /* closing anyway */
      }
      target.sqlite.close()
    }
    const session = opts.move ? this.deleteCampaign(id) : this.session()!
    return { campaign, worldName, session }
  }

  /* ---------------------------- recent list ----------------------------- */

  listRecent(): RecentWorld[] {
    const file = path.join(this.stateDir, RECENT_FILE)
    const legacy = path.join(this.stateDir, LEGACY_RECENT_FILE)
    try {
      const source = fs.existsSync(file) ? file : legacy
      const raw = JSON.parse(fs.readFileSync(source, 'utf8')) as unknown
      if (!Array.isArray(raw)) return []
      return raw
        .filter((r) => typeof r?.dir === 'string' && typeof r?.name === 'string' && typeof r?.lastOpenedAt === 'number')
        .map((r) => ({
          name: r.name as string,
          dir: r.dir as string,
          lastOpenedAt: r.lastOpenedAt as number,
          lastCampaignId: typeof r.lastCampaignId === 'string' ? r.lastCampaignId : null,
          lastCampaignName: typeof r.lastCampaignName === 'string' ? r.lastCampaignName : null
        }))
    } catch {
      return []
    }
  }

  removeRecent(dir: string): RecentWorld[] {
    const next = this.listRecent().filter((r) => r.dir !== dir)
    this.writeRecent(next)
    return next
  }

  private touchRecent(session: WorldSession): void {
    const previous = this.listRecent().find((r) => r.dir === session.world.dir)
    const active = session.campaigns.find((c) => c.id === session.activeCampaignId)
    // Remember the last campaign played (keep the previous one while on the hub).
    const last = active ?? session.campaigns.find((c) => c.id === previous?.lastCampaignId)
    const entry: RecentWorld = {
      name: session.world.name,
      dir: session.world.dir,
      lastOpenedAt: Date.now(),
      lastCampaignId: last?.id ?? null,
      lastCampaignName: last?.name ?? null
    }
    this.writeRecent([entry, ...this.listRecent().filter((r) => r.dir !== entry.dir)].slice(0, MAX_RECENT))
  }

  private writeRecent(list: RecentWorld[]): void {
    fs.mkdirSync(this.stateDir, { recursive: true })
    fs.writeFileSync(path.join(this.stateDir, RECENT_FILE), JSON.stringify(list, null, 2))
  }
}
