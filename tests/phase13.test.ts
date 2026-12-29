import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { FOLDER_LIMITS, readFolderFile, readImportFile, scanImportFolder } from '../src/main/services/importFiles'
import { normalizeBundle } from '../src/shared/importBundle'
import { combineParts, embeddedFiles, folderBlocks, guessImageKind, imageReview, isEmbedded, noteFileFor, skippedWarnings } from '../src/renderer/lib/folderImport'
import { fromReview, kindOptions, type ExistingNames, type ReviewItem } from '../src/renderer/lib/importReview'

/** A PNG header (signature + IHDR) of the given size: enough for the header checks. */
function png(width: number, height: number): Buffer {
  const b = Buffer.alloc(33)
  b.writeUInt32BE(0x89504e47, 0)
  b.writeUInt32BE(0x0d0a1a0a, 4)
  b.writeUInt32BE(13, 8)
  b.write('IHDR', 12, 'ascii')
  b.writeUInt32BE(width, 16)
  b.writeUInt32BE(height, 20)
  return b
}

let dir = ''
const put = (rel: string, data: string | Buffer) => {
  const full = path.join(dir, ...rel.split('/'))
  fs.mkdirSync(path.dirname(full), { recursive: true })
  fs.writeFileSync(full, data)
}

beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'rf-folder-'))
})
afterEach(() => {
  fs.rmSync(dir, { recursive: true, force: true })
})

describe('folder import: scan', () => {
  it('reads notes, lists importable files and explains what it skips', () => {
    put('Notes/Harbin.md', '\uFEFFTownmaster of Phandalin.')
    put('Notes/.obsidian/workspace.md', 'hidden')
    put('.git/config.md', 'hidden')
    put('node_modules/x/readme.md', 'skip')
    put('Adventure.pdf', '%PDF-1.7 ...')
    put('Session 1.docx', 'PK')
    put('Rumours.txt', 'The mill is haunted.')
    put('monsters.json', '{}')
    put('Maps/Town.png', png(3000, 2000))
    put('Handouts/Letter.jpg', Buffer.from([0xff, 0xd8, 0xff, 0xe0]))
    put('Lore.gdoc', '{"url":"https://docs.google.com/..."}')
    put('Old notes.doc', 'x')
    put('Maps/Cave.dd2vtt', '{}')
    put('Campaign.rfcampaign', 'x')
    put('song.mp3', 'x')
    put('voice.mp3', 'x')
    put('desktop.ini', 'x')
    put('~$ssion 1.docx', 'x')
    const res = scanImportFolder(dir)
    expect(res.fileName).toBe(path.basename(dir))
    expect(res.notes).toEqual([{ path: 'Notes/Harbin.md', text: 'Townmaster of Phandalin.' }])
    expect(res.files.map((f) => [f.path, f.type])).toEqual([
      ['Adventure.pdf', 'pdf'],
      ['Handouts/Letter.jpg', 'image'],
      ['Maps/Town.png', 'image'],
      ['monsters.json', 'json'],
      ['Rumours.txt', 'text'],
      ['Session 1.docx', 'docx']
    ])
    const reasons = Object.fromEntries(res.skipped.map((s) => [s.path, s.reason]))
    expect(reasons['Lore.gdoc']).toMatch(/Google Docs file/)
    expect(reasons['Old notes.doc']).toMatch(/save it as \.docx/)
    expect(reasons['Maps/Cave.dd2vtt']).toMatch(/Maps page/)
    expect(reasons['Campaign.rfcampaign']).toMatch(/Import campaign/)
    expect(reasons['*.mp3']).toBe('2 files of a kind RealmForge can\u2019t import.'.replace('\u2019', "'"))
    // System and lock files, hidden folders and node_modules are not even listed.
    expect(res.skipped.map((s) => s.path).some((p) => /desktop|~\$|obsidian|\.git|node_modules/.test(p))).toBe(false)
  })

  it('never follows links', () => {
    put('Real/Note.md', 'Inside.')
    const outside = fs.mkdtempSync(path.join(os.tmpdir(), 'rf-outside-'))
    try {
      fs.writeFileSync(path.join(outside, 'Secret.md'), 'Outside the folder.')
      fs.writeFileSync(path.join(outside, 'secret.pdf'), '%PDF-')
      try {
        fs.symlinkSync(outside, path.join(dir, 'Linked'), 'dir')
        fs.symlinkSync(path.join(outside, 'secret.pdf'), path.join(dir, 'secret.pdf'))
      } catch {
        return // symbolic links need extra rights on some Windows machines
      }
      const res = scanImportFolder(dir)
      expect(res.notes.map((n) => n.path)).toEqual(['Real/Note.md'])
      expect(res.files).toEqual([])
      expect(res.skipped.map((s) => s.path).sort()).toEqual(['Linked', 'secret.pdf'])
      expect(res.skipped[0]!.reason).toMatch(/not followed/)
    } finally {
      fs.rmSync(outside, { recursive: true, force: true })
    }
  })

  it('skips oversized images and refuses a folder with nothing to import', () => {
    put('Big.png', Buffer.alloc(41 * 1024 * 1024))
    put('Lore.gdoc', '{}')
    expect(() => scanImportFolder(dir)).toThrow(/nothing RealmForge can import.*Google Docs/)
    put('ok.txt', 'Fine.')
    const res = scanImportFolder(dir)
    expect(res.files.map((f) => f.path)).toEqual(['ok.txt'])
    expect(res.skipped.find((s) => s.path === 'Big.png')?.reason).toMatch(/larger than 40 MB/)
  })

  it('caps the number of files', () => {
    for (let i = 0; i < FOLDER_LIMITS.files + 3; i++) put(`t/${String(i).padStart(4, '0')}.txt`, 'x')
    const res = scanImportFolder(dir)
    expect(res.files).toHaveLength(FOLDER_LIMITS.files)
    expect(res.skipped.filter((s) => /500 files/.test(s.reason))).toHaveLength(3)
  })
})

