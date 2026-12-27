import Database from 'better-sqlite3'
import { drizzle } from 'drizzle-orm/better-sqlite3'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import zlib from 'node:zlib'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import type { WorldDb } from '../src/main/db/client'
import { runMigrations } from '../src/main/db/migrate'
import * as repo from '../src/main/db/repo'
import * as schema from '../src/main/db/schema'
import { applyBundle, resolveMonth } from '../src/main/services/bundleImporter'
import { crc32 } from '../src/main/services/zip'
import { harptos, gregorian, dayToDate, dateToMinutes } from '../src/shared/calendar'
import { extractDocx, readZipEntry } from '../src/main/services/docxText'
import { normalizeBundle, mergeBundles, parseEncounterGroup, type DocBlock } from '../src/shared/importBundle'
import { markdownToDoc } from '../src/shared/markdown'
import { docToPlainText, extractLinks } from '../src/shared/richtext'
import { analyzeDocument, autoLink, chunkDocument, fillEncounterStats, findEncounterGroups, questTitle } from '../src/renderer/lib/docAnalyzer'
import { pdfToBlocks, type PdfTextItem } from '../src/renderer/lib/pdfLayout'
import { entryStart, parseStatBlock } from '../src/renderer/lib/statblockText'

const lines = (text: string) =>
  text
    .trim()
    .split('\n')
    .map((t) => ({ text: t.trim(), level: 0 }))

const GOBLIN_2014 = `Goblin
Small humanoid (goblinoid), neutral evil
Armor Class 15 (leather armor, shield)
Hit Points 7 (2d6)
Speed 30 ft.
STR DEX CON INT WIS CHA
8 (−1) 14 (+2) 10 (+0) 10 (+0) 8 (−1) 8 (−1)
Skills Stealth +6
Senses darkvision 60 ft., passive Perception 9
Languages Common, Goblin
Challenge 1/4 (50 XP)
Nimble Escape. The goblin can take the Disengage or Hide action as a bonus
action on each of its turns.
Actions
Scimitar. Melee Weapon Attack: +4 to hit, reach 5 ft., one target. Hit: 5
(1d6 + 2) slashing damage.
Shortbow. Ranged Weapon Attack: +4 to hit, range 80/320 ft., one target.
Hit: 5 (1d6 + 2) piercing damage.`

const WARRIOR_2024 = `Goblin Warrior
Small Fey (Goblinoid), Chaotic Neutral
AC 15 Initiative +2 (12)
HP 10 (3d6)
Speed 30 ft.
MOD SAVE MOD SAVE MOD SAVE
Str 8 −1 −1 Dex 15 +2 +4 Con 10 +0 +0
Int 10 +0 +0 Wis 8 −1 −1 Cha 8 −1 −1
Skills Stealth +6
Immunities Poison; Poisoned
Senses Darkvision 60 ft.; Passive Perception 9
Languages Common, Goblin
CR 1/4 (XP 50; PB +2)
Actions
Scimitar. Melee Attack Roll: +4, reach 5 ft. Hit: 5 (1d6 + 2) Slashing damage.
Bonus Actions
Nimble Escape. The goblin takes the Disengage or Hide action.`

const DRAGON_LEGENDARY = `Young Dragon
Large dragon, chaotic evil
Armor Class 18 (natural armor)
Hit Points 178 (17d10 + 85)
Speed 40 ft., fly 80 ft.
STR DEX CON INT WIS CHA
23 (+6) 10 (+0) 21 (+5) 14 (+2) 11 (+0) 19 (+4)
Saving Throws Dex +4, Con +9, Wis +4, Cha +8
Challenge 10 (5,900 XP)
Actions
Multiattack. The dragon makes three attacks.
Legendary Actions
The dragon can take 2 legendary actions, choosing from the options below. Only one
legendary action option can be used at a time.
Detect. The dragon makes a Wisdom (Perception) check.
Tail Attack. The dragon makes a tail attack.`

