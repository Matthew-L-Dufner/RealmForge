import Database from 'better-sqlite3'
import fs from 'node:fs'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { connection, openDatabase, type DbHandle } from '../src/main/db/client'
import { bundledMigrations } from '../src/main/db/migrate'
import * as repo from '../src/main/db/repo'
import { BackupManager, normalizeBackupSettings, type WorldRef } from '../src/main/services/backupManager'
import { WorldManager } from '../src/main/services/worldManager'
import {
  extractWorldFile,
  isAssetPath,
  listWorldFiles,
  readWorldManifest,
  restoreWorldFile,
  WORLD_FORMAT,
  writeWorldFile
} from '../src/main/services/worldPackage'
import { readZipEntry, writeZip, writeZipAsync, ZipFile } from '../src/main/services/zip'
import { DEFAULT_BACKUP_SETTINGS } from '../src/shared/domain'
import { fakePng, makeTempDir, removeDir } from './helpers'

const HOUR = 3_600_000
let root: string

beforeEach(() => {
  root = makeTempDir('rforge-p11-')
})
afterEach(() => {
  connection.close()
  removeDir(root)
})

/** A world folder with a campaign, a wiki page and a map image, open on its own handle. */
function makeWorld(name = 'Sword Coast'): { dir: string; h: DbHandle; ref: WorldRef } {
  const dir = path.join(root, name)
  for (const f of ['maps', 'tokens', 'handouts']) fs.mkdirSync(path.join(dir, f), { recursive: true })
  const h = openDatabase(path.join(dir, 'world.db'))
  const world = repo.ensureWorldRow(h.db, name)
  repo.createCampaign(h.db, { name: 'Lost Mine' })
  repo.createWikiPage(h.db, { type: 'location', title: 'Phandalin' })
  fs.writeFileSync(path.join(dir, 'maps', 'region.png'), fakePng(40, 30))
  fs.writeFileSync(path.join(dir, 'tokens', 'sildar.png'), fakePng(8, 8))
  return { dir, h, ref: { id: world.id, name: world.name, dir } }
}

const closeHandle = (h: DbHandle) => {
  h.sqlite.pragma('wal_checkpoint(TRUNCATE)')
  h.sqlite.close()
}

describe('zip: async writer and file reader', () => {
  it('round-trips stored and deflated entries and checks their CRC', async () => {
    const file = path.join(root, 'a.zip')
    const big = Buffer.alloc(200_000, 'abc')
    fs.writeFileSync(path.join(root, 'img.bin'), Buffer.from([1, 2, 3, 4, 5]))
    await writeZipAsync(file, [
      { name: 'big.txt', data: big },
      { name: 'files/img.bin', file: path.join(root, 'img.bin'), store: true },
      { name: 'empty', data: Buffer.alloc(0) }
    ])
    const zip = ZipFile.open(file)
    expect(zip.names()).toEqual(['big.txt', 'files/img.bin', 'empty'])
    expect(zip.read('big.txt')!.equals(big)).toBe(true)
    expect([...zip.read('files/img.bin')!]).toEqual([1, 2, 3, 4, 5])
    expect(zip.read('empty')!.length).toBe(0)
    expect(zip.read('missing')).toBeNull()
    expect(zip.sizeOf('big.txt')).toBe(200_000)
    zip.close()
    // The in-memory reader agrees.
    expect(readZipEntry(fs.readFileSync(file), 'files/img.bin')!.length).toBe(5)

    // Damage the stored bytes: both readers refuse them.
    const bytes = fs.readFileSync(file)
    const at = bytes.indexOf(Buffer.from([1, 2, 3, 4, 5]))
    bytes[at + 2] = 99
    fs.writeFileSync(file, bytes)
    const damaged = ZipFile.open(file, 'test file')
    expect(() => damaged.read('files/img.bin')).toThrow(/damaged/)
    damaged.close()
    expect(() => readZipEntry(bytes, 'files/img.bin')).toThrow(/checksum/)
    fs.writeFileSync(file, 'not a zip at all, sorry')
    expect(() => ZipFile.open(file, 'test file')).toThrow(/Not a valid test file/)
  })
})