describe('folder import: reading one file', () => {
  it('reads listed files and checks images by their header', () => {
    put('Maps/Town.png', png(1200, 800))
    put('Fake.png', 'not an image')
    put('notes.txt', '# Inn\nA warm place.')
    const res = scanImportFolder(dir)
    const byPath = new Map(res.files.map((f) => [f.path, f]))
    const img = readFolderFile(dir, byPath.get('Maps/Town.png')!)
    expect(img).toMatchObject({ kind: 'image', fileName: 'Town.png', format: 'png', width: 1200, height: 800 })
    expect(() => readFolderFile(dir, byPath.get('Fake.png')!)).toThrow(/not a PNG, JPEG, WebP or GIF/)
    expect(readFolderFile(dir, byPath.get('notes.txt')!)).toMatchObject({ kind: 'document', blocks: [{ text: 'Inn', level: 1 }, { text: 'A warm place.', level: 0 }] })
  })

  it('refuses paths outside the folder, links and changed types', () => {
    put('a.txt', 'x')
    expect(() => readFolderFile(dir, { path: '../a.txt', type: 'text', size: 1 })).toThrow(/Invalid file path/)
    expect(() => readFolderFile(dir, { path: 'x/../../a.txt', type: 'text', size: 1 })).toThrow(/Invalid file path/)
    expect(() => readFolderFile(dir, { path: '/etc/passwd', type: 'text', size: 1 })).toThrow(/Invalid file path/)
    expect(() => readFolderFile(dir, { path: 'a.txt', type: 'pdf', size: 1 })).toThrow(/Invalid file type/)
    const outside = path.join(os.tmpdir(), `rf-out-${process.pid}.txt`)
    fs.writeFileSync(outside, 'secret')
    try {
      try {
        fs.symlinkSync(outside, path.join(dir, 'link.txt'))
      } catch {
        return
      }
      expect(() => readFolderFile(dir, { path: 'link.txt', type: 'text', size: 6 })).toThrow(/no longer a file/)
    } finally {
      fs.rmSync(outside, { force: true })
    }
  })

  it('refuses a folder swapped for a link after the scan', () => {
    put('Real/a.txt', 'x')
    const [file] = scanImportFolder(dir).files
    const outside = fs.mkdtempSync(path.join(os.tmpdir(), 'rf-swap-'))
    try {
      fs.writeFileSync(path.join(outside, 'a.txt'), 'secret')
      fs.rmSync(path.join(dir, 'Real'), { recursive: true })
      try {
        fs.symlinkSync(outside, path.join(dir, 'Real'), 'dir')
      } catch {
        return
      }
      expect(() => readFolderFile(dir, file!)).toThrow(/Invalid file path/)
    } finally {
      fs.rmSync(outside, { recursive: true, force: true })
    }
  })

  it('imports single image files too', () => {
    put('Letter.gif', Buffer.concat([Buffer.from('GIF89a'), Buffer.from([0x20, 0x00, 0x10, 0x00]), Buffer.alloc(8)]))
    expect(readImportFile(path.join(dir, 'Letter.gif'))).toMatchObject({ kind: 'image', format: 'gif', width: 32, height: 16 })
  })
})

