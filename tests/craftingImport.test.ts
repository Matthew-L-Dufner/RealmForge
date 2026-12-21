import Database from 'better-sqlite3'
import { drizzle } from 'drizzle-orm/better-sqlite3'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import type { WorldDb } from '../src/main/db/client'
import { runMigrations } from '../src/main/db/migrate'
import * as repo from '../src/main/db/repo'
import * as schema from '../src/main/db/schema'
import { applyBundle } from '../src/main/services/bundleImporter'
import { recipeFromPage } from '../src/renderer/lib/crafting'
import {
  professionOfHeading,
  professionTablePatches,
  professionTextPatches,
  recipeColumns,
  recipesFromTable,
  recognizeRecipe,
  rowCells,
  splitRecipes,
  type ProfessionPatch
} from '../src/renderer/lib/craftingImport'
import { analyzeDocument } from '../src/renderer/lib/docAnalyzer'
import { recognizeHomebrew } from '../src/renderer/lib/homebrewImport'
import { fromReview, reviewSummary, toReview } from '../src/renderer/lib/importReview'
import { notesToBundle } from '../src/renderer/lib/notesImport'
import { houseRulesFromBlocks } from '../src/renderer/lib/rulesImport'
import { markdownToDocBlocks } from '../src/shared/docText'
import { activeRules, type HouseRuleParamsMap } from '../src/shared/houseRules'
import { normalizeBundle, type BundleHouseRule, type DocBlock } from '../src/shared/importBundle'
import { defaultCrafting, defaultGathering, defaultProfessions } from '../src/shared/professions'

const H = (text: string, level = 1): DocBlock => ({ text, level })
const P = (text: string): DocBlock => ({ text, level: 0 })
const none = new Set<string>()
const existing = { wiki: none, creature: none, quest: none, table: none, map: none }

/** The settings a list of patches gives each of the three rules, from their defaults. */
function applied(patches: ProfessionPatch[]) {
  const params = { professions: defaultProfessions(), gathering: defaultGathering(), crafting: defaultCrafting() }
  for (const p of patches) p.apply(params[p.kind] as never)
  return params
}
const kinds = (patches: ProfessionPatch[]) => patches.map((p) => p.kind)
const byKind = <K extends keyof HouseRuleParamsMap>(rules: BundleHouseRule[], kind: K) => {
  const r = rules.find((x) => x.kind === kind)
  if (!r) throw new Error(`no ${kind} rule`)
  return r as BundleHouseRule & { params: HouseRuleParamsMap[K] }
}

const opened: { dir: string; sqlite: Database.Database }[] = []
function makeWorld(): { db: WorldDb; dir: string } {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'rf-craftimport-'))
  for (const f of ['maps', 'tokens', 'handouts']) fs.mkdirSync(path.join(dir, f))
  const sqlite = new Database(':memory:')
  sqlite.pragma('foreign_keys = ON')
  runMigrations(sqlite)
  const db = drizzle(sqlite, { schema })
  repo.ensureWorldRow(db, 'Brindle')
  opened.push({ dir, sqlite })
  return { db, dir }
}
afterEach(() => {
  for (const w of opened.splice(0)) {
    w.sqlite.close()
    fs.rmSync(w.dir, { recursive: true, force: true })
  }
})