describe('stat block parser', () => {
  it('reads a 2014 stat block', () => {
    const r = parseStatBlock(lines(GOBLIN_2014))!
    expect(r.name).toBe('Goblin')
    expect(r.stats).toMatchObject({
      size: 'Small',
      type: 'humanoid (goblinoid)',
      alignment: 'neutral evil',
      ac: 15,
      acNote: 'leather armor, shield',
      hp: 7,
      hpFormula: '2d6',
      speed: '30 ft.',
      abilities: { str: 8, dex: 14, con: 10, int: 10, wis: 8, cha: 8 },
      skills: 'Stealth +6',
      cr: '1/4'
    })
    expect(r.stats.traits).toEqual([{ name: 'Nimble Escape', desc: 'The goblin can take the Disengage or Hide action as a bonus action on each of its turns.' }])
    expect(r.stats.actions.map((a) => a.name)).toEqual(['Scimitar', 'Shortbow'])
    expect(r.stats.actions[0]!.desc).toBe('Melee Weapon Attack: +4 to hit, reach 5 ft., one target. Hit: 5 (1d6 + 2) slashing damage.')
  })

  it('reads a 2024 stat block with proficient saves and combined immunities', () => {
    const r = parseStatBlock(lines(WARRIOR_2024))!
    expect(r.stats).toMatchObject({
      size: 'Small',
      ac: 15,
      hp: 10,
      hpFormula: '3d6',
      abilities: { str: 8, dex: 15, con: 10, int: 10, wis: 8, cha: 8 },
      saves: { dex: 4 },
      immunities: 'Poison',
      conditionImmunities: 'Poisoned',
      senses: 'Darkvision 60 ft., Passive Perception 9',
      cr: '1/4'
    })
    expect(r.stats.actions.map((a) => a.name)).toEqual(['Scimitar'])
    expect(r.stats.bonusActions.map((a) => a.name)).toEqual(['Nimble Escape'])
  })

  it('reads saves, legendary action count and legendary actions', () => {
    const r = parseStatBlock(lines(DRAGON_LEGENDARY))!
    expect(r.stats.saves).toEqual({ dex: 4, con: 9, wis: 4, cha: 8 })
    expect(r.stats.cr).toBe('10')
    expect(r.stats.legendaryCount).toBe(2)
    expect(r.stats.legendaryActions.map((a) => a.name)).toEqual(['Detect', 'Tail Attack'])
  })

  it('only treats title-cased short names as entry starts', () => {
    expect(entryStart('Fire Breath (Recharge 5-6). The dragon exhales fire.')).toEqual({ name: 'Fire Breath (Recharge 5-6)', rest: 'The dragon exhales fire.' })
    expect(entryStart('Legendary Resistance (3/Day). If the dragon fails')).toMatchObject({ name: 'Legendary Resistance (3/Day)' })
    expect(entryStart('It has advantage. More text')).toBeNull()
    expect(entryStart('Hit: 5 (1d6 + 2) slashing damage.')).toBeNull()
  })
})

const ADVENTURE: DocBlock[] = [
  { text: 'Phandalin', level: 1 },
  { text: 'Phandalin is a frontier town built on the ruins of an older settlement. Its population is about 300.', level: 0 },
  { text: 'Toblen Stonehill (innkeeper)', level: 2 },
  { text: 'Toblen Stonehill is a friendly human who runs the Stonehill Inn with his wife.', level: 0 },
  { text: 'Personality: Cheerful and talkative.\nIdeal: Community.\nSecret: He owes money to the Redbrands.', level: 0 },
  { text: 'The Missing Miner', level: 2 },
  { text: 'Toblen Stonehill asks the characters to find his cousin, lost near the old mine. He promises a reward of 50 gp.', level: 0 },
  { text: '1. Visit the mine entrance.\n2. Follow the tracks.\nReward: 50 gp and free lodging. Each character earns 200 XP.', level: 0 },
  { text: 'Road Encounters (d6)', level: 2 },
  { text: '1–2 1d4 goblins\n3–4 A wolf pack\n5 A merchant caravan\n6 Nothing', level: 0 },
  { text: 'Goblin', level: 2 },
  { text: 'Goblins are small, black-hearted humanoids that lair in caves.', level: 0 },
  ...GOBLIN_2014.split('\n').slice(1).map((t) => ({ text: t, level: 0 })),
  { text: 'Barthen’s Provisions (shop)', level: 2 },
  { text: 'A general store with wooden shelves.\nRope (50 feet) 1 gp\nTorch 1 cp\nRations (1 day) 5 sp', level: 0 },
  { text: 'Talisman of the Sphere', level: 2 },
  { text: 'Wondrous item, legendary (requires attunement by a wizard)', level: 0 },
  { text: 'When you make an Intelligence (Arcana) check to control a sphere of annihilation, you double your proficiency bonus.', level: 0 },
  { text: 'History of the Forge', level: 2 },
  { text: 'Long ago, dwarves and gnomes made a pact to share the Forge of Spells.', level: 0 }
]