/* ------------------------------ Renderer side ----------------------------- */


const noNames = (): ExistingNames => ({ wiki: new Set(), creature: new Set(), quest: new Set(), table: new Set(), map: new Set() })
const PNG_URL = 'data:image/png;base64,iVBORw0KGgo='
const GIF_URL = 'data:image/gif;base64,R0lGODlh'

describe('folder import: images', () => {
  it('guesses map or handout from the name, then the folders, then the size', () => {
    const g = (path: string, width = 800, height = 600, format: 'png' | 'gif' = 'png') => guessImageKind({ path, width, height, format })
    expect(g('Maps/Phandalin.png')).toBe('map')
    expect(g('Maps/Letter from Iarno.png')).toBe('handout')
    expect(g('Handouts/Town map.png')).toBe('map')
    expect(g('Art/Cragmaw.png')).toBe('handout')
    expect(g('dungeon_level_2.png')).toBe('map')
    expect(g('Cragmaw.png', 3000, 2400)).toBe('map')
    expect(g('Cragmaw.png', 1200, 900)).toBe('handout')
    // Phase 25: a GIF is a map only when its name or folder says so.
    expect(g('Maps/Spinning map.gif', 4000, 4000, 'gif')).toBe('map')
    expect(g('Spinning.gif', 4000, 4000, 'gif')).toBe('handout')
  })

  it('makes a row that can switch between map and handout', () => {
    const [row] = imageReview({ path: 'Maps/Town.png', format: 'png', width: 3000, height: 2000, dataUrl: PNG_URL }, noNames())
    expect(row).toMatchObject({ kind: 'map', name: 'Town', include: true })
    expect(kindOptions(row!.kind, row!.source)).toEqual(['map', 'handout'])
    const asHandout = fromReview([{ ...row!, kind: 'handout', text: 'The town of Phandalin.' }], 'x')
    expect(asHandout.maps).toEqual([])
    expect(asHandout.handouts).toEqual([{ title: 'Town', kind: 'image', text: 'The town of Phandalin.', notes: '', image: { dataUrl: PNG_URL }, campaignOnly: false }])
    expect(normalizeBundle(asHandout).warnings).toEqual([])
    const [h] = imageReview({ path: 'Letter.png', format: 'png', width: 600, height: 800, dataUrl: PNG_URL }, noNames())
    expect(h!.kind).toBe('handout')
    const asMap = fromReview([{ ...h!, kind: 'map' }], 'x')
    expect(asMap.maps).toEqual([{ name: 'Letter', image: { dataUrl: PNG_URL }, parent: null, grid: null, pins: [], zones: [] }])
    expect(normalizeBundle(asMap).bundle.maps).toHaveLength(1)
    // A GIF starts as a handout and may become a (moving) map; maps with pins stay maps.
    const [gif] = imageReview({ path: 'Spell.gif', format: 'gif', width: 64, height: 64, dataUrl: GIF_URL }, noNames())
    expect(gif!.kind).toBe('handout')
    expect(kindOptions(gif!.kind, gif!.source)).toEqual(['map', 'handout'])
    expect(kindOptions('map', { map: { name: 'M', image: { dataUrl: PNG_URL }, parent: null, grid: null, pins: [{ x: 1, y: 1, kind: 'location', label: 'A', notes: '', entity: null, playerVisible: true, campaignOnly: false } as never], zones: [] } })).toEqual(['map'])
  })

  it('finds images that notes show', () => {
    const set = embeddedFiles([
      { text: 'A map: ![[Phandalin.png|400]] and ![[Maps/Cave Map.jpg]]' },
      { text: '![The letter](Handouts/Iarno%20letter.webp "title") ![web](https://example.com/x.png)' }
    ])
    expect([...set].sort()).toEqual(['cave map.jpg', 'iarno letter.webp', 'phandalin.png'])
    expect(isEmbedded('Assets/Phandalin.png', set)).toBe(true)
    expect(isEmbedded('Assets/Thundertree.png', set)).toBe(false)
  })
})

