/**
 * Offline document import: markdown cleaning, Word files with hand-made headings or markdown typed
 * into them, PDF-like blocks, magic item / stat block / place / group recognition, detail fields and
 * untyped notes. Synthetic setting only (the Hollow Fen and its people are invented for these tests).
 */
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, describe, expect, it } from 'vitest'
import type { DocBlock } from '../src/shared/importBundle'
import { cleanInlineMarkdown, isMarkdownRule, markdownToDocBlocks, tableRow } from '../src/shared/docText'
import { extractDocx } from '../src/main/services/docxText'
import { textToBlocks } from '../src/main/services/importFiles'
import { writeZip } from '../src/main/services/zip'
import { analyzeDocument, itemTypeLine, tidyTitle } from '../src/renderer/lib/docAnalyzer'
import { notesToBundle } from '../src/renderer/lib/notesImport'

const FEN = `# Notes: The Hollow Fen

A few notes for the next sessions.

## Places

### Reedmarket

Reedmarket is a stilted village of about 300 people built over the fen. Its walkways creak in the wind.

**Population:** 300
**Ruler:** The Reeve of the Stilts

#### History

Founded by eel trappers a century ago.

### Old Weir Abbey

The ruins of an abbey stand on the weir. A drowned order still keeps vigil in the flooded cloister.

## Groups

### The Lantern Circle

The Lantern Circle is a secret society of lamplighters who watch the fen roads at night.

**Leader:** the Wick-Mother

## Magic Items

### Charm of Still Water
*Wondrous item, uncommon (requires attunement)*

While you wear this charm, you can walk on still water as if it were solid ground.

### Fenreed Bow (Rare)

Arrows fired from this bow make no sound.

### Stone of Echoes

A smooth grey stone that repeats the last thing whispered to it.

Thornglass Dagger. Weapon (dagger), rare. You gain a +1 bonus to attack and damage rolls made with this magic weapon.

## Bestiary

### Reed Stalker
*Medium monstrosity, unaligned*

**Armor Class:** 14 (natural armor)
**Hit Points:** 33 (6d8 + 6)
**Speed:** 30 ft.

| STR | DEX | CON | INT | WIS | CHA |
|---|---|---|---|---|---|
| 14 (+2) | 15 (+2) | 12 (+1) | 3 (-4) | 12 (+1) | 6 (-2) |

**Senses** darkvision 60 ft., passive Perception 11
**Languages** —
**Challenge** 2 (450 XP)

***Ambusher.*** The stalker has advantage on attack rolls against surprised creatures.

### Actions

***Bite.*** *Melee Weapon Attack:* +4 to hit, reach 5 ft., one target. *Hit:* 7 (1d10 + 2) piercing damage.

## People

### Abbot Corran

Abbot Corran is an old human priest who keeps the abbey's last candle. He is patient and sad.
`

const dirs: string[] = []
afterAll(() => dirs.forEach((d) => rmSync(d, { recursive: true, force: true })))

/** A .docx from paragraph XML (and optional styles), written with the app's ZIP writer. */
function docx(paragraphs: string, styles?: string): Buffer {
  const dir = mkdtempSync(join(tmpdir(), 'rf-docx-'))
  dirs.push(dir)
  const file = join(dir, 'test.docx')
  const entries = [{ name: 'word/document.xml', data: Buffer.from(`<w:document xmlns:w="x"><w:body>${paragraphs}</w:body></w:document>`) }]
  if (styles) entries.push({ name: 'word/styles.xml', data: Buffer.from(styles) })
  writeZip(file, entries, 'test document')
  return readFileSync(file)
}
const run = (text: string, props = '') => `<w:r>${props ? `<w:rPr>${props}</w:rPr>` : ''}<w:t xml:space="preserve">${text}</w:t></w:r>`
const para = (...runs: string[]) => `<w:p>${runs.join('')}</w:p>`