describe('document analyzer', () => {
  const { bundle, notes } = analyzeDocument(ADVENTURE, 'Lost Mine')
  const kindOf = (name: string) => notes.find((n) => n.name === name)?.kind

  it('finds stat blocks and keeps the creature description from its section', () => {
    const goblin = bundle.creatures.find((c) => c.name === 'Goblin')!
    expect(goblin.kind).toBe('monster')
    expect(goblin.stats?.cr).toBe('1/4')
    expect(goblin.notes).toContain('black-hearted humanoids')
    // The section was used for the creature, not imported again as a lore page.
    expect(bundle.wiki.some((w) => w.title === 'Goblin')).toBe(false)
  })

  it('recognises NPCs with roleplay notes, role and species', () => {
    const toblen = bundle.creatures.find((c) => c.name === 'Toblen Stonehill')!
    expect(toblen.kind).toBe('npc')
    expect(toblen.stats).toBeNull()
    expect(toblen.roleplay).toMatchObject({ role: 'innkeeper', species: 'Human', personality: 'Cheerful and talkative.', ideals: 'Community.', secrets: 'He owes money to the Redbrands.' })
  })

  it('recognises quests with giver, stages, rewards and XP', () => {
    const quest = bundle.quests.find((q) => q.title === 'The Missing Miner')!
    expect(quest).toMatchObject({ giver: 'Toblen Stonehill', rewards: '50 gp and free lodging. Each character earns 200 XP.', xp: 200 })
    expect(quest.stages.map((s) => s.text)).toEqual(['Visit the mine entrance.', 'Follow the tracks.'])
    expect(quest.notes).toContain('[[Toblen Stonehill]]')
  })

  it('recognises tables, shops, magic items, locations and lore', () => {
    const table = bundle.tables.find((t) => t.name === 'Road Encounters')!
    expect(table.dice).toBe('1d6')
    expect(table.entries.map((e) => e.weight)).toEqual([2, 2, 1, 1])
    expect(kindOf('Phandalin')).toBe('location')
    expect(bundle.wiki.find((w) => w.title === 'Phandalin')?.fields).toEqual({ kind: 'Town' })
    const shop = bundle.wiki.find((w) => w.title === 'Barthen’s Provisions (shop)')!
    expect(shop.type).toBe('shop')
    expect(shop.inventory.map((i) => [i.name, i.price])).toEqual([['Rope (50 feet)', '1 gp'], ['Torch', '1 cp'], ['Rations (1 day)', '5 sp']])
    const item = bundle.wiki.find((w) => w.title === 'Talisman of the Sphere')!
    expect(item.type).toBe('item')
    expect(item.fields).toEqual({ itemType: 'Wondrous Item', rarity: 'Legendary', attunement: 'Requires attunement by a wizard' })
    expect(kindOf('History of the Forge')).toBe('lore')
  })

  it('links the first mention of other entries only', () => {
    expect(autoLink('Goblins attack Phandalin. Phandalin burns.', ['Phandalin', 'Goblin'], 'x')).toBe('Goblins attack [[Phandalin]]. Phandalin burns.')
  })

  it('chunks long documents on headings', () => {
    const chunks = chunkDocument(ADVENTURE, 400)
    expect(chunks.length).toBeGreaterThan(1)
    expect(chunks[0]!.startsWith('# Phandalin')).toBe(true)
    expect(chunks.every((c) => c.length <= 400 * 1.1 + 200)).toBe(true)
    expect(chunks.join('\n\n')).toBe(chunkDocument(ADVENTURE, 1e9)[0])
  })
})

describe('pdf layout', () => {
  const item = (str: string, x: number, y: number, size = 10, width = str.length * size * 0.5): PdfTextItem => ({ str, x, y, size, width })

  it('reads two columns in order, finds headings and drops page numbers', () => {
    const left = Array.from({ length: 8 }, (_, i) => item(`Left line ${i + 1}.`, 50, 700 - i * 12))
    const right = Array.from({ length: 8 }, (_, i) => item(`Right line ${i + 1}.`, 320, 700 - i * 12))
    const page = { width: 600, height: 800, items: [item('Chapter One', 50, 750, 20), ...right, ...left, item('7', 300, 30)] }
    const blocks = pdfToBlocks([page])
    expect(blocks[0]).toMatchObject({ text: 'Chapter One', level: 1 })
    const body = blocks.slice(1).map((b) => b.text).join('\n')
    expect(body.indexOf('Left line 8.')).toBeLessThan(body.indexOf('Right line 1.'))
    expect(body).not.toMatch(/^7$/m)
  })

  it('joins words split by a hyphen at the end of a line', () => {
    const page = { width: 600, height: 800, items: [item('The adven-', 50, 700), item('turers rest.', 50, 688)] }
    expect(pdfToBlocks([page])[0]!.text).toBe('The adventurers rest.')
  })
})

/** Builds a minimal .docx (stored ZIP entries) for tests. */
function makeDocx(files: Record<string, string>): Buffer {
  const locals: Buffer[] = []
  const central: Buffer[] = []
  let offset = 0
  for (const [name, content] of Object.entries(files)) {
    const raw = Buffer.from(content, 'utf8')
    const data = zlib.deflateRawSync(raw)
    const crc = crc32(raw)
    const nameBuf = Buffer.from(name)
    const local = Buffer.alloc(30)
    local.writeUInt32LE(0x04034b50, 0)
    local.writeUInt16LE(8, 8)
    local.writeUInt32LE(crc, 14)
    local.writeUInt32LE(data.length, 18)
    local.writeUInt32LE(Buffer.byteLength(content), 22)
    local.writeUInt16LE(nameBuf.length, 26)
    const cd = Buffer.alloc(46)
    cd.writeUInt32LE(0x02014b50, 0)
    cd.writeUInt16LE(8, 10)
    cd.writeUInt32LE(crc, 16)
    cd.writeUInt32LE(data.length, 20)
    cd.writeUInt32LE(Buffer.byteLength(content), 24)
    cd.writeUInt16LE(nameBuf.length, 28)
    cd.writeUInt32LE(offset, 42)
    locals.push(local, nameBuf, data)
    central.push(cd, nameBuf)
    offset += 30 + nameBuf.length + data.length
  }
  const cdBuf = Buffer.concat(central)
  const end = Buffer.alloc(22)
  end.writeUInt32LE(0x06054b50, 0)
  end.writeUInt16LE(Object.keys(files).length, 8)
  end.writeUInt16LE(Object.keys(files).length, 10)
  end.writeUInt32LE(cdBuf.length, 12)
  end.writeUInt32LE(offset, 16)
  return Buffer.concat([...locals, cdBuf, end])
}

