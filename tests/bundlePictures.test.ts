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
import { readImportFile } from '../src/main/services/importFiles'
import { emptyBundle, normalizeBundle, type BundleCharacter, type BundleCreature, type BundleHandout, type ImportBundle } from '../src/shared/importBundle'
import { findFolderImage } from '../src/renderer/lib/folderImport'
import { fromReview, givesPortrait, portraitRowState, reviewSummary, rowPortrait, toReview, type ExistingNames } from '../src/renderer/lib/importReview'
import { notePicture, notesToBundle } from '../src/renderer/lib/notesImport'
import { fakeJpeg, fakePng, makeTempDir, removeDir } from './helpers'

const write = (dir: string, rel: string, data: Buffer | string) => {
  const full = path.join(dir, ...rel.split('/'))
  fs.mkdirSync(path.dirname(full), { recursive: true })
  fs.writeFileSync(full, data)
  return full
}
const fakeGif = (w: number, h: number) => {
  const b = Buffer.alloc(32)
  b.write('GIF89a', 0, 'ascii')
  b.writeUInt16LE(w, 6)
  b.writeUInt16LE(h, 8)
  return b
}
const PNG_URL = `data:image/png;base64,${fakePng(64, 64).toString('base64')}`
const SVG = '<svg xmlns="http://www.w3.org/2000/svg" width="40" height="40"></svg>'
const npc = (name: string, extra: Partial<BundleCreature> = {}): BundleCreature => ({
  name,
  kind: 'npc',
  roleplay: { role: '', species: '', status: 'alive', personality: '', ideals: '', bonds: '', flaws: '', voice: '' } as BundleCreature['roleplay'],
  stats: null,
  notes: '',
  tags: [],
  ...extra
})
const handout = (title: string, image: BundleHandout['image'], text = ''): BundleHandout => ({ title, kind: image ? 'image' : 'text', text, notes: '', image, campaignOnly: false })
const noNames = (): ExistingNames => ({ wiki: new Set(), creature: new Set(), quest: new Set(), table: new Set(), map: new Set(), character: new Set() })