describe('markdown cleaning', () => {
  it('strips emphasis, links and bullets but keeps wiki links', () => {
    expect(cleanInlineMarkdown('***Ambusher.*** The stalker **hides** in _reeds_.')).toBe('Ambusher. The stalker hides in reeds.')
    expect(cleanInlineMarkdown('* Walk to [the weir](https://example.com) and [[Reedmarket]]')).toBe('- Walk to the weir and [[Reedmarket]]')
    expect(cleanInlineMarkdown('> A quoted line')).toBe('A quoted line')
    expect(cleanInlineMarkdown('snake_case_name stays')).toBe('snake_case_name stays')
  })

  it('reads table rows as cells and drops rules and alignment rows', () => {
    expect(tableRow('| STR | DEX | CON |')).toBe('STR | DEX | CON')
    expect(tableRow('not a row')).toBeNull()
    expect(isMarkdownRule('|---|:--:|---|')).toBe(true)
    expect(isMarkdownRule('***')).toBe(true)
    expect(isMarkdownRule('- a list item')).toBe(false)
  })

  it('turns a markdown file into heading and paragraph blocks', () => {
    const blocks = markdownToDocBlocks('# Title\n\nSome **bold** text\nsecond line\n\n---\n\n## Part\n| a | b |\n|---|---|\n| 1 | 2 |\n\n```\ncode\n```')
    expect(blocks).toEqual<DocBlock[]>([
      { text: 'Title', level: 1 },
      { text: 'Some bold text\nsecond line', level: 0 },
      { text: 'Part', level: 2 },
      { text: 'a | b\n1 | 2', level: 0 },
      { text: 'code', level: 0 }
    ])
    // Text files go through the same reader.
    expect(textToBlocks('## Part\n*Wondrous item, rare*')).toEqual([{ text: 'Part', level: 2 }, { text: 'Wondrous item, rare', level: 0 }])
  })
})

describe('Word files with hand-made formatting', () => {
  it('makes headings from larger font sizes, biggest first', () => {
    const big = (sz: number, text: string) => para(run(text, `<w:sz w:val="${sz}"/>`))
    const body = 'Reedmarket is a stilted village built over the fen, with creaking walkways and eel traps under every house.'
    const blocks = extractDocx(docx([big(40, 'Notes on the Fen'), para(run(body)), big(32, 'Places'), big(28, 'Reedmarket'), para(run(body)), para(run(body))].join('')))
    expect(blocks.map((b) => [b.text.slice(0, 16), b.level])).toEqual([
      ['Notes on the Fen', 1],
      [body.slice(0, 16), 0],
      ['Places', 2],
      ['Reedmarket', 3],
      [body.slice(0, 16), 0],
      [body.slice(0, 16), 0]
    ])
  })

  it('splits a bold name ended by a line break from its item line', () => {
    const p = `<w:p>${run('Charm of Still Water', '<w:b/>')}<w:r><w:br/></w:r>${run('Wondrous item, uncommon', '<w:i/>')}</w:p>`
    expect(extractDocx(docx(p))).toEqual([
      { text: 'Charm of Still Water', level: 4 },
      { text: 'Wondrous item, uncommon', level: 0 }
    ])
  })

  it('reads markdown typed into Word: headings, emphasis and tables', () => {
    const lines = ['# Bestiary', '## Reed Stalker', '**Armor Class** 14', '| STR | DEX | CON | INT | WIS | CHA |', '|---|---|---|---|---|---|', '| 14 (+2) | 15 (+2) | 12 (+1) | 3 (-4) | 12 (+1) | 6 (-2) |']
    expect(extractDocx(docx(lines.map((l) => para(run(l))).join('')))).toEqual([
      { text: 'Bestiary', level: 1 },
      { text: 'Reed Stalker', level: 2 },
      { text: 'Armor Class 14', level: 0 },
      { text: 'STR | DEX | CON | INT | WIS | CHA', level: 0 },
      { text: '14 (+2) | 15 (+2) | 12 (+1) | 3 (-4) | 12 (+1) | 6 (-2)', level: 0 }
    ])
  })
})