describe('quest sections with numbered steps', () => {
  it('keeps numbered steps as quest stages, not a random table, and drops the "Quest:" prefix', () => {
    const blocks: DocBlock[] = [
      { text: 'Quest: The Drowned Bell', level: 1 },
      { text: 'Captain Elsa asks the party to silence the bell.', level: 0 },
      { text: '1. Talk to the fishers at the docks.', level: 0 },
      { text: '2. Row out to the reef at low tide.', level: 0 },
      { text: '3. Enter the sunken shrine.', level: 0 },
      { text: 'Reward: 150 gp. XP: 900', level: 0 }
    ]
    const { bundle } = analyzeDocument(blocks, 'Doc')
    expect(bundle.tables).toHaveLength(0)
    expect(bundle.quests).toHaveLength(1)
    expect(bundle.quests[0]!.title).toBe('The Drowned Bell')
    expect(bundle.quests[0]!.stages.map((s) => s.text)).toEqual([
      'Talk to the fishers at the docks.',
      'Row out to the reef at low tide.',
      'Enter the sunken shrine.'
    ])
    expect(questTitle('Side Quest — Lost Cat')).toBe('Lost Cat')
    expect(questTitle('Quest')).toBe('Quest')
  })
})

describe('docx extraction', () => {
  it('reads paragraphs, headings (incl. custom styles), bold pseudo-headings and tables', () => {
    const doc = `<?xml version="1.0"?><w:document xmlns:w="x"><w:body>
      <w:p><w:pPr><w:pStyle w:val="Heading1"/></w:pPr><w:r><w:t>The Keep</w:t></w:r></w:p>
      <w:p><w:r><w:t xml:space="preserve">Walls &amp; towers</w:t></w:r><w:r><w:br/><w:t>rise high.</w:t></w:r></w:p>
      <w:p><w:pPr><w:pStyle w:val="MyHead"/></w:pPr><w:r><w:t>Gate</w:t></w:r></w:p>
      <w:p><w:r><w:rPr><w:b/></w:rPr><w:t>Captain Rhea</w:t></w:r></w:p>
      <w:p/>
      <w:tbl><w:tr><w:tc><w:p><w:r><w:t>1</w:t></w:r></w:p></w:tc><w:tc><w:p><w:r><w:t>Rats</w:t></w:r></w:p></w:tc></w:tr></w:tbl>
    </w:body></w:document>`
    const styles = `<w:styles><w:style w:type="paragraph" w:styleId="MyHead"><w:name w:val="heading 2"/></w:style></w:styles>`
    const buf = makeDocx({ 'word/document.xml': doc, 'word/styles.xml': styles })
    expect(readZipEntry(buf, 'missing.xml')).toBeNull()
    expect(extractDocx(buf)).toEqual([
      { text: 'The Keep', level: 1 },
      { text: 'Walls & towers\nrise high.', level: 0 },
      { text: 'Gate', level: 2 },
      { text: 'Captain Rhea', level: 4 },
      { text: '1 | Rats', level: 0 }
    ])
  })

  it('keeps list items as bullets (direct numbering or a list style)', () => {
    const doc = `<w:document xmlns:w="x"><w:body>
      <w:p><w:pPr><w:pStyle w:val="ListNumber"/></w:pPr><w:r><w:t>Talk to the fishers.</w:t></w:r></w:p>
      <w:p><w:pPr><w:numPr><w:ilvl w:val="0"/><w:numId w:val="3"/></w:numPr></w:pPr><w:r><w:t>Row out to the reef.</w:t></w:r></w:p>
      <w:p><w:pPr><w:numPr><w:ilvl w:val="1"/><w:numId w:val="3"/></w:numPr></w:pPr><w:r><w:t>At low tide.</w:t></w:r></w:p>
      <w:p><w:r><w:t>Plain text.</w:t></w:r></w:p>
    </w:body></w:document>`
    const styles = `<w:styles><w:style w:type="paragraph" w:styleId="ListNumber"><w:name w:val="List Number"/></w:style></w:styles>`
    expect(extractDocx(makeDocx({ 'word/document.xml': doc, 'word/styles.xml': styles })).map((b) => b.text)).toEqual([
      '- Talk to the fishers.',
      '- Row out to the reef.',
      '  - At low tide.',
      'Plain text.'
    ])
  })

  it('rejects files that are not Word documents', () => {
    expect(() => extractDocx(Buffer.from('hello world, definitely not a zip file at all'))).toThrow(/not a valid/i)
  })
})

