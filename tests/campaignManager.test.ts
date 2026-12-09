import fs from 'node:fs'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { connection } from '../src/main/db/client'
import * as repo from '../src/main/db/repo'
import { CampaignManager, sanitizeFolderName } from '../src/main/services/campaignManager'
import { importMapFiles } from '../src/main/services/mapImporter'
import { fakePng, makeTempDir, removeDir } from './helpers'

let root: string
let manager: CampaignManager

beforeEach(() => {
  root = makeTempDir()
  manager = new CampaignManager(path.join(root, 'state'))
})
afterEach(() => {
  manager.close()
  removeDir(root)
})

describe('sanitizeFolderName', () => {
  it('strips illegal Windows characters and reserved names', () => {
    expect(sanitizeFolderName('Curse of Strahd: Part 1?')).toBe('Curse of Strahd Part 1')
    expect(sanitizeFolderName('  trailing dots... ')).toBe('trailing dots')
    expect(sanitizeFolderName('CON')).toBe('Campaign')
    expect(sanitizeFolderName('***')).toBe('Campaign')
  })
})

describe('CampaignManager', () => {
  it('creates a self-contained campaign folder', () => {
    const info = manager.create(root, 'Lost Mine of Phandelver')
    const dir = path.join(root, 'Lost Mine of Phandelver')
    expect(info.dir).toBe(dir)
    expect(info.name).toBe('Lost Mine of Phandelver')
    for (const f of ['campaign.db', 'maps', 'tokens', 'handouts']) expect(fs.existsSync(path.join(dir, f))).toBe(true)
    expect(manager.listRecent()[0]).toMatchObject({ dir, name: 'Lost Mine of Phandelver' })
    expect(() => manager.create(root, 'Lost Mine of Phandelver')).toThrow(/already exists/)
  })

  it('switches campaigns cleanly (closes previous connection)', () => {
    const a = manager.create(root, 'Alpha')
    const m = repo.insertMap(connection.db, {
      name: 'A-map',
      parentMapId: null,
      kind: 'image',
      imagePath: 'maps/x.png',
      width: 1,
      height: 1,
      gridType: 'square',
      gridVisible: true,
      gridSize: 70,
      gridOffsetX: 0,
      gridOffsetY: 0,
      gridColor: '#fff',
      gridOpacity: 0.2,
      distancePerCell: 5,
      distanceUnit: 'ft',
      vtt: null
    })
    manager.create(root, 'Beta')
    expect(repo.listMaps(connection.db)).toEqual([])
    const reopened = manager.open(a.dir)
    expect(reopened.id).toBe(a.id)
    expect(repo.listMaps(connection.db).map((x) => x.id)).toEqual([m.id])
    expect(manager.listRecent().map((r) => r.name)).toEqual(['Alpha', 'Beta'])
  })

  it('updates name/description and backs up the database', async () => {
    manager.create(root, 'Gamma')
    expect(manager.update({ name: 'Gamma Prime' }).name).toBe('Gamma Prime')
    const backup = await manager.backup()
    expect(fs.existsSync(backup)).toBe(true)
  })

  it('refuses to open folders without campaign.db', () => {
    expect(() => manager.open(root)).toThrow(/campaign\.db/)
  })

  it('imports image and VTT maps into the campaign', () => {
    const info = manager.create(root, 'Delta')
    const png = path.join(root, 'Town Square.png')
    fs.writeFileSync(png, fakePng(1200, 800))
    const vtt = path.join(root, 'Dungeon.dd2vtt')
    fs.writeFileSync(
      vtt,
      JSON.stringify({
        format: 0.3,
        resolution: { map_origin: { x: 0, y: 0 }, map_size: { x: 4, y: 3 }, pixels_per_grid: 256 },
        line_of_sight: [[{ x: 0, y: 0 }, { x: 4, y: 0 }]],
        portals: [],
        lights: [],
        image: fakePng(1024, 768).toString('base64')
      })
    )
    const bad = path.join(root, 'notes.txt')
    fs.writeFileSync(bad, 'hello')

    const res = importMapFiles(info.dir, connection.db, [png, vtt, bad])
    expect(res.errors).toEqual([{ file: 'notes.txt', message: 'Unsupported file type ".txt"' }])
    expect(res.imported.map((m) => [m.name, m.kind, m.width, m.height, m.gridSize])).toEqual([
      ['Town Square', 'image', 1200, 800, 70],
      ['Dungeon', 'vtt', 1024, 768, 256]
    ])
    expect(res.imported[1]!.vtt!.walls).toEqual([{ points: [0, 0, 1024, 0] }])
    for (const m of res.imported) expect(fs.existsSync(path.join(info.dir, ...m.imagePath.split('/')))).toBe(true)
  })
})