describe('magic item lines', () => {
  it('reads the usual type and rarity forms', () => {
    const fields = (l: string) => {
      const r = itemTypeLine(l)
      return r && [r.itemType, r.rarity, r.attunement]
    }
    expect(fields('Wondrous item, rare (requires attunement)')).toEqual(['Wondrous Item', 'Rare', 'Requires attunement'])
    expect(fields('*Ring, uncommon*')).toEqual(['Ring', 'Uncommon', ''])
    expect(fields('Rare wondrous item')).toEqual(['Wondrous Item', 'Rare', ''])
    expect(fields('Weapon (longsword), very rare (requires attunement by a paladin)')).toEqual(['Weapon', 'Very Rare', 'Requires attunement by a paladin'])
    expect(fields('Armor (shield), rare')).toEqual(['Armor', 'Rare', ''])
    expect(fields('Amulet, uncommon')).toEqual(['Wondrous Item', 'Uncommon', ''])
    expect(fields('Wondrous Item (amulet), Uncommon (Requires Attunement)')).toEqual(['Wondrous Item', 'Uncommon', 'Requires attunement'])
    expect(fields('Rare (requires attunement)')).toEqual(['', 'Rare', 'Requires attunement'])
    expect(itemTypeLine('The ring is rare and old.')).toBeNull()
    expect(itemTypeLine('Rarely used by anyone.')).toBeNull()
  })

  it('finds items by type line, labels, title or inline paragraph', () => {
    const one = (blocks: DocBlock[]) => analyzeDocument(blocks, 'Items').bundle.wiki.map((w) => [w.title, w.type, w.fields])
    const desc = { text: 'While you hold it, you hear whispers from the fen.', level: 0 }
    expect(one([{ text: 'Ember Charm', level: 2 }, { text: 'Type: Wondrous item | Rarity: Rare | Attunement: yes', level: 0 }, desc])).toEqual([
      ['Ember Charm', 'item', { itemType: 'Wondrous Item', rarity: 'Rare', attunement: 'Requires attunement' }]
    ])
    expect(one([{ text: 'Ember Charm (Very Rare)', level: 2 }, desc])).toEqual([['Ember Charm', 'item', { rarity: 'Very Rare' }]])
    expect(one([{ text: 'Ember Charm — Ring, rare', level: 2 }, desc])).toEqual([['Ember Charm', 'item', { itemType: 'Ring', rarity: 'Rare' }]])
    expect(one([{ text: 'Ember Charm. Wondrous item, rare', level: 2 }, desc])).toEqual([['Ember Charm', 'item', { itemType: 'Wondrous Item', rarity: 'Rare' }]])
    // A name and its type line inside one block (a PDF paragraph), twice in a row.
    const pdf = one([
      { text: 'Magic Items', level: 2 },
      { text: 'Ember Charm\nWondrous item, rare', level: 0 },
      desc,
      { text: 'Fenreed Bow\nWeapon (longbow), uncommon', level: 0 },
      { text: 'Arrows fired from this bow make no sound.', level: 0 }
    ])
    expect(pdf.map((p) => [p[0], p[1]])).toEqual([['Ember Charm', 'item'], ['Fenreed Bow', 'item']])
  })
})