describe('recipe tables', () => {
  it('knows a recipe table by its name and materials columns, and one more about the work', () => {
    expect(rowCells('| Item | Materials | Blocks |')).toEqual(['Item', 'Materials', 'Blocks'])
    expect(rowCells('|---|---|---|')).toEqual([])
    expect(rowCells('Just a sentence.')).toEqual([])
    expect(recipeColumns(['Item', 'Materials', 'Blocks'])).toMatchObject({ name: 0, materials: 1, blocks: 2 })
    expect(recipeColumns(['Item', 'Materials'])).toBeNull()
    expect(recipeColumns(['Tier', 'Search DC'])).toBeNull()
    expect(recipeColumns(['Name', 'Cost', 'Weight'])).toBeNull()
  })

  it('turns rows into recipe pages with their fields', () => {
    const pages = recipesFromTable(
      ['Item', 'Profession', 'Materials', 'Work Blocks', 'DC', 'Yield'],
      [
        ['Copper Kettle', 'Tinkering', '2 copper ingot, 1 rivet', '3', '12', '1 copper kettle'],
        ['Brass Hinge', 'Tinkering', '1 brass ingot', '1-2', '—', '4 brass hinge'],
        ['', '', '', '', '', '']
      ]
    )
    expect(pages.map((p) => [p.title, p.type, p.fields])).toEqual([
      ['Copper Kettle', 'recipe', { profession: 'Tinkering', materials: '2 copper ingot, 1 rivet', dc: '12', blocks: '3', result: '1 copper kettle' }],
      ['Brass Hinge', 'recipe', { profession: 'Tinkering', materials: '1 brass ingot', blocks: '1-2', result: '4 brass hinge' }]
    ])
  })

  it('reads category tables (examples, a DC modifier, base blocks) and refining tables', () => {
    const goods = recipesFromTable(
      ['Category', 'Examples', 'Materials', 'Complexity', 'DC Modifier', 'Base Blocks'],
      [['Small Tools', 'Awl, Chisel', '1 copper ingot', 'Simple', '0', '2']]
    )
    expect(goods[0]).toMatchObject({ title: 'Small Tools', fields: { makes: 'Awl, Chisel', materials: '1 copper ingot', complexity: 'Simple', dc: '+0', blocks: '2' } })
    const refining = recipesFromTable(['Raw Material', 'Refined', 'Time (hours)', 'DC'], [['3 copper ore', 'Copper Ingot', '2', '10']])
    expect(refining[0]).toMatchObject({ title: 'Copper Ingot', fields: { materials: '3 copper ore', blocks: '2 hours', dc: '10' } })
    expect(professionOfHeading('Tinkering Recipes')).toBe('Tinkering')
    expect(professionOfHeading('2. Brewing Formulas')).toBe('Brewing')
    expect(professionOfHeading('Recipes')).toBe('')
  })

  it('splits recipe tables and labelled recipe sections out of document blocks', () => {
    const blocks = [
      H('Workshop'),
      H('Tinkering Recipes', 2),
      P('Item | Materials | Blocks'),
      P('Copper Kettle | 2 copper ingot | 3'),
      P('Tin Whistle | 1 tin ingot | 1'),
      H('Brass Lantern', 2),
      P('Materials: 2 brass ingot, 1 glass pane'),
      P('Work: 4 blocks'),
      P('A lantern with a shutter.'),
      H('The Old Forge', 2),
      P('A smoky hall by the river.')
    ]
    const tables = splitRecipes(blocks)
    expect(tables.recipes.map((r) => [r.title, r.fields.profession])).toEqual([
      ['Copper Kettle', 'Tinkering'],
      ['Tin Whistle', 'Tinkering']
    ])
    expect(tables.rest.map((b) => b.text)).not.toContain('Copper Kettle | 2 copper ingot | 3')
    expect(tables.rest.map((b) => b.text)).toContain('Materials: 2 brass ingot, 1 glass pane')
    const all = splitRecipes(blocks, { sections: true })
    expect(all.recipes.map((r) => r.title)).toEqual(['Copper Kettle', 'Tin Whistle', 'Brass Lantern'])
    expect(all.recipes[2]).toMatchObject({ fields: { materials: '2 brass ingot, 1 glass pane', blocks: '4 blocks' }, content: 'A lantern with a shutter.' })
    expect(all.rest.map((b) => b.text)).toEqual(['Workshop', 'Tinkering Recipes', 'The Old Forge', 'A smoky hall by the river.'])
  })
})

