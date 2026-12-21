import Database from 'better-sqlite3'
import { drizzle } from 'drizzle-orm/better-sqlite3'
import fs from 'node:fs'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import type { WorldDb } from '../src/main/db/client'
import { runMigrations } from '../src/main/db/migrate'
import * as repo from '../src/main/db/repo'
import * as schema from '../src/main/db/schema'
import { resolveBundleImages } from '../src/main/services/bundleImages'
import { applyBundle } from '../src/main/services/bundleImporter'
import { readFolderFile, readImportFile, scanImportFolder } from '../src/main/services/importFiles'
import type { MapRecord } from '../src/shared/domain'
import { bundleImageFile, emptyBundle, normalizeBundle, type BundleMap, type ImportBundle } from '../src/shared/importBundle'
import { combineParts, imageReview, USED_BY_BUNDLE } from '../src/renderer/lib/folderImport'
import { fromReview, mapRowState, mapUpdatesNothing, reviewSummary, toReview, type ExistingNames } from '../src/renderer/lib/importReview'
import { fakeJpeg, fakePng, makeTempDir, removeDir } from './helpers'

const write = (dir: string, rel: string, data: Buffer | string) => {
  const full = path.join(dir, ...rel.split('/'))
  fs.mkdirSync(path.dirname(full), { recursive: true })
  fs.writeFileSync(full, data)
  return full
}
const map = (name: string, image: BundleMap['image'], extra: Partial<BundleMap> = {}): BundleMap => ({ name, image, parent: null, grid: null, pins: [], zones: [], ...extra })
const bundleOf = (...maps: BundleMap[]): ImportBundle => ({ ...emptyBundle('Maps'), maps })
const SVG = '<svg xmlns="http://www.w3.org/2000/svg" width="400" height="250"></svg>'