describe('a campaign document', () => {
  const { bundle, notes } = analyzeDocument(textToBlocks(FEN), 'Hollow Fen')
  const page = (title: string) => bundle.wiki.find((w) => w.title === title)

  it('does not import the document title, group headings or stat block parts as pages', () => {
    const titles = bundle.wiki.map((w) => w.title)
    expect(titles).not.toContain('Notes: The Hollow Fen')
    for (const t of ['Places', 'Groups', 'Magic Items', 'Bestiary', 'People', 'Actions', 'History']) expect(titles).not.toContain(t)
    expect(bundle.wiki.filter((w) => w.type === 'lore')).toEqual([])
  })

  it('fills place details and keeps detail sub-headings in their entry', () => {
    const town = page('Reedmarket')!
    expect(town.type).toBe('location')
    expect(town.fields).toEqual({ population: '300', ruler: 'The Reeve of the Stilts', kind: 'Village' })
    expect(town.content).toContain('### History')
    expect(town.content).toContain('eel trappers')
    expect(town.content).not.toContain('Population')
    expect(page('Old Weir Abbey')).toMatchObject({ type: 'location', fields: { kind: 'Building' } })
    expect(bundle.creatures.some((c) => c.name === 'Old Weir Abbey')).toBe(false)
  })

  it('reads groups and their leader', () => {
    expect(page('The Lantern Circle')).toMatchObject({ type: 'faction', fields: { leader: 'the Wick-Mother' } })
    expect(bundle.creatures.some((c) => c.name === 'The Lantern Circle')).toBe(false)
  })

  it('reads magic items with their fields, under a group heading even without a type line', () => {
    expect(page('Charm of Still Water')).toMatchObject({ type: 'item', fields: { itemType: 'Wondrous Item', rarity: 'Uncommon', attunement: 'Requires attunement' } })
    expect(page('Charm of Still Water')!.content).not.toContain('Wondrous item')
    expect(page('Fenreed Bow')).toMatchObject({ type: 'item', fields: { rarity: 'Rare' } })
    expect(page('Stone of Echoes')?.type).toBe('item')
    expect(page('Thornglass Dagger')).toMatchObject({ type: 'item', fields: { itemType: 'Weapon', rarity: 'Rare' } })
  })

  it('reads a markdown stat block (colons, bold labels, a table of scores)', () => {
    const stalker = bundle.creatures.find((c) => c.name === 'Reed Stalker')!
    expect(stalker.kind).toBe('monster')
    expect(stalker.stats).toMatchObject({ ac: 14, hp: 33, cr: '2', abilities: { str: 14, dex: 15, con: 12, int: 3, wis: 12, cha: 6 } })
    expect(stalker.stats!.traits.map((t) => t.name)).toEqual(['Ambusher'])
    expect(stalker.stats!.actions.map((a) => a.name)).toEqual(['Bite'])
  })

  it('tells people from places', () => {
    expect(bundle.creatures.find((c) => c.name === 'Abbot Corran')?.kind).toBe('npc')
    expect(notes.find((n) => n.name === 'Reedmarket')?.confidence).toBe('high')
  })

  it('reads stat block labels with colons, pipes and the British spelling, and a 2024 hit point line', () => {
    const base = ['Medium monstrosity, unaligned', 'Armour Class: 14', 'Initiative +2 (12)', 'Proficiency Bonus +2', 'Saves Dex +4', 'Hit Points | 33 (6d8 + 6)', 'Speed 30 ft.', 'STR | DEX | CON | INT | WIS | CHA', '14 (+2) | 15 (+2) | 12 (+1) | 3 (-4) | 12 (+1) | 6 (-2)', 'Challenge 2 (450 XP)']
    const { bundle: b } = analyzeDocument([{ text: 'Fen Lurker', level: 2 }, ...base.map((text) => ({ text, level: 0 }))], 'x')
    expect(b.creatures[0]).toMatchObject({ name: 'Fen Lurker', stats: { ac: 14, hp: 33, saves: { dex: 4 }, abilities: { str: 14 } } })
    expect(b.wiki).toEqual([])
  })
})

describe('untyped notes', () => {
  it('reads what a note describes instead of making everything lore', () => {
    const { bundle } = notesToBundle(
      [
        { path: 'Vault/Charm of Still Water.md', text: '*Wondrous item, uncommon*\n\nYou can walk on still water.' },
        { path: 'Vault/Reedmarket.md', text: 'Reedmarket is a stilted village over the fen.\n\n**Population:** 300\n\n## The Eel Market\nStalls of smoked eel.\n\n## The Old Mill\nA ruin.' },
        { path: 'Vault/Old Tales.md', text: 'Long ago the fen was a lake.' },
        { path: 'Places/Weir Bridge.md', text: 'A rotten bridge.' }
      ],
      'Vault'
    )
    const kinds = Object.fromEntries(bundle.wiki.map((w) => [w.title, [w.type, w.fields]]))
    expect(kinds['Charm of Still Water']).toEqual(['item', { itemType: 'Wondrous Item', rarity: 'Uncommon' }])
    // One place with a few sub-headings stays one page.
    expect(kinds['Reedmarket']).toEqual(['location', { population: '300', kind: 'Village' }])
    expect(bundle.wiki.find((w) => w.title === 'Reedmarket')!.content).toContain('The Old Mill')
    expect(kinds['Old Tales']?.[0]).toBe('lore')
    expect(kinds['Weir Bridge']?.[0]).toBe('location')
    expect(bundle.wiki).toHaveLength(4)
  })

  it('reads a whole campaign document saved as one note', () => {
    const { bundle } = notesToBundle([{ path: 'Vault/Hollow Fen.md', text: FEN }], 'Vault')
    expect(bundle.wiki.map((w) => w.title)).not.toContain('Hollow Fen')
    expect(bundle.wiki.find((w) => w.title === 'Reedmarket')?.type).toBe('location')
    expect(bundle.wiki.find((w) => w.title === 'Charm of Still Water')?.type).toBe('item')
    expect(bundle.creatures.find((c) => c.name === 'Reed Stalker')?.stats?.ac).toBe(14)
  })
})