describe('portraits and handout images in bundles', () => {
  it('reads portraits as files or data URLs, with aliases, and warns about the rest', () => {
    const { bundle, warnings } = normalizeBundle({
      npcs: [
        { name: 'Mira', portrait: 'art\\Mira.png' },
        { name: 'Oren', portrait: { file: 'Oren.webp' }, portraitOnly: true },
        { name: 'Tess', image: PNG_URL },
        { name: 'Bram', img: { path: 'portraits/Bram.gif' } },
        { name: 'Web', portrait: 'https://example.com/web.png' },
        { name: 'Out', portrait: '../outside.png' },
        { name: 'Plain', portraitOnly: true }
      ],
      characters: [{ name: 'Ash', classes: 'Wizard 3', portraitFile: 'party/Ash.jpg' }],
      handouts: [
        { title: 'Letter', image: 'handouts/letter.png' },
        { title: 'Seal', image: { file: 'seal.gif' }, text: 'A wax seal.' },
        { title: 'Note', imageFile: 'note.webp' },
        { title: 'Inline', image: { dataUrl: PNG_URL } },
        { title: 'Lost', image: 'https://example.com/lost.png' }
      ]
    })
    expect(bundle.creatures.map((c) => [c.name, c.portrait ?? null, c.portraitOnly ?? false])).toEqual([
      ['Mira', { file: 'art/Mira.png' }, false],
      ['Oren', { file: 'Oren.webp' }, true],
      ['Tess', { dataUrl: PNG_URL }, false],
      ['Bram', { file: 'portraits/Bram.gif' }, false],
      ['Web', null, false],
      ['Out', null, false],
      // Portrait-only without a portrait means nothing: it's a plain entry.
      ['Plain', null, false]
    ])
    expect(bundle.characters[0]!.portrait).toEqual({ file: 'party/Ash.jpg' })
    expect(bundle.handouts.map((h) => [h.title, h.kind, h.image])).toEqual([
      ['Letter', 'image', { file: 'handouts/letter.png' }],
      ['Seal', 'image', { file: 'seal.gif' }],
      ['Note', 'image', { file: 'note.webp' }],
      ['Inline', 'image', { dataUrl: PNG_URL }]
    ])
    expect(warnings).toEqual([
      expect.stringMatching(/^NPC "Web": .*web address.*offline/),
      expect.stringMatching(/^NPC "Out": .*inside the bundle's folder/),
      expect.stringMatching(/^Handout "Lost": .*web address/),
      expect.stringMatching(/^Skipped handout "Lost"/)
    ])
  })
})

describe('reading portrait and handout files', () => {
  let dir: string
  beforeEach(() => {
    dir = makeTempDir()
  })
  afterEach(() => removeDir(dir))

  it('reads PNG, JPEG, WebP and GIF files by path or by name, never SVG, and lists them', () => {
    write(dir, 'art/Mira.png', fakePng(300, 400))
    write(dir, 'deep/down/Bram.gif', fakeGif(64, 64))
    write(dir, 'Ash.jpg', fakeJpeg(200, 200))
    write(dir, 'Seal.svg', SVG)
    write(dir, 'handouts/Letter.png', fakePng(600, 800))
    const file = write(dir, 'npcs.rforge.json', '{}')
    const bundle: ImportBundle = {
      ...emptyBundle('NPCs'),
      creatures: [npc('Mira', { portrait: { file: 'art/Mira.png' } }), npc('Bram', { kind: 'monster', portrait: { file: 'Bram.gif' } }), npc('Vex', { portrait: { file: 'Seal.svg' } }), npc('Gone', { portrait: { file: 'nowhere.png' }, portraitOnly: true })],
      characters: [{ ...normalizeBundle({ characters: [{ name: 'Ash' }] }).bundle.characters[0]!, portrait: { file: 'ash.JPG' } }],
      handouts: [handout('Letter', { file: 'Letter.png' }), handout('Seal', { file: 'Seal.svg' }, 'A wax seal.'), handout('Blank', { file: 'missing.png' })]
    }
    const res = resolveBundleImages(bundle, file)
    expect(res.bundle.creatures.map((c) => [c.name, c.portrait ? Object.keys(c.portrait)[0] : null, c.portraitOnly ?? false])).toEqual([
      ['Mira', 'dataUrl', false],
      ['Bram', 'dataUrl', false],
      ['Vex', null, false],
      // A portrait-only entry whose file is missing does nothing.
      ['Gone', null, false]
    ])
    const bram = res.bundle.creatures[1]!.portrait
    expect(bram && 'dataUrl' in bram && bram.dataUrl.startsWith('data:image/gif;base64,')).toBe(true)
    expect(res.bundle.characters[0]!.portrait && 'dataUrl' in res.bundle.characters[0]!.portrait).toBe(true)
    // A handout whose image can't be used keeps its text, or is skipped without any.
    expect(res.bundle.handouts.map((h) => [h.title, h.kind, h.image ? Object.keys(h.image)[0] : null])).toEqual([
      ['Letter', 'image', 'dataUrl'],
      ['Seal', 'text', null]
    ])
    expect(res.files.sort()).toEqual(['Ash.jpg', 'art/Mira.png', 'deep/down/Bram.gif', 'handouts/Letter.png'])
    expect(res.warnings).toEqual([
      'NPC "Vex": Seal.svg is an SVG; portraits and handout images must be PNG, JPEG, WebP or GIF.',
      'NPC "Gone": the image file "nowhere.png" was not found in "' + path.basename(dir) + '" or the folders inside it.',
      'Handout "Seal": Seal.svg is an SVG; portraits and handout images must be PNG, JPEG, WebP or GIF.',
      'Handout "Blank": the image file "missing.png" was not found in "' + path.basename(dir) + '" or the folders inside it.',
      'Handout "Blank" was skipped: it has no text, and its image could not be used.'
    ])
  })

  it('a map looking for a still picture by name finds a still before a GIF; a portrait skips SVGs', () => {
    write(dir, 'Vale.gif', fakeGif(800, 500))
    write(dir, 'Vale.svg', SVG)
    write(dir, 'Face.svg', SVG)
    write(dir, 'Face.gif', fakeGif(64, 64))
    const file = write(dir, 'b.rforge.json', '{}')
    const res = resolveBundleImages(
      { ...emptyBundle('B'), maps: [{ name: 'Vale', image: { file: 'Vale.png' }, parent: null, grid: null, pins: [], zones: [] }], creatures: [npc('Face', { portrait: { file: 'Face.png' } })] },
      file
    )
    expect(res.bundle.maps[0]!.image && 'svg' in res.bundle.maps[0]!.image).toBe(true)
    const face = res.bundle.creatures[0]!.portrait
    expect(face && 'dataUrl' in face && face.dataUrl.startsWith('data:image/gif')).toBe(true)
    expect(res.warnings).toEqual(['Map "Vale": 2 files match "Vale.png"; used Vale.svg.'])
  })

  it('a bundle file opened for import comes with its portraits and names the files it used', () => {
    write(dir, 'art/Mira.png', fakePng(300, 400))
    const file = write(dir, 'npcs.rforge.json', JSON.stringify({ format: 'realmforge', version: 1, npcs: [{ name: 'Mira', portrait: 'art/Mira.png' }] }))
    const read = readImportFile(file)
    expect(read.kind).toBe('bundle')
    if (read.kind !== 'bundle') return
    expect(read.files).toEqual(['art/Mira.png'])
    expect(read.bundle.creatures[0]!.portrait && 'dataUrl' in read.bundle.creatures[0]!.portrait).toBe(true)
  })
})

describe('importing portraits', () => {
  let sqlite: Database.Database
  let db: WorldDb
  let dir: string
  let campaignId: string
  beforeEach(() => {
    sqlite = new Database(':memory:')
    sqlite.pragma('foreign_keys = ON')
    runMigrations(sqlite)
    db = drizzle(sqlite, { schema })
    repo.ensureWorldRow(db, 'Valdorn')
    campaignId = repo.createCampaign(db, { name: 'Early Days' }).id
    dir = makeTempDir()
  })
  afterEach(() => {
    sqlite.close()
    removeDir(dir)
  })
  const pc = (name: string, extra: Partial<BundleCharacter> = {}): BundleCharacter => ({ ...normalizeBundle({ characters: [{ name }] }).bundle.characters[0]!, ...extra })
  const files = (folder: string) => (fs.existsSync(path.join(dir, folder)) ? fs.readdirSync(path.join(dir, folder)) : [])

  it('new NPCs, monsters and characters get their portraits in tokens/, handouts their images', () => {
    const res = applyBundle(db, dir, campaignId, {
      ...emptyBundle('Party'),
      creatures: [npc('Mira', { portrait: { dataUrl: PNG_URL } }), npc('Oren')],
      characters: [pc('Ash', { portrait: { dataUrl: `data:image/gif;base64,${fakeGif(32, 32).toString('base64')}` } })],
      handouts: [handout('Letter', { dataUrl: PNG_URL }, 'Read it.')]
    })
    expect(res.counts).toMatchObject({ creatures: 2, characters: 1, handouts: 1, portraits: 0 })
    const mira = repo.listCreatures(db).find((c) => c.name === 'Mira')!
    expect(mira.portraitPath).toMatch(/^tokens\/.+\.png$/)
    expect(repo.listCreatures(db).find((c) => c.name === 'Oren')!.portraitPath).toBeNull()
    const ash = repo.listCharacters(db, campaignId)[0]!
    expect(ash.portraitPath).toMatch(/^tokens\/.+\.gif$/)
    expect(files('tokens')).toHaveLength(2)
    expect(fs.existsSync(path.join(dir, ...mira.portraitPath!.split('/')))).toBe(true)
    expect(files('handouts')).toHaveLength(1)
  })

  it('a portrait-only entry gives the world’s NPC or the campaign’s character a portrait, never replaces one', () => {
    const plain = repo.createCreature(db, { kind: 'npc', name: 'Mira' })
    repo.createCreature(db, { kind: 'npc', name: 'Oren', portraitPath: 'tokens/kept.png' })
    repo.createCharacter(db, campaignId, { name: 'Ash' })
    const res = applyBundle(db, dir, campaignId, {
      ...emptyBundle('Portraits'),
      creatures: [
        npc('mira', { portrait: { dataUrl: PNG_URL }, portraitOnly: true, notes: 'Not imported.' }),
        npc('Oren', { portrait: { dataUrl: PNG_URL }, portraitOnly: true }),
        npc('Nobody', { portrait: { dataUrl: PNG_URL }, portraitOnly: true })
      ],
      characters: [pc('ASH', { portrait: { dataUrl: PNG_URL }, portraitOnly: true })]
    })
    expect(res.counts).toMatchObject({ creatures: 0, characters: 0, portraits: 2 })
    expect(res.created).toEqual([])
    expect(repo.listCreatures(db)).toHaveLength(2)
    const mira = repo.getCreature(db, plain.id)!
    expect(mira.portraitPath).toMatch(/^tokens\//)
    expect(mira.notes).toBeNull()
    expect(repo.listCreatures(db).find((c) => c.name === 'Oren')!.portraitPath).toBe('tokens/kept.png')
    expect(repo.listCharacters(db, campaignId)[0]!.portraitPath).toMatch(/^tokens\//)
    expect(res.warnings).toEqual([
      'NPC "Oren" already has a portrait, so it was kept; change it on its page.',
      'NPC "Nobody" is not in the world, so its portrait was not used.'
    ])
    // Only the two portraits used stay on disk.
    expect(files('tokens')).toHaveLength(2)
  })

  it('without a campaign, characters and their portraits are skipped', () => {
    const res = applyBundle(db, dir, null, { ...emptyBundle('Party'), characters: [pc('Ash', { portrait: { dataUrl: PNG_URL } })] })
    expect(res.counts.characters).toBe(0)
    expect(files('tokens')).toHaveLength(0)
  })
})

describe('portraits in the import review', () => {
  it('an NPC or character the world already has gives it its portrait instead of adding a second one', () => {
    const existing: ExistingNames = { ...noNames(), creature: new Set(['mira', 'oren']), character: new Set(['ash']) }
    const bundle: ImportBundle = {
      ...emptyBundle('B'),
      creatures: [npc('Mira', { portrait: { dataUrl: PNG_URL } }), npc('Oren'), npc('Tess', { portrait: { dataUrl: PNG_URL }, roleplay: { ...npc('x').roleplay, role: 'Smith' } })],
      characters: [{ ...normalizeBundle({ characters: [{ name: 'Ash' }] }).bundle.characters[0]!, portrait: { dataUrl: PNG_URL } }]
    }
    const items = toReview(bundle, [], existing)
    expect(items.map((i) => [i.name, i.include, i.exists, i.updates ?? null, givesPortrait(i), reviewSummary(i)])).toEqual([
      ['Mira', true, false, 'Mira', true, 'adds its portrait'],
      ['Oren', false, true, null, false, ''],
      ['Tess', true, false, null, false, 'Smith · portrait'],
      ['Ash', true, false, 'Ash', true, 'adds its portrait']
    ])
    expect(rowPortrait(items[2]!)).toBe(PNG_URL)
    const out = fromReview(items, 'B')
    expect(out.creatures.map((c) => [c.name, !!c.portrait, c.portraitOnly ?? false])).toEqual([
      ['Mira', true, true],
      ['Tess', true, false]
    ])
    expect(out.characters.map((c) => [c.name, c.portraitOnly ?? false])).toEqual([['Ash', true]])
    // Renamed rows: a new name the world doesn't have adds the entry.
    expect(fromReview([{ ...items[0]!, name: 'Mira the Younger', updates: undefined }], 'B').creatures[0]!.portraitOnly).toBeUndefined()
  })

  it('works out a renamed row’s state', () => {
    const names = new Set(['mira'])
    expect(portraitRowState('MIRA ', true, names)).toEqual({ exists: false, updates: 'MIRA' })
    expect(portraitRowState('Mira', false, names)).toEqual({ exists: true, updates: null })
    expect(portraitRowState('Tess', true, names)).toEqual({ exists: false, updates: null })
    expect(portraitRowState('Mira', true, undefined)).toEqual({ exists: false, updates: null })
    // An entry that has a portrait already keeps it: the row would add a second one, so it starts unticked.
    expect(portraitRowState('Mira', true, names, new Set(['mira']))).toEqual({ exists: true, updates: null })
  })
})

describe('portraits from notes', () => {
  it('takes the front matter image, else the first image the note embeds', () => {
    expect(notePicture({ portrait: '[[Mira.png]]' }, '![[other.png]]')).toBe('Mira.png')
    expect(notePicture({ image: 'art\\npcs\\Mira.webp' }, '')).toBe('art/npcs/Mira.webp')
    expect(notePicture({ cover: 'https://example.com/m.png' }, '![[Mira Portrait.jpg|200]]')).toBe('Mira Portrait.jpg')
    expect(notePicture({}, 'Text\n![Bram](../art/Bram%20Face.png "Bram")\n![[later.png]]')).toBe('Bram Face.png')
    expect(notePicture({}, '![[Handout.pdf]] ![](https://example.com/x.png) [[Mira.png]]')).toBeNull()
  })

  it('an NPC note names its picture as a file the folder import reads', () => {
    const { bundle } = notesToBundle(
      [
        { path: 'NPCs/Mira.md', text: '---\ntype: npc\nrole: Smith\n---\n![[Mira.png]]\nMira runs the forge.' },
        { path: 'NPCs/Oren.md', text: '---\ntype: npc\n---\nNo picture.' },
        { path: 'Places/Hilltop.md', text: '---\ntype: location\n---\n![[Hilltop.png]]\nA town.' }
      ],
      'Vault'
    )
    expect(bundle.creatures.map((c) => [c.name, c.portrait ?? null])).toEqual([
      ['Mira', { file: 'Mira.png' }],
      ['Oren', null]
    ])
  })

  it('finds a folder image by path, then by name (closest path first)', () => {
    const paths = ['Attachments/Mira.png', 'art/old/mira.png', 'Mira.png', 'art/npcs/Bram.gif']
    expect(findFolderImage('Mira.png', paths)).toBe('Mira.png')
    expect(findFolderImage('npcs/bram.GIF', paths)).toBe('art/npcs/Bram.gif')
    expect(findFolderImage('old/Mira.png', paths)).toBe('art/old/mira.png')
    expect(findFolderImage('Bram.png', paths)).toBeNull()
  })
})