describe('labelled recipes', () => {
  it('needs a materials line and one about the work', () => {
    expect(recognizeRecipe(['Materials: 2 copper ingot', 'Crafting DC: 12', 'Makes: 2 copper rivets'])).toMatchObject({ fields: { materials: '2 copper ingot', dc: '12', result: '2 copper rivets' }, used: [0, 1, 2] })
    expect(recognizeRecipe(['Ingredients: 1 sage, 1 honey', 'Makes: tea, tonic', 'Time: 30 minutes'])).toMatchObject({ fields: { materials: '1 sage, 1 honey', makes: 'tea, tonic', blocks: '30 minutes' } })
    expect(recognizeRecipe(['Materials: wood and nails'])).toBeNull()
    expect(recognizeRecipe(['Blocks of stone lie everywhere.', 'Materials: rubble'])).toBeNull()
  })

  it('is homebrew content, after spells and classes', () => {
    const r = recognizeHomebrew('Brass Lantern (Recipe)', ['Profession: Tinkering', 'Materials: 2 brass ingot', 'Complexity: Standard', 'A lantern.'])
    expect(r).toMatchObject({ type: 'recipe', title: 'Brass Lantern', fields: { profession: 'Tinkering', materials: '2 brass ingot', complexity: 'Standard' } })
    // A spell's Components line is not a recipe's.
    expect(recognizeHomebrew('Spark', ['1st-level evocation', 'Casting Time: 1 action', 'Range: 30 feet', 'Components: V, S', 'Duration: Instantaneous'])?.type).toBe('spell')
  })
})

describe('profession, gathering and crafting tables', () => {
  const heading = 'Professions'

  it('reads mastery ranks (cumulative or per rank), gear, study, professions and paces', () => {
    const cumulative = applied(professionTablePatches(['Rank', 'XP', 'Bonus', 'Breakthrough'], [['Prentice', '50', '+1', ''], ['Hand', '200', '+2', 'A trial piece']], { heading }))
    expect(cumulative.professions.ranks).toEqual([
      { title: 'Untrained', xp: 0, bonus: 0, gate: false },
      { title: 'Prentice', xp: 50, bonus: 1, gate: false },
      { title: 'Hand', xp: 200, bonus: 2, gate: true }
    ])
    const steps = applied(professionTablePatches(['Title', 'XP to next rank'], [['Prentice', '50'], ['Hand', '150'], ['Elder', '0']], { heading }))
    expect(steps.professions.ranks.map((r) => [r.title, r.xp])).toEqual([
      ['Prentice', 0],
      ['Hand', 50],
      ['Elder', 200]
    ])
    const ranks = steps.professions.ranks
    const gear = applied(professionTablePatches(['Tools', 'Bonus', 'Minimum rank'], [['Bent tongs', '+1', '—'], ['Good tongs', '+2', 'Hand']], { heading, ranks }))
    expect(gear.professions.gear).toEqual([
      { id: 'bent-tongs', name: 'Bent tongs', bonus: 1, minRank: 0 },
      { id: 'good-tongs', name: 'Good tongs', bonus: 2, minRank: 1 }
    ])
    const study = applied(professionTablePatches(['Study source', 'XP per session', 'Up to rank'], [['Pamphlet', '5', '1'], ['Old master', '30', '—']], { heading }))
    expect(study.professions.study).toEqual([
      { id: 'pamphlet', name: 'Pamphlet', xp: 5, capRank: 1 },
      { id: 'old-master', name: 'Old master', xp: 30, capRank: null }
    ])
    const list = applied(professionTablePatches(['Profession', 'Type'], [['Tinkering', 'Crafting'], ['Reed-cutting', 'Gathering'], ['Herbalism', '']], { heading }))
    expect(list.professions.professions).toEqual([
      { name: 'Tinkering', kind: 'crafting' },
      { name: 'Reed-cutting', kind: 'gathering' },
      { name: 'Herbalism', kind: 'gathering' }
    ])
    expect(applied(professionTablePatches(['Pace', 'Searches per day'], [['Hurried', '0'], ['Careful', '3']], { heading: 'Gathering' })).gathering.pace).toEqual([
      { pace: 'Hurried', rolls: 0 },
      { pace: 'Careful', rolls: 3 }
    ])
  })

  it('reads resource tiers (with points, time and XP) and the work by tier, and complexity levels', () => {
    const patches = professionTablePatches(['Tier', 'Search DC', 'Points per unit', 'Hours per unit', 'XP per unit', 'Work ×'], [['Scrap', '9', '3', '0.5', '1', '1'], ['Choice', '16', '6', '2', '6', '2']], { heading: 'Gathering' })
    expect(kinds(patches)).toEqual(['gathering', 'crafting'])
    const p = applied(patches)
    expect(p.gathering.yield).toBe('points')
    expect(p.gathering.tiers).toEqual([
      { id: 'scrap', name: 'Scrap', dc: 9, pointsPerUnit: 3, minutesPerUnit: 30, xpPerUnit: 1 },
      { id: 'choice', name: 'Choice', dc: 16, pointsPerUnit: 6, minutesPerUnit: 120, xpPerUnit: 6 }
    ])
    expect(p.crafting.tierBlocks).toEqual([
      { tier: 'scrap', multiplier: 1 },
      { tier: 'choice', multiplier: 2 }
    ])
    expect(applied(professionTablePatches(['Material tier', 'Blocks multiplier'], [['Choice', '×3']], { heading: 'Crafting' })).crafting.tierBlocks).toEqual([{ tier: 'choice', multiplier: 3 }])
    expect(applied(professionTablePatches(['Complexity', 'DC modifier'], [['Plain', '+0'], ['Fiddly', '+3'], ['Masterpiece', '+7']], { heading: 'Crafting' })).crafting.complexity).toEqual([
      { id: 'plain', name: 'Plain', dc: 0 },
      { id: 'fiddly', name: 'Fiddly', dc: 3 },
      { id: 'masterpiece', name: 'Masterpiece', dc: 7 }
    ])
  })

  it('leaves other tables alone', () => {
    // A character level table outside a professions section belongs to the levelling rules.
    expect(professionTablePatches(['Level', 'XP'], [['1', '0'], ['2', '300']], { heading: 'Advancement' })).toEqual([])
    expect(professionTablePatches(['Item', 'Materials', 'Blocks'], [['Kettle', '2 copper', '3']], { heading: 'Crafting' })).toEqual([])
    expect(professionTablePatches(['Skill', 'Ability'], [['Stealth', 'DEX']], { heading: 'Crafting' })).toEqual([])
  })
})