describe('world files (.rfworld)', () => {
  it('exports a whole world and imports it into a new folder', async () => {
    const { dir, h, ref } = makeWorld()
    const dest = path.join(root, 'out', 'Sword Coast.rfworld')
    const manifest = (await writeWorldFile(h.sqlite, dir, dest, { kind: 'export', appVersion: '0.1.0', now: 1234 }))!
    expect(manifest).toMatchObject({
      format: WORLD_FORMAT,
      kind: 'export',
      createdAt: 1234,
      appVersion: '0.1.0',
      world: { id: ref.id, name: 'Sword Coast' },
      campaigns: [{ name: 'Lost Mine' }],
      migration: bundledMigrations().at(-1)!.name,
      files: ['maps/region.png', 'tokens/sildar.png']
    })
    expect(fs.existsSync(`${dest}.part`) || fs.existsSync(`${dest}.snapshot`)).toBe(false)
    expect(readWorldManifest(dest).fingerprint).toBe(manifest.fingerprint)
    closeHandle(h)

    const target = path.join(root, 'Imported')
    extractWorldFile(dest, target)
    expect(fs.readFileSync(path.join(target, 'maps', 'region.png')).equals(fakePng(40, 30))).toBe(true)
    expect(fs.existsSync(path.join(target, 'handouts'))).toBe(true)
    const copy = openDatabase(path.join(target, 'world.db'))
    expect(repo.getWorldRow(copy.db)!.id).toBe(ref.id)
    expect(repo.listCampaigns(copy.db).map((c) => c.name)).toEqual(['Lost Mine'])
    expect(repo.listWikiPages(copy.db).map((p) => p.title)).toEqual(['Phandalin'])
    expect(copy.sqlite.pragma('journal_mode', { simple: true })).toBe('wal')
    copy.sqlite.close()

    // Only into an empty folder.
    expect(() => extractWorldFile(dest, target)).toThrow(/not empty/)
  })

  it('fingerprints the world: same state, same fingerprint; any change, a new one', async () => {
    const { dir, h } = makeWorld()
    const a = (await writeWorldFile(h.sqlite, dir, path.join(root, 'a.rfworld'), { kind: 'auto' }))!
    const b = (await writeWorldFile(h.sqlite, dir, path.join(root, 'b.rfworld'), { kind: 'auto' }))!
    expect(b.fingerprint).toBe(a.fingerprint)
    // Unchanged: nothing written.
    expect(await writeWorldFile(h.sqlite, dir, path.join(root, 'c.rfworld'), { kind: 'auto', skipIfFingerprint: a.fingerprint })).toBeNull()
    expect(fs.existsSync(path.join(root, 'c.rfworld'))).toBe(false)
    repo.createWikiPage(h.db, { type: 'lore', title: 'The Spellforge' })
    const c = (await writeWorldFile(h.sqlite, dir, path.join(root, 'c.rfworld'), { kind: 'auto', skipIfFingerprint: a.fingerprint }))!
    expect(c.fingerprint).not.toBe(a.fingerprint)
    fs.writeFileSync(path.join(dir, 'handouts', 'letter.png'), fakePng(4, 4))
    const d = (await writeWorldFile(h.sqlite, dir, path.join(root, 'd.rfworld'), { kind: 'auto' }))!
    expect(d.fingerprint).not.toBe(c.fingerprint)
    closeHandle(h)
  })

  it('lists asset files only (no backups, dotfiles or partial files) and checks asset paths', () => {
    const { dir, h } = makeWorld()
    fs.mkdirSync(path.join(dir, 'backups'))
    fs.writeFileSync(path.join(dir, 'backups', 'old.rfworld'), 'x')
    fs.writeFileSync(path.join(dir, 'maps', '.DS_Store'), 'x')
    fs.writeFileSync(path.join(dir, 'maps', 'half.png.part'), 'x')
    fs.mkdirSync(path.join(dir, 'tokens', 'npcs'))
    fs.writeFileSync(path.join(dir, 'tokens', 'npcs', 'a.png'), 'x')
    expect(listWorldFiles(dir).map((f) => f.rel)).toEqual(['maps/region.png', 'tokens/npcs/a.png', 'tokens/sildar.png'])
    expect(isAssetPath('maps/a.png')).toBe(true)
    for (const bad of ['world.db', 'backups/x', 'maps/../world.db', 'maps\\a.png', 'maps/', '../maps/a', 'maps//a']) expect(isAssetPath(bad)).toBe(false)
    closeHandle(h)
  })

  it('refuses files from a newer version and ignores entries outside the asset folders', async () => {
    const { dir, h, ref } = makeWorld()
    const good = path.join(root, 'good.rfworld')
    const manifest = (await writeWorldFile(h.sqlite, dir, good, { kind: 'export' }))!
    closeHandle(h)
    const zip = ZipFile.open(good)
    const db = zip.read('world.db')!
    zip.close()

    const craft = (name: string, m: object, extra: { name: string; data: Buffer }[] = []) => {
      const file = path.join(root, name)
      writeZip(file, [{ name: 'manifest.json', data: Buffer.from(JSON.stringify(m)) }, { name: 'world.db', data: db }, ...extra])
      return file
    }
    expect(() => readWorldManifest(craft('v9.rfworld', { ...manifest, version: 9 }))).toThrow(/newer version/)
    expect(() => extractWorldFile(craft('future.rfworld', { ...manifest, migration: '9999_future' }), path.join(root, 'F'))).toThrow(/newer version/)
    expect(fs.existsSync(path.join(root, 'F'))).toBe(false)
    expect(() => readWorldManifest(craft('other.rfworld', { format: 'something-else' }))).toThrow(/Not a RealmForge world file/)

    const evil = craft('evil.rfworld', manifest, [
      { name: 'files/../evil.txt', data: Buffer.from('x') },
      { name: 'files/maps/../../evil2.txt', data: Buffer.from('x') },
      { name: 'files/world.db', data: Buffer.from('x') },
      { name: 'files/maps/ok.png', data: fakePng(2, 2) }
    ])
    const target = path.join(root, 'Evil')
    extractWorldFile(evil, target)
    expect(fs.existsSync(path.join(root, 'evil.txt')) || fs.existsSync(path.join(root, 'evil2.txt'))).toBe(false)
    expect(fs.readFileSync(path.join(target, 'world.db')).equals(Buffer.from('x'))).toBe(false)
    expect(fs.existsSync(path.join(target, 'maps', 'ok.png'))).toBe(true)
    expect(ref.id).toBe(manifest.world.id)
  })

  it('restores a backup over the world: database swapped, missing files brought back', async () => {
    const { dir, h, ref } = makeWorld()
    const backup = path.join(root, 'b.rfworld')
    await writeWorldFile(h.sqlite, dir, backup, { kind: 'manual' })
    repo.createWikiPage(h.db, { type: 'lore', title: 'Added later' })
    closeHandle(h)
    fs.rmSync(path.join(dir, 'maps', 'region.png'))
    fs.writeFileSync(path.join(dir, 'handouts', 'new.png'), fakePng(2, 2))

    restoreWorldFile(backup, dir, ref.id)
    expect(fs.existsSync(path.join(dir, 'maps', 'region.png'))).toBe(true)
    // Files the backup doesn't have are left alone.
    expect(fs.existsSync(path.join(dir, 'handouts', 'new.png'))).toBe(true)
    expect(fs.readdirSync(dir).filter((f) => f.startsWith('world.db')).sort()).toEqual(['world.db'])
    const after = openDatabase(path.join(dir, 'world.db'))
    expect(repo.listWikiPages(after.db).map((p) => p.title)).toEqual(['Phandalin'])
    closeHandle(after)

    // Another world's backup is refused, and the world is untouched.
    const other = makeWorld('Elsewhere')
    const otherFile = path.join(root, 'other.rfworld')
    await writeWorldFile(other.h.sqlite, other.dir, otherFile, { kind: 'manual' })
    closeHandle(other.h)
    expect(() => restoreWorldFile(otherFile, dir, ref.id)).toThrow(/another world \(Elsewhere\)/)
    expect(fs.readdirSync(dir).filter((f) => f.startsWith('world.db'))).toEqual(['world.db'])
  })

  it('restores the database-only backups of older versions', async () => {
    const { dir, h, ref } = makeWorld()
    const legacy = path.join(dir, 'backups', 'world-2026-01-01T00-00-00-000Z.db')
    fs.mkdirSync(path.dirname(legacy), { recursive: true })
    await h.sqlite.backup(legacy)
    repo.createWikiPage(h.db, { type: 'lore', title: 'Added later' })
    closeHandle(h)
    restoreWorldFile(legacy, dir, ref.id)
    const after = openDatabase(path.join(dir, 'world.db'))
    expect(repo.listWikiPages(after.db).map((p) => p.title)).toEqual(['Phandalin'])
    closeHandle(after)
  })
})