describe('markdown → rich text', () => {
  it('converts headings, lists, callouts, marks and links', () => {
    const doc = markdownToDoc('# Title\n\nSee [[Toblen]] and **bold** *it*.\n\n- one\n- two\n\n> Read me\n\n>! Secret', (n) =>
      n === 'Toblen' ? { kind: 'creature', id: 'c1', label: 'Toblen Stonehill' } : null
    )!
    const types = doc.content!.map((n) => n.type)
    expect(types).toEqual(['heading', 'paragraph', 'bulletList', 'callout', 'callout'])
    expect(doc.content![0]!.attrs).toEqual({ level: 2 })
    expect(extractLinks(doc)).toEqual([{ kind: 'creature', id: 'c1' }])
    expect(doc.content![3]!.attrs).toEqual({ variant: 'readAloud' })
    expect(doc.content![4]!.attrs).toEqual({ variant: 'secret' })
    expect(docToPlainText(doc)).toContain('See Toblen Stonehill and bold it.')
    expect(markdownToDoc('[[Nobody]] here')!.content![0]!.content).toEqual([{ type: 'text', text: 'Nobody here' }])
  })
})

describe('bundle validation', () => {
  it('cleans loose JSON, accepts aliases and reports what it skipped', () => {
    const { bundle, warnings } = normalizeBundle({
      format: 'realmforge',
      version: 1,
      locations: [{ name: 'Phandalin', content: ['Para one', 'Para two'] }],
      npcs: [{ name: 'Sildar', stats: { ac: '16', hp: 27, STR: 13, cr: 'CR 1', actions: ['Longsword. Melee attack.'] } }],
      monsters: [{ name: '' }],
      quests: [{ title: 'Find Gundren', stages: ['Ask around', { text: 'Secret', hidden: true }], xp: '1,000', status: 'Active' }],
      tables: [{ name: 'Loot', entries: [{ range: '1-3', text: 'Gold' }, 'Gem'] }, { name: 'Empty', entries: [] }],
      maps: [
        { name: 'Bad', image: { dataUrl: 'data:text/html;base64,AAAA' } },
        { name: 'Town', image: { svg: '<svg width="100" height="50"></svg>' }, pins: [{ x: 10, y: 5, title: 'Inn', link: 'Phandalin' }], zones: [{ points: [[0, 0], [10, 0], [10, 10]] }] }
      ]
    })
    expect(bundle.wiki[0]).toMatchObject({ title: 'Phandalin', type: 'location', content: 'Para one\n\nPara two' })
    expect(bundle.creatures).toHaveLength(1)
    expect(bundle.creatures[0]).toMatchObject({ kind: 'npc', stats: { ac: 16, hp: 27, cr: '1', abilities: { str: 13 } } })
    expect(bundle.creatures[0]!.stats!.actions).toEqual([{ name: 'Longsword', desc: 'Melee attack.' }])
    expect(bundle.quests[0]).toMatchObject({ status: 'active', xp: 1000, stages: [{ text: 'Ask around', hidden: false }, { text: 'Secret', hidden: true }] })
    expect(bundle.tables).toEqual([expect.objectContaining({ name: 'Loot', entries: [{ text: 'Gold', weight: 3 }, { text: 'Gem', weight: 1 }] })])
    // A map whose image can't be used keeps no image: it can only update a world map of its name.
    expect(bundle.maps.map((m) => [m.name, !!m.image])).toEqual([
      ['Bad', false],
      ['Town', true]
    ])
    expect(bundle.maps[1]!.zones[0]!.points).toEqual([0, 0, 10, 0, 10, 10])
    expect(warnings.join(' ')).toMatch(/creature without a name.*Empty.*Bad/)
    expect(() => normalizeBundle('nope')).toThrow()
  })

  it('merges chunk bundles by name', () => {
    const a = normalizeBundle({ npcs: [{ name: 'Sildar', notes: 'A knight.' }] }).bundle
    const b = normalizeBundle({ npcs: [{ name: 'sildar', notes: 'Captured.', stats: { ac: 16, hp: 27 } }] }).bundle
    const m = mergeBundles('x', [a, b])
    expect(m.creatures).toHaveLength(1)
    expect(m.creatures[0]).toMatchObject({ notes: 'A knight.\n\nCaptured.', stats: { ac: 16 } })
  })
})