describe('profession, gathering and crafting sentences', () => {
  const one = (text: string, context = 'Crafting') => applied(professionTextPatches(text, context))

  it('reads work blocks, work days, failures, criticals and XP', () => {
    expect(one('Crafting is done in 15-minute blocks.').crafting.blockMinutes).toBe(15)
    expect(one('Each work block lasts an hour; an 8-hour work day is the most anyone works.').crafting).toMatchObject({ blockMinutes: 60, workDayHours: 8 })
    expect(one('On a failed check, half the materials are lost.').crafting.failReturnPct).toBe(50)
    expect(one('A failed check returns 25% of the materials.').crafting.failReturnPct).toBe(25)
    expect(one('On a natural 1, a check of DC 14 or lower may be re-rolled once for 30 more minutes of work.').crafting.crits.reroll).toEqual({ maxDc: 14, minutes: 30 })
    expect(one('A natural 1 on a crafting check ruins the materials.').crafting.crits).toMatchObject({ nat1Fails: true, nat1Ruins: true })
    expect(one('A natural 20 halves the time the project takes.').crafting.crits.nat20Halves).toBe(true)
    expect(one('A natural 20 on a crafting check always succeeds.').crafting.crits.nat20Succeeds).toBe(true)
    expect(one('Crafters earn 2 XP per block of work and 15 XP for a finished item.').crafting).toMatchObject({ xpPerBlock: 2, successXp: 15 })
    expect(one('Complexity: Plain +0, Fiddly +3, Masterpiece +7.').crafting.complexity.map((c) => [c.name, c.dc])).toEqual([
      ['Plain', 0],
      ['Fiddly', 3],
      ['Masterpiece', 7]
    ])
    expect(one('Salvaging an item takes 2 work blocks and keeps 30-50% of its materials (10% for magic items).').crafting.salvage).toEqual({ mundane: [30, 50], magic: [10, 10], blocks: 2 })
    expect(one('25-50% for mundane items and 10-25% for magical items is kept when salvaging.').crafting.salvage).toMatchObject({ mundane: [25, 50], magic: [10, 25] })
  })

  it('reads searching, respawns, finds and mentors, and study sessions', () => {
    expect(one('A search takes 20 minutes.', 'Gathering').gathering.searchMinutes).toBe(20)
    expect(one('Resources respawn after 5 days.', 'Gathering').gathering.respawnDays).toBe(5)
    expect(one('The DC rises by 3 for each earlier find in the same place.', 'Gathering').gathering.escalation).toBe(3)
    expect(one('Each find in the same hex raises the DC by 2.', 'Gathering').gathering.escalation).toBe(2)
    expect(one('Gatherers earn 4 XP per successful search.', 'Gathering').gathering.findXp).toBe(4)
    const mentor = professionTextPatches('A partner working with a higher-ranked gatherer earns 6 XP per find.', 'Gathering')
    expect(kinds(mentor)).toEqual(['professions'])
    expect(applied(mentor).professions.mentorXp).toBe(6)
    expect(one('Up to three characters can gather at once.', 'Gathering').gathering.maxGatherers).toBe(3)
    expect(one('A study session lasts 2 hours.', 'Professions').professions.studyHours).toBe(2)
  })

  it('reads nothing from sentences about other things', () => {
    expect(professionTextPatches('Short rests take 1 hour.', 'Resting')).toEqual([])
    expect(professionTextPatches('A natural 20 on an attack always hits.', 'Combat')).toEqual([])
    expect(professionTextPatches('Blocks of stone lie everywhere.', 'Crafting')).toEqual([])
  })
})