describe('folder import: one review list', () => {
  const row = (kind: ReviewItem['kind'], name: string): ReviewItem => ({ uid: 'r1', kind, name, include: true, text: '', confidence: null, reason: '', exists: false, source: {} })

  it('re-numbers rows, keeps their file and unticks later rows with the same name', () => {
    const items = combineParts([
      { file: 'Notes', items: [{ ...row('npc', 'Sildar'), file: 'NPCs/Sildar.md' }, row('location', 'Phandalin')] },
      { file: 'Adventure.pdf', items: [row('monster', 'sildar'), row('lore', 'Phandalin'), row('quest', 'Phandalin'), row('npc', 'Glasstaff')], fromDocument: true }
    ])
    expect(items.map((i) => i.uid)).toEqual(['r1', 'r2', 'r3', 'r4', 'r5', 'r6'])
    expect(items.map((i) => i.file)).toEqual(['NPCs/Sildar.md', 'Notes', 'Adventure.pdf', 'Adventure.pdf', 'Adventure.pdf', 'Adventure.pdf'])
    expect(items.map((i) => i.include)).toEqual([true, true, false, false, true, true])
    expect(items[2]!.duplicateOf).toBe('NPCs/Sildar.md')
    expect(items[3]!.duplicateOf).toBe('Notes')
    expect(items.map((i) => !!i.fromDocument)).toEqual([false, false, true, true, true, true])
  })

  it('labels documents for Claude, names note files and summarises skipped files', () => {
    expect(folderBlocks([{ file: 'a.pdf', blocks: [{ text: 'Hi', level: 0 }] }, { file: 'b.txt', blocks: [] }])).toEqual([
      { text: 'File: a.pdf', level: 1 },
      { text: 'Hi', level: 0 },
      { text: 'File: b.txt', level: 1 }
    ])
    expect(noteFileFor('Sildar', [{ path: 'Home.md' }, { path: 'NPCs/Sildar.md' }])).toBe('NPCs/Sildar.md')
    const gdoc = 'Google Docs file: download it first.'
    expect(skippedWarnings([1, 2, 3, 4, 5].map((n) => ({ path: `${n}.gdoc`, reason: gdoc })).concat({ path: '*.mp3', reason: '2 files of a kind RealmForge can\u2019t import.' }))).toEqual([
      'Skipped 1.gdoc, 2.gdoc, 3.gdoc and 2 more: Google Docs file: download it first.',
      'Skipped *.mp3: 2 files of a kind RealmForge can\u2019t import.'
    ])
  })
})