describe('applying a bundle', () => {
  let sqlite: Database.Database
  let db: WorldDb
  let dir: string
  let campaign: string
  beforeEach(() => {
    sqlite = new Database(':memory:')
    sqlite.pragma('foreign_keys = ON')
    runMigrations(sqlite)
    db = drizzle(sqlite, { schema })
    repo.ensureWorldRow(db, 'Faerûn')
    campaign = repo.createCampaign(db, { name: 'Lost Mine' }).id
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'rf-import-'))
  })
  afterEach(() => {
    sqlite.close()
    fs.rmSync(dir, { recursive: true, force: true })
  })

  const BUNDLE = {
    wiki: [
      { title: 'Sword Coast', type: 'location', content: 'Home of [[Phandalin]].' },
      { title: 'Phandalin', type: 'location', parent: 'Sword Coast', content: 'Run by [[Harbin Wester]]. Rumours: [[Find Gundren]].' }
    ],
    npcs: [{ name: 'Harbin Wester', roleplay: { role: 'Townmaster' } }],
    quests: [{ title: 'Find Gundren', giver: 'Harbin Wester', notes: 'Search [[Cragmaw Hideout]] and [[Old Friend]].' }],
    tables: [{ name: 'Road', entries: ['Goblins', 'Wolves'] }],
    maps: [
      {
        name: 'Phandalin Map',
        image: { svg: '<svg xmlns="http://www.w3.org/2000/svg" width="800" height="600"><script>alert(1)</script><rect width="800" height="600" onclick="x()"/></svg>' },
        grid: { type: 'square', size: 50 },
        pins: [
          { x: 100, y: 120, title: 'Town hall', category: 'npc', link: 'Harbin Wester' },
          { x: 900, y: -5, title: 'Quest', category: 'quest', link: 'Find Gundren' }
        ],
        zones: [{ name: 'Woods', points: [0, 0, 200, 0, 200, 200], table: 'Road' }]
      }
    ]
  }

  it('creates everything, resolves names to links, parents, givers, pins and zones', () => {
    repo.createCreature(db, { kind: 'npc', name: 'Old Friend' })
    const { bundle } = normalizeBundle(BUNDLE)
    const res = applyBundle(db, dir, campaign, bundle)
    expect(res.counts).toEqual({ wiki: 2, creatures: 1, portraits: 0, quests: 1, tables: 1, maps: 1, mapUpdates: 0, floors: 0, pins: 2, zones: 1, characters: 0, encounters: 0, events: 0, handouts: 0, reactions: 0, houseRules: 0, overlays: 0, calendar: 0, history: 0 })
    expect(res.warnings).toEqual([])

    const coast = repo.listWikiPages(db).find((w) => w.title === 'Sword Coast')!
    const town = repo.listWikiPages(db).find((w) => w.title === 'Phandalin')!
    const harbin = repo.listCreatures(db).find((c) => c.name === 'Harbin Wester')!
    const quest = repo.listQuests(db, campaign)[0]!
    expect(town.parentId).toBe(coast.id)
    expect(extractLinks(coast.content)).toEqual([{ kind: 'wiki', id: town.id }])
    expect(extractLinks(town.content)).toEqual([{ kind: 'creature', id: harbin.id }, { kind: 'quest', id: quest.id }])
    expect(quest.giverId).toBe(harbin.id)
    // Existing world entities resolve too; unknown names stay plain text.
    const old = repo.listCreatures(db).find((c) => c.name === 'Old Friend')!
    expect(extractLinks(quest.notes)).toEqual([{ kind: 'creature', id: old.id }])
    expect(docToPlainText(quest.notes)).toContain('Search Cragmaw Hideout')
    expect(repo.listBacklinks(db, { kind: 'creature', id: harbin.id }, campaign).length).toBeGreaterThan(0)

    const map = repo.listMaps(db)[0]!
    expect(map).toMatchObject({ width: 800, height: 600, gridSize: 50 })
    const svg = fs.readFileSync(path.join(dir, ...map.imagePath.split('/')), 'utf8')
    expect(svg).not.toMatch(/script|onclick/)
    const pins = repo.listPins(db, map.id, campaign)
    expect(pins.find((p) => p.title === 'Town hall')).toMatchObject({ entityKind: 'creature', entityId: harbin.id, campaignId: null })
    expect(pins.find((p) => p.title === 'Quest')).toMatchObject({ x: 800, y: 0, entityKind: 'quest', campaignId: campaign })
    const zone = repo.listZones(db, map.id, campaign)[0]!
    expect(zone.randomTableId).toBe(repo.listRandomTables(db)[0]!.id)
  })

  it('imports player characters, encounters, calendar events and handouts', () => {
    repo.createCreature(db, { kind: 'monster', name: 'Goblin', stats: { ...normalizeBundle({ monsters: [{ name: 'x', stats: { ac: 15, hp: 7, dex: 14, cr: '1/4' } }] }).bundle.creatures[0]!.stats! } })
    repo.updateCampaign(db, campaign, { gameTime: dateToMinutes(harptos(), 1492, 0, 1) })
    // 1×1 PNG
    const png = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg=='
    const { bundle, warnings } = normalizeBundle({
      characters: [{ name: 'Tordek', race: 'Dwarf', class: 'Fighter 2 / Cleric 1', ac: '18', hp: 30, abilities: { str: 16, dex: 12, wis: 14, int: 8 }, notes: 'Friend of [[Harbin Wester]].' }],
      npcs: [{ name: 'Harbin Wester' }],
      encounters: [
        { name: 'Ambush', creatures: ['4 goblins', 'a Bugbear', { name: 'Harbin Wester', count: 1 }], notes: 'At [[Tordek]]’s camp.' },
        { name: 'Empty', creatures: [] }
      ],
      events: [
        { title: 'Greengrass', month: 'greengrass', day: 1, yearly: true },
        { title: 'Ritual', date: { year: 1493, month: 'Mirt', day: 10 } },
        { title: 'Bad month', month: 'Smarch', day: 1 }
      ],
      handouts: [
        { title: 'Letter', text: 'Meet me at the inn.', notes: 'From Sildar' },
        { title: 'Map scrap', image: { dataUrl: png }, campaignOnly: true },
        { title: 'Nothing' }
      ]
    })
    expect(warnings).toEqual([
      'Skipped encounter "Empty" without creatures.',
      'Skipped handout "Nothing": it needs a title and text or an image (an image file next to the bundle, or a PNG/JPEG/WebP/GIF data URL).'
    ])
    const res = applyBundle(db, dir, campaign, bundle)
    expect(res.counts).toMatchObject({ characters: 1, encounters: 1, events: 2, handouts: 2 })
    expect(res.warnings).toEqual(['Calendar event "Bad month" was skipped: month "Smarch" is not in the Calendar of Harptos calendar.'])

    const pc = repo.listCharacters(db, campaign)[0]!
    expect(pc).toMatchObject({ species: 'Dwarf', classes: 'Fighter 2 / Cleric 1', level: 3, ac: 18, hpMax: 30, hpCurrent: 30, initiativeBonus: 1, passivePerception: 12, passiveInvestigation: 9 })
    const harbin = repo.listCreatures(db).find((c) => c.name === 'Harbin Wester')!
    expect(extractLinks(pc.notes)).toEqual([{ kind: 'creature', id: harbin.id }])

    const enc = repo.listEncounters(db, campaign)[0]!
    expect(enc.rules).toBe('2024')
    expect(enc.combatants.map((c) => [c.name, c.kind, c.ac])).toEqual([
      ['Goblin 1', 'creature', 15],
      ['Goblin 2', 'creature', 15],
      ['Goblin 3', 'creature', 15],
      ['Goblin 4', 'creature', 15],
      ['Bugbear', 'custom', 10],
      ['Harbin Wester', 'creature', 10]
    ])
    expect(extractLinks(enc.notes)).toEqual([{ kind: 'character', id: pc.id }])

    const cal = harptos()
    const events = repo.listCalendarEvents(db, campaign).map((e) => [e.title, dayToDate(cal, e.day).year, cal.months[dayToDate(cal, e.day).monthIndex]!.name, dayToDate(cal, e.day).day, e.yearly])
    expect(events).toEqual(
      expect.arrayContaining([
        ['Greengrass', 1492, 'Greengrass', 1, true],
        ['Ritual', 1493, 'Mirtul', 10, false]
      ])
    )

    const handouts = repo.listHandouts(db, campaign)
    expect(handouts.find((h) => h.title === 'Letter')).toMatchObject({ kind: 'text', text: 'Meet me at the inn.', notes: 'From Sildar', campaignId: null })
    const img = handouts.find((h) => h.title === 'Map scrap')!
    expect(img).toMatchObject({ kind: 'image', campaignId: campaign })
    expect(fs.existsSync(path.join(dir, ...img.imagePath!.split('/')))).toBe(true)
  })

  it('skips campaign content on the World Hub', () => {
    const { bundle } = normalizeBundle({
      characters: [{ name: 'Tordek' }],
      encounters: [{ name: 'Ambush', creatures: ['2 wolves'] }],
      events: [{ title: 'Feast', month: 1, day: 1 }],
      handouts: [{ title: 'Shared', text: 'Hi' }, { title: 'Mine', text: 'Hi', campaignOnly: true }]
    })
    const res = applyBundle(db, dir, null, bundle)
    expect(res.counts).toMatchObject({ characters: 0, encounters: 0, events: 0, handouts: 1 })
    expect(res.warnings).toHaveLength(4)
  })

  it('rolls back everything (and removes images) when something fails', () => {
    const { bundle } = normalizeBundle(BUNDLE)
    // A quest in a campaign that doesn't exist violates the foreign key part-way through.
    expect(() => applyBundle(db, dir, 'missing-campaign', bundle)).toThrow()
    expect(repo.listWikiPages(db)).toHaveLength(0)
    expect(repo.listMaps(db)).toHaveLength(0)
    expect(fs.existsSync(path.join(dir, 'maps')) ? fs.readdirSync(path.join(dir, 'maps')) : []).toEqual([])
  })

  it('skips quests without a campaign and maps with unreadable images', () => {
    const { bundle } = normalizeBundle({ ...BUNDLE, maps: [{ name: 'Broken', image: { dataUrl: 'data:image/png;base64,AAAA' } }] })
    const res = applyBundle(db, dir, null, bundle)
    expect(res.counts.quests).toBe(0)
    expect(res.counts.maps).toBe(0)
    expect(res.warnings.join(' ')).toMatch(/open a campaign/)
    expect(res.warnings.join(' ')).toMatch(/"Broken" was skipped/)
  })
})