/** A made-up workshop rules document: rules, tables and recipes together. */
const WORKSHOP: DocBlock[] = [
  H('Brindle Workshop Rules'),
  P('How making things works at our table.'),
  H('Mastery'),
  P('Rank | Title | XP | Bonus'),
  P('0 | Prentice | 0 | +1'),
  P('1 | Hand | 120 | +2'),
  P('Tools for the work:'),
  P('Tools | Bonus | Minimum rank'),
  P('Bent tongs | +1 | Prentice'),
  P('Good tongs | +3 | Hand'),
  H('Working'),
  P('- Blocks: A work block is 20 minutes.'),
  P('- Fumbles: On a natural 1, a check of DC 15 or lower may be re-rolled once for 20 more minutes.'),
  P('- Inspiration: A natural 20 halves the work.'),
  P('Complexity | DC Modifier'),
  P('Plain | +0'),
  P('Fiddly | +4'),
  H('Tinkering Recipes'),
  P('Item | Materials | Blocks | Complexity'),
  P('Copper Kettle | 2 copper ingot, 1 rivet | 3 | Plain'),
  P('Music Box | 1 brass ingot, 1 tin ingot | 6 | Fiddly'),
  H('Brass Lantern', 2),
  P('Profession: Tinkering'),
  P('Materials: 2 brass ingot, 1 glass pane'),
  P('Blocks: 4'),
  P('A lantern with a shutter.')
]