describe('image file references in bundles', () => {
  it('keeps file names and paths inside the bundle folder only', () => {
    expect(bundleImageFile('Brindle Vale.png')).toBe('Brindle Vale.png')
    expect(bundleImageFile(' ./Maps\\Region/Vale.webp ')).toBe('Maps/Region/Vale.webp')
    for (const bad of ['', '../Vale.png', 'Maps/../../Vale.png', '/home/x/Vale.png', 'C:\\Maps\\Vale.png', 'https://example.com/v.png', 'file:///v.png', '.hidden/Vale.png', 'Maps//Vale.png']) {
      expect(bundleImageFile(bad), bad).toBeNull()
    }
  })

  it('reads image strings, file fields and image-less entries', () => {
    const { bundle, warnings } = normalizeBundle({
      maps: [
        { name: 'A', image: 'Valdorn.png' },
        { name: 'B', image: { file: 'Maps\\Vale.png' } },
        { name: 'C', imageFile: 'coast.jpg' },
        { name: 'D', image: SVG },
        { name: 'E', parent: 'A', layer: 'region' },
        { name: 'F', image: 'https://example.com/f.png' },
        { name: 'G', image: { file: '../outside.png' } }
      ]
    })
    expect(bundle.maps.map((m) => [m.name, m.image])).toEqual([
      ['A', { file: 'Valdorn.png' }],
      ['B', { file: 'Maps/Vale.png' }],
      ['C', { file: 'coast.jpg' }],
      ['D', { svg: SVG }],
      ['E', null],
      ['F', null],
      ['G', null]
    ])
    expect(warnings).toHaveLength(2)
    expect(warnings[0]).toMatch(/"F".*web address.*offline/)
    expect(warnings[1]).toMatch(/"G".*inside the bundle's folder/)
  })
})

describe('reading the images a bundle names', () => {
  let dir: string
  beforeEach(() => {
    dir = makeTempDir()
  })
  afterEach(() => removeDir(dir))

  it('finds files next to the bundle, by path, by name anywhere and by name with another extension', () => {
    write(dir, 'Valdorn.png', fakePng(1600, 1000))
    write(dir, 'Maps/Vale.png', fakePng(800, 500))
    write(dir, 'art/towns/Hilltop.PNG', fakePng(700, 560))
    write(dir, 'Coast.jpg', fakeJpeg(900, 600))
    write(dir, 'Keep.svg', SVG)
    const file = write(dir, 'world.rforge.json', '{}')
    const res = resolveBundleImages(
      bundleOf(map('W', { file: 'Valdorn.png' }), map('V', { file: 'Maps/Vale.png' }), map('H', { file: 'hilltop.png' }), map('C', { file: 'Coast.png' }), map('K', { file: 'Keep.svg' }), map('W2', { file: 'Valdorn.png' })),
      file
    )
    expect(res.warnings).toEqual([])
    const [w, v, h, c, k, w2] = res.bundle.maps
    expect(w!.image).toEqual({ dataUrl: `data:image/png;base64,${fakePng(1600, 1000).toString('base64')}` })
    expect(v!.image && 'dataUrl' in v!.image).toBe(true)
    expect(h!.image && 'dataUrl' in h!.image && h!.image.dataUrl.startsWith('data:image/png;base64,')).toBe(true)
    expect(c!.image && 'dataUrl' in c!.image && c!.image.dataUrl.startsWith('data:image/jpeg;base64,')).toBe(true)
    expect(k!.image).toEqual({ svg: SVG })
    expect(w2!.image).toEqual(w!.image)
    expect(res.files.sort()).toEqual(['Coast.jpg', 'Keep.svg', 'Maps/Vale.png', 'Valdorn.png', 'art/towns/Hilltop.PNG'])
  })

  it('says which file it used when several match, and prefers the one whose path matches', () => {
    write(dir, 'old/Vale.png', fakePng(10, 10))
    write(dir, 'Maps/Region/Vale.png', fakePng(20, 20))
    const file = write(dir, 'b.rforge.json', '{}')
    const res = resolveBundleImages(bundleOf(map('V', { file: 'Region/Vale.png' })), file)
    expect(res.files).toEqual(['Maps/Region/Vale.png'])
    expect(res.warnings).toEqual(['Map "V": 2 files match "Region/Vale.png"; used Maps/Region/Vale.png.'])
  })

  it('leaves a map without an image when its file is missing, not an image, a GIF, hidden, outside or a link', () => {
    const outside = makeTempDir()
    try {
      write(outside, 'Secret.png', fakePng(5, 5))
      write(dir, 'Fake.png', 'not an image')
      write(dir, 'Anim.gif', Buffer.from('GIF89a\x05\x00\x05\x00', 'latin1'))
      write(dir, '.hidden/Hidden.png', fakePng(5, 5))
      fs.symlinkSync(path.join(outside, 'Secret.png'), path.join(dir, 'Linked.png'))
      fs.symlinkSync(outside, path.join(dir, 'linkdir'))
      const file = write(dir, 'b.rforge.json', '{}')
      const res = resolveBundleImages(
        bundleOf(
          map('Missing', { file: 'Nowhere.png' }),
          map('Fake', { file: 'Fake.png' }),
          map('Anim', { file: 'Anim.gif' }),
          map('Hidden', { file: 'Hidden.png' }),
          map('Linked', { file: 'Linked.png' }),
          map('Through', { file: 'linkdir/Secret.png' }),
          map('Up', { file: '../x.png' })
        ),
        file
      )
      expect(res.bundle.maps.every((m) => m.image === null)).toBe(true)
      expect(res.files).toEqual([])
      const base = path.basename(dir)
      expect(res.warnings).toEqual([
        `Map "Missing": the image file "Nowhere.png" was not found in "${base}" or the folders inside it.`,
        'Map "Fake": Fake.png is not a PNG, JPEG, WebP or SVG image.',
        'Map "Anim": Anim.gif is a GIF; map images must be PNG, JPEG, WebP or SVG.',
        `Map "Hidden": the image file "Hidden.png" was not found in "${base}" or the folders inside it.`,
        `Map "Linked": the image file "Linked.png" was not found in "${base}" or the folders inside it.`,
        `Map "Through": the image file "linkdir/Secret.png" was not found in "${base}" or the folders inside it.`,
        'Map "Up": "../x.png" is not a file name or a path inside the bundle\'s folder.'
      ])
    } finally {
      removeDir(outside)
    }
  })

  it('a bundle file opened for import comes with its images, alone and in a folder import', () => {
    write(dir, 'Maps/Valdorn Map.png', fakePng(1600, 1000))
    const json = JSON.stringify({ format: 'realmforge', version: 1, maps: [{ name: 'Valdorn Map', image: { file: 'Maps/Valdorn Map.png' }, layer: 'world' }] })
    // Alone: from the bundle's own folder.
    const alone = readImportFile(write(dir, 'world.rforge.json', json))
    expect(alone.kind === 'bundle' && alone.files).toEqual(['Maps/Valdorn Map.png'])
    expect(alone.kind === 'bundle' && alone.bundle.maps[0]!.image && 'dataUrl' in alone.bundle.maps[0]!.image).toBe(true)
    // In a folder: the bundle sits in a sub-folder; files are found from the folder's top too.
    write(dir, 'Bundles/maps.rforge.json', json)
    const scan = scanImportFolder(dir)
    const entry = scan.files.find((f) => f.path === 'Bundles/maps.rforge.json')!
    const inFolder = readFolderFile(dir, entry)
    expect(inFolder.kind === 'bundle' && inFolder.files).toEqual(['Maps/Valdorn Map.png'])
    expect(inFolder.kind === 'bundle' && inFolder.warnings).toEqual([])
  })
})

describe('bundle entries update the maps already in the world', () => {
  let sqlite: Database.Database
  let db: WorldDb
  let dir: string
  const insert = (name: string, extra: Partial<Parameters<typeof repo.insertMap>[1]> = {}): MapRecord =>
    repo.insertMap(db, {
      name,
      parentMapId: null,
      kind: 'image',
      imagePath: `maps/${name}.png`,
      width: 800,
      height: 500,
      gridType: 'square',
      gridVisible: false,
      gridSize: 70,
      gridOffsetX: 0,
      gridOffsetY: 0,
      gridColor: '#fff',
      gridOpacity: 0.25,
      distancePerCell: 5,
      distanceUnit: 'ft',
      vtt: null,
      ...extra
    })
  beforeEach(() => {
    sqlite = new Database(':memory:')
    sqlite.pragma('foreign_keys = ON')
    runMigrations(sqlite)
    db = drizzle(sqlite, { schema })
    repo.ensureWorldRow(db, 'Valdorn')
    dir = makeTempDir()
  })
  afterEach(() => {
    sqlite.close()
    removeDir(dir)
  })

  const raw = {
    format: 'realmforge',
    version: 1,
    // A page named like a world map must not hide the map from "parent".
    wiki: [{ title: 'Valdorn Map', type: 'lore' }],
    maps: [
      {
        name: 'Brindle Vale Map',
        parent: 'Valdorn Map',
        footprint: { x: 300, y: 200, width: 400, height: 250 },
        pins: [
          { title: 'Hilltop', x: 1, y: 1, layer: 'region', link: 'Hilltop Map', description: 'Market town.' },
          { title: 'Mill Ford', x: 180, y: 300, layer: 'local' }
        ],
        zones: [
          { name: 'Woods', points: [0, 0, 10, 0, 10, 10] },
          { name: 'Marsh', points: [20, 20, 40, 20, 40, 40] }
        ]
      },
      { name: 'Hilltop Map', image: { svg: '<svg xmlns="http://www.w3.org/2000/svg" width="700" height="560"></svg>' }, parent: 'Brindle Vale Map', layer: 'local' },
      { name: 'Nowhere Map', layer: 'region' }
    ]
  }

  it('sets parent, layer, box and markers; keeps the image and the DM’s markers', () => {
    const world = insert('Valdorn Map', { layer: 'world', width: 1600, height: 1000 })
    const vale = insert('Brindle Vale Map')
    const placed = repo.createPin(db, { mapId: vale.id, x: 520, y: 180, title: 'Hilltop', category: 'location' })
    repo.createZone(db, { mapId: vale.id, points: [0, 0, 5, 0, 5, 5], name: 'Woods', color: '#f59e0b', notes: '', playerVisible: false, randomTableId: null, campaignId: null, resources: [] })
    const { bundle, warnings } = normalizeBundle(raw)
    expect(warnings).toEqual([])
    const res = applyBundle(db, dir, null, bundle)
    expect(res.warnings).toEqual(['Map "Nowhere Map" was skipped: it has no image, and the world has no map of that name to update.'])
    expect(res.counts).toMatchObject({ maps: 1, mapUpdates: 1, pins: 1, zones: 1 })
    expect(res.created.filter((c) => c.kind === 'map')).toHaveLength(1)
    const after = repo.getMap(db, vale.id)!
    expect(after).toMatchObject({ parentMapId: world.id, layer: 'region', footprint: { x: 300, y: 200, width: 400, height: 250 }, imagePath: vale.imagePath, width: 800 })
    const hilltop = repo.listMaps(db).find((m) => m.name === 'Hilltop Map')!
    expect(hilltop).toMatchObject({ parentMapId: vale.id, layer: 'local' })
    const pins = repo.listPins(db, vale.id, null)
    expect(pins.map((p) => [p.title, p.x, p.y, p.layer, p.linkedMapId, p.description])).toEqual([
      ['Hilltop', placed.x, placed.y, 'region', hilltop.id, 'Market town.'],
      ['Mill Ford', 180, 300, 'local', null, '']
    ])
    expect(repo.listZones(db, vale.id, null).map((z) => z.name)).toEqual(['Woods', 'Marsh'])
  })

  it('a bundle imported again through the review updates its maps instead of adding copies', () => {
    insert('Valdorn Map', { layer: 'world', width: 1600, height: 1000 })
    insert('Brindle Vale Map')
    const first = normalizeBundle(raw).bundle
    applyBundle(db, dir, null, first)
    const names = (): ExistingNames => ({
      wiki: new Set(repo.listWikiPages(db).map((w) => w.title.toLowerCase())),
      creature: new Set(),
      quest: new Set(),
      table: new Set(),
      map: new Set(repo.listMaps(db).map((m) => m.name.toLowerCase()))
    })
    const rows = toReview(first, [], names())
    const byName = (n: string) => rows.find((r) => r.name === n)!
    expect(byName('Hilltop Map')).toMatchObject({ include: true, exists: false, updates: 'Hilltop Map' })
    expect(byName('Brindle Vale Map')).toMatchObject({ include: true, updates: 'Brindle Vale Map' })
    expect(byName('Nowhere Map')).toMatchObject({ include: false })
    expect(mapUpdatesNothing(byName('Nowhere Map'))).toBe(true)
    expect(reviewSummary(byName('Brindle Vale Map'))).toBe('updates the map · in Valdorn Map · placed · 2 pins · 2 zones')
    const again = fromReview(rows.filter((r) => r.kind === 'map'), 'again')
    expect(again.maps.map((m) => [m.name, m.image])).toEqual([
      ['Brindle Vale Map', null],
      ['Hilltop Map', null]
    ])
    const before = repo.listMaps(db).length
    const res = applyBundle(db, dir, null, normalizeBundle(JSON.parse(JSON.stringify(again))).bundle)
    expect(res.counts).toMatchObject({ maps: 0, mapUpdates: 2, pins: 0, zones: 0 })
    expect(repo.listMaps(db)).toHaveLength(before)
  })

  it('a bare image with a name the world has adds a second map; renaming a row updates another', () => {
    const existing: ExistingNames = { wiki: new Set(), creature: new Set(), quest: new Set(), table: new Set(), map: new Set(['valdorn map', 'brindle vale map']) }
    const plain = imageReview({ path: 'Valdorn Map.png', format: 'png', width: 2400, height: 1600, dataUrl: 'data:image/png;base64,AAAA' }, existing)
    expect(plain[0]).toMatchObject({ kind: 'map', exists: true, include: false })
    expect(plain[0]!.updates).toBeUndefined()
    const loose = map('Vale', null, { layer: 'region' })
    expect(mapRowState(loose, 'Vale', existing.map)).toEqual({ exists: false, updates: null })
    expect(mapRowState(loose, ' Brindle Vale Map ', existing.map)).toEqual({ exists: false, updates: 'Brindle Vale Map' })
  })
})

describe('folder import: images a bundle uses', () => {
  it('start unticked and leave their name to the bundle’s map', () => {
    const existing: ExistingNames = { wiki: new Set(), creature: new Set(), quest: new Set(), table: new Set(), map: new Set() }
    const img = imageReview({ path: 'Maps/Brindle Vale Map.png', format: 'png', width: 2400, height: 1600, dataUrl: 'data:image/png;base64,AAAA' }, existing)
    const other = imageReview({ path: 'Maps/Other.png', format: 'png', width: 2400, height: 1600, dataUrl: 'data:image/png;base64,AAAA' }, existing)
    const fromBundle = toReview(bundleOf(map('Brindle Vale Map', { dataUrl: 'data:image/png;base64,AAAA' }, { layer: 'region' })), [], existing)
    const items = combineParts(
      [
        { file: 'Maps/Brindle Vale Map.png', image: true, items: img },
        { file: 'Maps/Other.png', image: true, items: other },
        { file: 'world.rforge.json', items: fromBundle }
      ],
      new Set(['maps/brindle vale map.png'])
    )
    expect(items.map((i) => [i.name, i.include, i.reason === USED_BY_BUNDLE, !!i.duplicateOf])).toEqual([
      ['Brindle Vale Map', false, true, false],
      ['Other', true, false, false],
      ['Brindle Vale Map', true, false, false]
    ])
  })
})