describe('encounter groups and months', () => {
  it('reads counts from digits and words', () => {
    expect(parseEncounterGroup('4 goblins')).toEqual({ name: 'goblins', count: 4, stats: null })
    expect(parseEncounterGroup('a Bugbear')).toEqual({ name: 'Bugbear', count: 1, stats: null })
    expect(parseEncounterGroup('two Wolves (2d4)')).toEqual({ name: 'Wolves', count: 2, stats: null })
    expect(parseEncounterGroup('Owlbear')).toEqual({ name: 'Owlbear', count: 1, stats: null })
  })
  it('finds months by name, prefix or number', () => {
    expect(resolveMonth(gregorian(), 'march')).toBe(2)
    expect(resolveMonth(gregorian(), 'Dec')).toBe(11)
    expect(resolveMonth(gregorian(), '2')).toBe(1)
    expect(resolveMonth(gregorian(), 'Ju')).toBeNull()
    expect(resolveMonth(gregorian(), '13')).toBeNull()
    expect(resolveMonth(harptos(), 'Hammer')).toBe(0)
  })
})

describe('encounters in adventure text', () => {
  const goblin = { name: 'Goblin', stats: null }
  const known = [goblin, { name: 'Bugbear', stats: null }, { name: 'Wolf', stats: null }, { name: 'Giant Spider', stats: null }, { name: 'Spider', stats: null }]
  it('counts creatures in combat sentences', () => {
    expect(findEncounterGroups('Four goblins and a bugbear wait in ambush behind the rocks.', known)).toEqual([
      { name: 'Goblin', count: 4, stats: null },
      { name: 'Bugbear', count: 1, stats: null }
    ])
    expect(findEncounterGroups('3 hungry wolves circle the camp. Later, a pack of wolves howls.', known)).toEqual([{ name: 'Wolf', count: 3, stats: null }])
    expect(findEncounterGroups('A giant spider lurks in the web above.', known)).toEqual([{ name: 'Giant Spider', count: 1, stats: null }])
  })
  it('ignores passing mentions', () => {
    expect(findEncounterGroups('The innkeeper once killed a goblin with a frying pan.', known)).toEqual([])
    expect(findEncounterGroups('Goblins are common in these hills.', known)).toEqual([])
  })
  it('adds encounters to the analysis, with SRD stat blocks', () => {
    const stats = normalizeBundle({ monsters: [{ name: 'x', stats: { ac: 13, hp: 11, cr: '1/4' } }] }).bundle.creatures[0]!.stats!
    const { bundle, notes } = analyzeDocument(
      [
        { text: 'Cragmaw Hideout', level: 1 },
        { text: 'A1. Cave Mouth', level: 2 },
        { text: 'Two wolves are chained here and attack anyone who comes within reach. A goblin watches from the ledge.', level: 0 }
      ],
      'Lost Mine',
      { creatures: [{ name: 'Wolf', stats }, { name: 'Goblin', stats: null }] }
    )
    expect(bundle.encounters).toEqual([
      {
        name: 'A1. Cave Mouth',
        creatures: [
          { name: 'Wolf', count: 2, stats },
          { name: 'Goblin', count: 1, stats: null }
        ],
        notes: 'Found in [[A1. Cave Mouth]].'
      }
    ])
    expect(notes.find((n) => n.kind === 'encounter')?.confidence).toBe('medium')
  })
})

describe('encounter stat blocks from known creatures', () => {
  it('fills SRD stats unless the bundle has the creature', () => {
    const stats = normalizeBundle({ monsters: [{ name: 'x', stats: { ac: 13, hp: 11, cr: '1/4' } }] }).bundle.creatures[0]!.stats!
    const { bundle } = normalizeBundle({ npcs: [{ name: 'Klarg' }], encounters: [{ name: 'Cave', creatures: ['3 wolves', 'Klarg', '2 ghouls'] }] })
    const out = fillEncounterStats(bundle, [{ name: 'Wolf', stats }, { name: 'Klarg', stats }])
    expect(out.encounters[0]!.creatures.map((g) => [g.name, !!g.stats])).toEqual([
      ['wolves', true],
      ['Klarg', false],
      ['ghouls', false]
    ])
  })
})