describe('crafting documents', () => {
  it('a crafting rules document gives the rules and its recipes, naming the recipe professions', () => {
    const read = houseRulesFromBlocks(WORKSHOP)
    expect(read.isRulesDocument).toBe(true)
    expect(read.rules.map((r) => [r.kind, r.title])).toEqual([
      ['professions', 'Mastery'],
      ['crafting', 'Working']
    ])
    const prof = byKind(read.rules, 'professions').params
    expect(prof.ranks.map((r) => r.title)).toEqual(['Prentice', 'Hand'])
    expect(prof.gear.map((g) => [g.name, g.minRank])).toEqual([
      ['Bent tongs', 0],
      ['Good tongs', 1]
    ])
    expect(prof.professions.map((p) => p.name)).toContain('Tinkering')
    expect(byKind(read.rules, 'crafting').params).toMatchObject({ blockMinutes: 20, crits: { reroll: { maxDc: 15, minutes: 20 }, nat20Halves: true }, complexity: [{ name: 'Plain' }, { name: 'Fiddly', dc: 4 }] })
    expect(read.recipes.map((r) => [r.title, r.fields.profession ?? ''])).toEqual([
      ['Copper Kettle', 'Tinkering'],
      ['Music Box', 'Tinkering'],
      ['Brass Lantern', 'Tinkering']
    ])

    const { bundle, notes } = analyzeDocument(WORKSHOP, 'Brindle Workshop')
    expect(bundle.houseRules.map((r) => r.kind)).toEqual(['professions', 'crafting'])
    expect(bundle.wiki.map((w) => [w.title, w.type])).toEqual([
      ['Copper Kettle', 'recipe'],
      ['Music Box', 'recipe'],
      ['Brass Lantern', 'recipe']
    ])
    expect(notes.filter((n) => n.kind === 'recipe').map((n) => n.reason)).toEqual(['A row of a recipe table (materials, work, profession)', 'A row of a recipe table (materials, work, profession)', 'Labelled recipe lines (materials, work, profession)'])
  })

  it('reads a markdown rules file: a # title, ## sections, sentences in a paragraph and a lead-in before a recipe table', () => {
    const blocks = markdownToDocBlocks(
      [
        '# Tinker Rules',
        '',
        '## Crafting',
        '',
        'A work block is 30 minutes. A work day is 6 hours.',
        'Salvage returns 40–60% of the materials (20% for magic items).',
        'A natural 20 halves the crafting time.',
        '',
        'Tinkering recipes:',
        '',
        '| Item | Materials | Work | DC |',
        '| --- | --- | --- | --- |',
        '| Brass Hinge | 1 brass sheet, 2 rivet | 2 | 11 |',
        '| Clockwork Mouse | 3 brass sheet, 1 copper gear | 5 | 15 |'
      ].join('\n')
    )
    const read = houseRulesFromBlocks(blocks)
    expect(read.isRulesDocument).toBe(true)
    expect(read.rules.map((r) => [r.kind, r.title])).toEqual([['crafting', 'Crafting']])
    expect(byKind(read.rules, 'crafting').params).toMatchObject({ blockMinutes: 30, workDayHours: 6, salvage: { mundane: [40, 60], magic: [20, 20] }, crits: { nat20Halves: true } })
    expect(read.recipes.map((r) => [r.title, r.fields.profession, r.fields.dc])).toEqual([
      ['Brass Hinge', 'Tinkering', '11'],
      ['Clockwork Mouse', 'Tinkering', '15']
    ])
    const { bundle } = analyzeDocument(blocks, 'tinker-rules.md')
    expect(bundle.houseRules.map((r) => r.kind)).toEqual(['crafting'])
    expect(bundle.wiki.map((w) => w.type)).toEqual(['recipe', 'recipe'])
  })

  it('an adventure keeps its pages; its recipe tables and recipe sections become recipes', () => {
    const doc: DocBlock[] = [
      H('The Tinker of Brindle'),
      P('An adventure for three characters of 2nd level.'),
      H('Brindle Market', 2),
      P('A covered market on the river. The stalls are watched by the reeve.'),
      H('What the Tinker Teaches', 2),
      P('Item | Profession | Materials | DC'),
      P('Tin Whistle | Tinkering | 1 tin ingot | 10'),
      H('Brass Lantern', 2),
      P('Materials: 2 brass ingot, 1 glass pane'),
      P('Crafting DC: 13'),
      P('A lantern with a shutter, as the tinker makes them.')
    ]
    const { bundle } = analyzeDocument(doc, 'Tinker')
    const recipes = bundle.wiki.filter((w) => w.type === 'recipe')
    expect(recipes.map((r) => [r.title, r.fields])).toEqual([
      ['Brass Lantern', { materials: '2 brass ingot, 1 glass pane', dc: '13' }],
      ['Tin Whistle', { profession: 'Tinkering', materials: '1 tin ingot', dc: '10' }]
    ])
    expect(recipes.find((r) => r.title === 'Brass Lantern')!.content).toContain('as the tinker makes them')
    expect(bundle.wiki.map((w) => w.title)).toContain('Brindle Market')
    expect(bundle.wiki.some((w) => /Tin Whistle \|/.test(w.content))).toBe(false)
  })

  it('reads recipe notes: front matter, a recipe table, and a workshop rules note', () => {
    const { bundle } = notesToBundle(
      [
        { path: 'Recipes/Copper Kettle.md', text: '---\nprofession: Tinkering\nmaterials: 2 copper ingot\nblocks: 3\n---\nA dented but faithful kettle.' },
        { path: 'Recipes/Brewing.md', text: '| Item | Ingredients | Time |\n| --- | --- | --- |\n| Honey Tonic | 1 honey, 1 sage | 30 minutes |\n| Bitter Tea | 2 bark | 1 hour |' },
        { path: 'Rules/Workshop.md', text: '- **Blocks:** A work block is 20 minutes.\n\n| Item | Materials | Blocks |\n| --- | --- | --- |\n| Tin Whistle | 1 tin ingot | 1 |' }
      ],
      'Vault'
    )
    expect(bundle.wiki.map((w) => [w.title, w.type, w.fields])).toEqual([
      ['Copper Kettle', 'recipe', { profession: 'Tinkering', materials: '2 copper ingot', blocks: '3' }],
      ['Honey Tonic', 'recipe', { materials: '1 honey, 1 sage', blocks: '30 minutes' }],
      ['Bitter Tea', 'recipe', { materials: '2 bark', blocks: '1 hour' }],
      ['Tin Whistle', 'recipe', { materials: '1 tin ingot', blocks: '1' }]
    ])
    expect(bundle.houseRules.map((r) => [r.kind, (r.params as { blockMinutes?: number }).blockMinutes])).toEqual([['crafting', 20]])
  })
})