describe('layouts from exported campaign files', () => {
  const B = (text: string, level = 0): DocBlock => ({ text, level })

  it('keeps a stat block whole when its score row is set as a heading and wraps', () => {
    const { bundle } = analyzeDocument([
      B('Bestiary', 1),
      B('QUAG BEHEMOTH', 2),
      B('Huge monstrosity, unaligned'),
      B('Armor Class 15 (natural armor)\nHit Points 126 (11d12 + 55)\nSpeed 40 ft., swim 30 ft.'),
      B('STR DEX CON INT WIS CHA', 4),
      B('22 (+6) 9 (-1) 20 (+5) 3 (-4) 12 (+1)', 3),
      B('8 (-1)', 3),
      B('Senses darkvision 60 ft., passive Perception 11\nLanguages —\nChallenge 7 (2,900 XP)'),
      B('Actions', 3),
      B('Slam. Melee Weapon Attack: +9 to hit, reach 10 ft., one target. Hit: 22 (3d10 + 6) bludgeoning damage.')
    ], 'Fen Bestiary')
    expect(bundle.creatures).toHaveLength(1)
    expect(bundle.creatures[0]).toMatchObject({ name: 'Quag Behemoth', stats: { ac: 15, hp: 126, abilities: { str: 22, dex: 9, int: 3, cha: 8 } } })
    expect(bundle.creatures[0]!.stats!.actions.map((a) => a.name)).toEqual(['Slam'])
    expect(bundle.wiki).toEqual([])
  })

  it('reads labels and values on separate lines, and trait names set as big headings', () => {
    const { bundle } = analyzeDocument([
      B('Mud Toad', 2),
      B('Small beast, unaligned'),
      B('Armor Class\n12\nHit Points\n9 (2d6 + 2)\nSpeed\n20 ft., swim 30 ft.'),
      B('STR\n8 (-1)\nDEX\n14 (+2)\nCON\n12 (+1)\nINT\n2 (-4)\nWIS\n10 (+0)\nCHA\n3 (-4)'),
      B('Challenge\n1/8 (25 XP)'),
      B('Reed Slip', 2),
      B('The toad vanishes among the reeds until it moves.'),
      B('Actions', 3),
      B('Bite. Melee Weapon Attack: +4 to hit, reach 5 ft., one target. Hit: 4 (1d4 + 2) piercing damage.'),
      B('Reactions', 3),
      B('Puff Up. When hit, the toad swells and gains 2 AC against the next attack.'),
      B('Old Mill', 2),
      B('A ruined mill by the river.')
    ], 'Fen Notes')
    const toad = bundle.creatures.find((c) => c.name === 'Mud Toad')!
    expect(toad.stats).toMatchObject({ ac: 12, hp: 9, speed: '20 ft., swim 30 ft.', cr: '1/8', abilities: { str: 8, dex: 14, cha: 3 } })
    expect(toad.stats!.traits.map((t) => t.name)).toEqual(['Reed Slip'])
    expect(toad.stats!.reactions.map((t) => t.name)).toEqual(['Puff Up'])
    expect(bundle.wiki.map((w) => [w.title, w.type])).toEqual([['Old Mill', 'location']])
  })

  it('gives parts after a stat block to the creature, never pages of their own', () => {
    const { bundle } = analyzeDocument([
      B('Weir Hound', 2),
      B('Medium beast, unaligned'),
      B('Armor Class 13\nHit Points 22 (4d8 + 4)\nSpeed 40 ft.\nChallenge 1 (200 XP)'),
      B('Additional Details', 2),
      B('Fen folk keep them to guard the eel traps.'),
      B('Bestiary', 1),
      B('Actions', 2),
      B('Every creature here can also take the Dodge action.')
    ], 'Fen Notes')
    expect(bundle.creatures.find((c) => c.name === 'Weir Hound')!.notes).toContain('Fen folk keep them')
    expect(bundle.wiki.map((w) => w.title)).not.toContain('Actions')
    expect(bundle.wiki.map((w) => w.title)).not.toContain('Additional Details')
  })

  it('reads item lines without commas and folds an item\'s parts into it', () => {
    const fields = (l: string) => {
      const r = itemTypeLine(l)
      return r && [r.itemType, r.rarity]
    }
    expect(fields('Consumable Common')).toEqual(['Consumable', 'Common'])
    expect(fields('Weapon (sickle) Uncommon')).toEqual(['Weapon', 'Uncommon'])
    expect(fields('Adventuring gear, uncommon')).toEqual(['Adventuring Gear', 'Uncommon'])
    expect(fields('Focus, rare')).toEqual(['Focus', 'Rare'])
    expect(fields('Elixir, very rare')).toEqual(['Potion', 'Very Rare'])
    expect(itemTypeLine('Food is common here.')).toBeNull()
    const { bundle } = analyzeDocument([
      B('Equipment', 1),
      B('Fen Tonic', 2),
      B('Two grey pellets in a reed tube'),
      B('Consumable Common'),
      B('Settles the stomach after a bad meal of eel.'),
      B('Hookblade', 2),
      B('Weapon (sickle) Uncommon'),
      B('A hooked blade forged from bog iron.'),
      B('Attunement', 3),
      B('Requires attunement by a ranger.'),
      B('Additional Details', 2),
      B('Smiths in the fen still argue about who made the first one.')
    ], 'Fen Gear')
    const items = Object.fromEntries(bundle.wiki.map((w) => [w.title, [w.type, w.fields]]))
    expect(Object.keys(items)).toEqual(['Fen Tonic', 'Hookblade'])
    expect(items['Fen Tonic']).toEqual(['item', { itemType: 'Consumable', rarity: 'Common' }])
    expect(items['Hookblade']).toEqual(['item', { itemType: 'Weapon', rarity: 'Uncommon', attunement: 'Requires attunement by a ranger' }])
    expect(bundle.wiki.find((w) => w.title === 'Hookblade')!.content).toContain('### Additional Details')
  })

  it('knows places by their names: outposts, camps, crossings and wild places', () => {
    const places: [string, string, string][] = [
      ['Sunken Watch Post', 'A collapsed tower of grey stone overlooks the old road.', 'Building'],
      ['Old Heron Nest', 'High in the dead trees, a nest of reeds the size of a hut.', 'Wilderness'],
      ['Reedwall Palisade', 'A wall of sharpened stakes around the cutters\' huts.', 'Building'],
      ['Mudgate Redoubt', 'A squat earthwork guarding the causeway, held by ten soldiers.', 'Building'],
      ['Sluice-Pass Waystation', 'Travellers rest here before the long walk.', 'Building'],
      ['Eelford', 'A farming village at the river crossing, about 200 people.', 'Village'],
      ['Lantern Vigil', 'Monks keep a lamp burning at the edge of the fen.', 'Building'],
      ['Poacher Encampment', 'Tents and a cookfire hidden in the reeds; a dozen poachers sleep here.', 'Landmark'],
      ['Heron Gap', 'A narrow gap between two hills where the wind never stops.', 'Wilderness']
    ]
    const { bundle } = analyzeDocument(places.flatMap(([t, d]) => [B(t, 2), B(d)]), 'Fen Places')
    expect(bundle.wiki.map((w) => [w.title, w.type, w.fields?.kind])).toEqual(places.map(([t, , k]) => [t, 'location', k]))
  })

  it('sets titles written in capitals in title case', () => {
    expect(tidyTitle('QUAG BEHEMOTH')).toBe('Quag Behemoth')
    expect(tidyTitle('REED-WALL WATCH')).toBe('Reed-Wall Watch')
    expect(tidyTitle('CHAPTER II: THE TALE OF A MILL')).toBe('Chapter II: The Tale of a Mill')
    expect(tidyTitle('IMPORTANT NPCS')).toBe('Important NPCs')
    expect(tidyTitle("O'BRANNAN'S REST")).toBe("O'Brannan's Rest")
    expect(tidyTitle('Fen Tonic')).toBe('Fen Tonic')
  })
})
