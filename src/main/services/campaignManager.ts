import fs from 'node:fs'
import path from 'node:path'
import type { CampaignInfo, RecentCampaign } from '../../shared/domain'
import { connection } from '../db/client'
import { ensureCampaignRow, getCampaignRow, updateCampaignRow } from '../db/repo'
import { ASSET_FOLDERS } from './assetStore'

export const CAMPAIGN_DB_FILE = 'campaign.db'
const RECENT_FILE = 'recent-campaigns.json'
const MAX_RECENT = 10

/** Turns a campaign name into a safe Windows/macOS/Linux folder name. */
export function sanitizeFolderName(name: string): string {
  const cleaned = name
    .replace(/[<>:"/\\|?*\u0000-\u001f]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/[. ]+$/, '')
  const reserved = /^(con|prn|aux|nul|com[0-9]|lpt[0-9])$/i
  if (!cleaned || reserved.test(cleaned)) return 'Campaign'
  return cleaned.slice(0, 80)
}

export function isCampaignFolder(dir: string): boolean {
  return fs.existsSync(path.join(dir, CAMPAIGN_DB_FILE))
}

/**
 * Owns the lifecycle of the active campaign folder. Has no Electron dependency so it
 * can be unit-tested; `stateDir` is the app's userData folder in production.
 */
export class CampaignManager {
  private activeDir: string | null = null

  constructor(private readonly stateDir: string) {}

  get dir(): string | null {
    return this.activeDir
  }

  requireDir(): string {
    if (!this.activeDir) throw new Error('No campaign is open')
    return this.activeDir
  }

  create(parentDir: string, name: string): CampaignInfo {
    const trimmed = name.trim()
    if (!trimmed) throw new Error('Campaign name is required')
    const dir = path.join(parentDir, sanitizeFolderName(trimmed))
    if (isCampaignFolder(dir)) throw new Error(`A campaign already exists at ${dir}`)
    if (fs.existsSync(dir) && fs.readdirSync(dir).length > 0) {
      throw new Error(`Folder ${dir} already exists and is not empty`)
    }
    fs.mkdirSync(dir, { recursive: true })
    for (const folder of ASSET_FOLDERS) fs.mkdirSync(path.join(dir, folder), { recursive: true })
    return this.openInternal(dir, trimmed)
  }

  open(dir: string): CampaignInfo {
    if (!isCampaignFolder(dir)) throw new Error(`No ${CAMPAIGN_DB_FILE} found in ${dir}`)
    return this.openInternal(dir, path.basename(dir))
  }

  private openInternal(dir: string, fallbackName: string): CampaignInfo {
    connection.open(path.join(dir, CAMPAIGN_DB_FILE))
    for (const folder of ASSET_FOLDERS) fs.mkdirSync(path.join(dir, folder), { recursive: true })
    ensureCampaignRow(connection.db, fallbackName)
    this.activeDir = dir
    const info = this.info()!
    this.touchRecent(info)
    return info
  }

  close(): void {
    connection.close()
    this.activeDir = null
  }

  info(): CampaignInfo | null {
    if (!this.activeDir || !connection.isOpen) return null
    const row = getCampaignRow(connection.db)
    if (!row) return null
    return { ...row, dir: this.activeDir }
  }

  update(patch: { name?: string; description?: string }): CampaignInfo {
    const dir = this.requireDir()
    const row = updateCampaignRow(connection.db, patch)
    const info = { ...row, dir }
    this.touchRecent(info)
    return info
  }

  /** Writes a consistent snapshot of campaign.db into `<campaign>/backups/`. */
  async backup(): Promise<string> {
    const dir = this.requireDir()
    const stamp = new Date().toISOString().replace(/[:.]/g, '-')
    const dest = path.join(dir, 'backups', `campaign-${stamp}.db`)
    fs.mkdirSync(path.dirname(dest), { recursive: true })
    await connection.sqlite.backup(dest)
    return dest
  }

  /* ---------------------------- recent list ---------------------------- */

  listRecent(): RecentCampaign[] {
    try {
      const raw = JSON.parse(fs.readFileSync(path.join(this.stateDir, RECENT_FILE), 'utf8')) as unknown
      if (!Array.isArray(raw)) return []
      return raw.filter(
        (r): r is RecentCampaign =>
          typeof r?.dir === 'string' && typeof r?.name === 'string' && typeof r?.lastOpenedAt === 'number'
      )
    } catch {
      return []
    }
  }

  removeRecent(dir: string): RecentCampaign[] {
    const next = this.listRecent().filter((r) => r.dir !== dir)
    this.writeRecent(next)
    return next
  }

  private touchRecent(info: CampaignInfo): void {
    const next = [
      { name: info.name, dir: info.dir, lastOpenedAt: Date.now() },
      ...this.listRecent().filter((r) => r.dir !== info.dir)
    ].slice(0, MAX_RECENT)
    this.writeRecent(next)
  }

  private writeRecent(list: RecentCampaign[]): void {
    fs.mkdirSync(this.stateDir, { recursive: true })
    fs.writeFileSync(path.join(this.stateDir, RECENT_FILE), JSON.stringify(list, null, 2))
  }
}