describe('recipes in bundles', () => {
  const raw = {
    format: 'realmforge',
    version: 1,
    name: 'Brindle crafts',
    recipes: [
      { title: 'Copper Kettle', profession: 'Tinkering', materials: [{ name: 'copper ingot', qty: 2 }, 'rivet'], workBlocks: 3, difficulty: 'Plain', output: '1 copper kettle' },
      { name: 'Music Box', ingredients: '1 brass ingot, 1 tin ingot', blocks: '6', dc: '+2', examples: 'Music box, Wind-up bird' }
    ],
    wiki: [{ title: 'Tin Whistle', type: 'schematic', materials: '1 tin ingot', blocks: 1 }],
    houseRules: [{ kind: 'crafting', title: 'Workshop', params: { blockMinutes: 20, complexity: [{ name: 'Plain', dc: 0 }, { name: 'Fiddly', dc: 4 }] } }]
  }

  it('reads recipes and their field aliases, and keeps them through the review', () => {
    const { bundle, warnings } = normalizeBundle(raw)
    expect(warnings).toEqual([])
    expect(bundle.wiki.map((w) => [w.title, w.type, w.fields])).toEqual([
      ['Tin Whistle', 'recipe', { materials: '1 tin ingot', blocks: '1' }],
      ['Copper Kettle', 'recipe', { profession: 'Tinkering', materials: '2 copper ingot, rivet', blocks: '3', complexity: 'Plain', result: '1 copper kettle' }],
      ['Music Box', 'recipe', { materials: '1 brass ingot, 1 tin ingot', blocks: '6', dc: '+2', makes: 'Music box, Wind-up bird' }]
    ])
    const rows = toReview(bundle, [], existing)
    const kettle = rows.find((r) => r.name === 'Copper Kettle')!
    expect(kettle.kind).toBe('recipe')
    expect(reviewSummary(kettle)).toBe('Tinkering · needs 2 copper ingot, rivet · 3 blocks')
    expect(fromReview(rows, 'x').wiki.filter((w) => w.type === 'recipe')).toEqual(bundle.wiki)
  })

  it('writes recipe pages the Crafting page can use', () => {
    const { db, dir } = makeWorld()
    const res = applyBundle(db, dir, null, normalizeBundle(raw).bundle)
    expect(res.counts).toMatchObject({ houseRules: 1 })
    const rules = activeRules(repo.listHouseRules(db), '5.5e').crafting!
    const kettle = repo.listWikiPages(db).find((p) => p.title === 'Copper Kettle')!
    expect(kettle.type).toBe('recipe')
    const recipe = recipeFromPage(kettle, rules)
    expect(recipe).toMatchObject({ profession: 'Tinkering', complexity: 'Plain', blocks: { min: 3, max: 3 }, result: { qty: 1, name: 'copper kettle' } })
    expect(recipe.materials.map((m) => [m.qty, m.names[0]])).toEqual([
      [2, 'copper ingot'],
      [1, 'rivet']
    ])
    const box = recipeFromPage(repo.listWikiPages(db).find((p) => p.title === 'Music Box')!, rules)
    expect(box.makes).toEqual(['Music box', 'Wind-up bird'])
    expect(box.dc.mod).toBe(2)
  })
})