describe('BackupManager', () => {
  it('keeps settings per world on this computer, with checked values', () => {
    const state = path.join(root, 'state')
    const m = new BackupManager(state)
    expect(m.settings('w1')).toEqual(DEFAULT_BACKUP_SETTINGS)
    m.updateSettings('w1', { intervalHours: 6, keep: 3 })
    expect(new BackupManager(state).settings('w1')).toEqual({ intervalHours: 6, keep: 3, dir: null, videos: true })
    expect(m.settings('w2')).toEqual(DEFAULT_BACKUP_SETTINGS)
    expect(() => m.updateSettings('w1', { intervalHours: 5 })).toThrow(/how often/)
    expect(() => m.updateSettings('w1', { keep: 0 })).toThrow(/between 1 and 100/)
    expect(() => m.updateSettings('w1', { dir: 'relative/path' })).toThrow(/Invalid/)
    expect(normalizeBackupSettings({ intervalHours: 'x', keep: 2.5, dir: 3 })).toEqual(DEFAULT_BACKUP_SETTINGS)
  })

  it('lists, skips unchanged automatic backups, prunes old ones and keeps manual ones', async () => {
    const { h, ref } = makeWorld()
    const m = new BackupManager(path.join(root, 'state'), '1.2.3')
    m.updateSettings(ref.id, { keep: 2 })
    const t0 = Date.UTC(2026, 0, 1)
    const manual = (await m.create(ref, h.sqlite, 'manual', { label: 'Before the finale', now: t0 }))!
    expect(manual).toMatchObject({ kind: 'manual', label: 'Before the finale', worldName: 'Sword Coast', campaigns: ['Lost Mine'], fileCount: 2, appVersion: '1.2.3' })
    expect(path.dirname(manual.file)).toBe(path.join(ref.dir, 'backups'))
    // Nothing changed since: the automatic backup is skipped.
    expect(await m.create(ref, h.sqlite, 'auto', { now: t0 + HOUR })).toBeNull()
    const autos = []
    for (let i = 1; i <= 3; i++) {
      repo.createWikiPage(h.db, { type: 'lore', title: `Lore ${i}` })
      autos.push((await m.create(ref, h.sqlite, 'auto', { now: t0 + i * 2 * HOUR }))!)
    }
    const list = m.list(ref)
    expect(list.map((b) => b.kind)).toEqual(['auto', 'auto', 'manual'])
    expect(list.map((b) => b.file)).toEqual([autos[2]!.file, autos[1]!.file, manual.file])
    expect(fs.existsSync(autos[0]!.file)).toBe(false)
    const overview = m.overview(ref, t0 + 7 * HOUR)
    expect(overview).toMatchObject({ dir: path.join(ref.dir, 'backups'), dirAvailable: true, lastBackupAt: t0 + 6 * HOUR, lastError: null })
    expect(overview.totalBytes).toBe(list.reduce((n, b) => n + b.bytes, 0))
    expect(overview.nextDueAt).toBe(t0 + 30 * HOUR)

    m.delete(ref, manual.file)
    expect(m.list(ref).map((b) => b.kind)).toEqual(['auto', 'auto'])
    expect(() => m.delete(ref, path.join(root, 'nope.rfworld'))).toThrow(/no longer there/)
    closeHandle(h)
  })

  it('is due on schedule: right away, then after each interval; never when off', async () => {
    const { h, ref } = makeWorld()
    const m = new BackupManager(path.join(root, 'state'))
    const t0 = Date.UTC(2026, 0, 1)
    expect(m.due(ref, t0)).toBe(true)
    expect(await m.runScheduled(ref, h.sqlite, t0)).not.toBeNull()
    expect(m.due(ref, t0 + 23 * HOUR)).toBe(false)
    expect(await m.runScheduled(ref, h.sqlite, t0 + 23 * HOUR)).toBeNull()
    expect(m.due(ref, t0 + 24 * HOUR)).toBe(true)
    // Unchanged world: the run is skipped but counts, so it isn't retried every few minutes.
    expect(await m.runScheduled(ref, h.sqlite, t0 + 24 * HOUR)).toBeNull()
    expect(m.list(ref)).toHaveLength(1)
    expect(m.due(ref, t0 + 25 * HOUR)).toBe(false)
    m.updateSettings(ref.id, { intervalHours: 0 })
    expect(m.due(ref, t0 + 100 * HOUR)).toBe(false)
    expect(m.overview(ref, t0).nextDueAt).toBeNull()
    closeHandle(h)
  })

  it('keeps the schedule of two copies of one world (same id, other folders) apart', async () => {
    const a = makeWorld('Copy A')
    const b: WorldRef = { ...a.ref, dir: path.join(root, 'Copy B') }
    const m = new BackupManager(path.join(root, 'state'))
    const now = Date.now()
    expect(await m.runScheduled(a.ref, a.h.sqlite, now)).not.toBeNull()
    expect(m.due(a.ref, now + 1000)).toBe(false)
    expect(m.due(b, now + 1000)).toBe(true)
    closeHandle(a.h)
  })

  it('reports an unreachable backup folder instead of failing, and only lists this world', async () => {
    const { h, ref } = makeWorld()
    const other = makeWorld('Elsewhere')
    const shared = path.join(root, 'shared')
    fs.mkdirSync(shared)
    const m = new BackupManager(path.join(root, 'state'))
    m.updateSettings(ref.id, { dir: shared })
    m.updateSettings(other.ref.id, { dir: shared })
    await m.create(ref, h.sqlite, 'manual')
    await m.create(other.ref, other.h.sqlite, 'manual')
    expect(fs.readdirSync(shared)).toHaveLength(2)
    expect(m.list(ref).map((b) => b.worldName)).toEqual(['Sword Coast'])
    fs.writeFileSync(path.join(shared, 'junk.rfworld'), 'not a zip')
    expect(m.list(ref)).toHaveLength(1)

    fs.rmSync(shared, { recursive: true })
    const t = Date.now() + 1000 * HOUR
    expect(await m.runScheduled(ref, h.sqlite, t)).toBeNull()
    expect(m.overview(ref, t)).toMatchObject({ dirAvailable: false, lastError: expect.stringMatching(/can't be reached/) })
    await expect(m.create(ref, h.sqlite, 'manual')).rejects.toThrow(/can't be reached/)
    closeHandle(h)
    closeHandle(other.h)
  })

  it('lists the database-only backups of older versions in the world folder', async () => {
    const { h, ref } = makeWorld()
    fs.mkdirSync(path.join(ref.dir, 'backups'))
    await h.sqlite.backup(path.join(ref.dir, 'backups', 'world-2025-05-05T10-00-00-000Z.db'))
    const m = new BackupManager(path.join(root, 'state'))
    expect(m.list(ref)).toMatchObject([{ kind: 'legacy', fileCount: 0, worldName: 'Sword Coast', campaigns: ['Lost Mine'] }])
    // Legacy backups don't count for the schedule.
    expect(m.due(ref)).toBe(true)
    closeHandle(h)
  })
})

describe('WorldManager: export, import, backups and restore', () => {
  let manager: WorldManager
  beforeEach(() => {
    manager = new WorldManager(path.join(root, 'state'), '0.1.0')
  })
  afterEach(() => manager.close())

  it('exports the open world and imports it as a new world folder (a free name)', async () => {
    const s = manager.quickStartCampaign(root, 'Barovia')
    repo.createWikiPage(connection.db, { type: 'location', title: 'Vallaki' })
    fs.writeFileSync(path.join(s.world.dir, 'maps', 'm.png'), fakePng(5, 5))
    const file = path.join(root, 'exports', 'Barovia.rfworld')
    await manager.exportWorld(file)
    manager.close()

    const imports = path.join(root, 'imports')
    fs.mkdirSync(path.join(imports, 'Barovia'), { recursive: true })
    fs.writeFileSync(path.join(imports, 'Barovia', 'something.txt'), 'taken')
    const opened = await manager.importWorldFile(file, imports)
    expect(opened.world.dir).toBe(path.join(imports, 'Barovia (2)'))
    expect(opened.campaigns.map((c) => c.name)).toEqual(['Barovia'])
    expect(opened.activeCampaignId).toBeNull()
    expect(repo.listWikiPages(connection.db).map((p) => p.title)).toEqual(['Vallaki'])
    expect(fs.existsSync(path.join(opened.world.dir, 'maps', 'm.png'))).toBe(true)
    expect(manager.listRecent()[0]!.dir).toBe(opened.world.dir)

    // The original is still on this computer (recent list), so the copy gets its own id,
    // in the worlds row and every world_id column, with no broken references.
    expect(opened.world.id).not.toBe(s.world.id)
    const sqlite = connection.sqlite
    for (const t of ['campaigns', 'maps', 'wiki_pages', 'creatures', 'random_tables', 'handouts']) {
      expect(sqlite.prepare(`SELECT count(*) AS n FROM ${t} WHERE world_id <> ?`).get(opened.world.id)).toEqual({ n: 0 })
    }
    expect(sqlite.prepare('SELECT count(*) AS n FROM campaigns WHERE world_id = ?').get(opened.world.id)).toEqual({ n: 1 })
    expect(sqlite.pragma('foreign_key_check')).toEqual([])
    manager.close()

    // On another computer (nothing known about the world) the import keeps the id, so the
    // world's old backups still belong to it.
    const elsewhere = new WorldManager(path.join(root, 'state-2'), '0.1.0')
    try {
      const moved = await elsewhere.importWorldFile(file, path.join(root, 'new-pc'))
      expect(moved.world.id).toBe(s.world.id)
    } finally {
      elsewhere.close()
    }
  })

  it('backs up, restores (saving the current state first) and reopens on the World Hub', async () => {
    const s = manager.quickStartCampaign(root, 'Chult')
    repo.createWikiPage(connection.db, { type: 'location', title: 'Port Nyanzaru' })
    const backup = await manager.backup('Session 1')
    expect(backup).toMatchObject({ kind: 'manual', label: 'Session 1' })
    repo.createWikiPage(connection.db, { type: 'location', title: 'Omu' })
    manager.updateCampaign(s.activeCampaignId!, { name: 'Tomb of Annihilation' })

    const restored = await manager.restoreBackup(backup.file)
    expect(restored.activeCampaignId).toBeNull()
    expect(restored.campaigns.map((c) => c.name)).toEqual(['Chult'])
    expect(repo.listWikiPages(connection.db).map((p) => p.title)).toEqual(['Port Nyanzaru'])
    const list = manager.backupOverview().backups
    expect(list.map((b) => [b.kind, b.label])).toEqual([
      ['auto', 'Before restore'],
      ['manual', 'Session 1']
    ])
    // ...which can itself be restored, bringing the later state back.
    await manager.restoreBackup(list[0]!.file, { backupFirst: false })
    expect(repo.listWikiPages(connection.db).map((p) => p.title).sort()).toEqual(['Omu', 'Port Nyanzaru'])
    expect(manager.session()!.campaigns[0]!.name).toBe('Tomb of Annihilation')
    expect(manager.backupOverview().backups).toHaveLength(2)
    await expect(manager.restoreBackup(path.join(root, 'nope.rfworld'))).rejects.toThrow(/no longer there/)
  })

  it('runs scheduled backups only when due, one at a time', async () => {
    manager.quickStartCampaign(root, 'Icewind Dale')
    expect(await manager.runScheduledBackup()).not.toBeNull()
    expect(await manager.runScheduledBackup()).toBeNull()
    // Overlapping requests queue up instead of racing.
    const [a, b] = await Promise.all([manager.backup(), manager.backup()])
    expect(a.file).not.toBe(b.file)
    manager.updateBackupSettings({ intervalHours: 0 })
    expect(await manager.runScheduledBackup(Date.now() + 1000 * HOUR)).toBeNull()
    manager.close()
    expect(await manager.runScheduledBackup()).toBeNull()
  })
})

describe('old database files', () => {
  it('a world.db with WAL side files is copied consistently', async () => {
    const { dir, h } = makeWorld()
    // Uncheckpointed writes live in the WAL: the backup still has them.
    h.sqlite.pragma('wal_autocheckpoint = 0')
    repo.createWikiPage(h.db, { type: 'lore', title: 'In the WAL' })
    const file = path.join(root, 'wal.rfworld')
    await writeWorldFile(h.sqlite, dir, file, { kind: 'manual' })
    const zip = ZipFile.open(file)
    const db = zip.read('world.db')!
    zip.close()
    const check = path.join(root, 'check.db')
    fs.writeFileSync(check, db)
    const c = new Database(check, { readonly: true })
    expect((c.prepare(`SELECT title FROM wiki_pages ORDER BY title`).all() as { title: string }[]).map((r) => r.title)).toEqual(['In the WAL', 'Phandalin'])
    c.close()
    closeHandle(h)
  })
})
