import Database from 'better-sqlite3'
import { drizzle } from 'drizzle-orm/better-sqlite3'
import { afterEach, describe, expect, it } from 'vitest'
import type { WorldDb } from '../src/main/db/client'
import { bundledMigrations, runMigrations } from '../src/main/db/migrate'
import * as repo from '../src/main/db/repo'
import * as schema from '../src/main/db/schema'
import * as timeline from '../src/main/db/timeline'
import { buildCampaignPackage, importCampaignPackage } from '../src/main/services/campaignPackage'
import {
  blocksAfterCheck,
  craftBlocks,
  craftCheck,
  craftDc,
  craftXp,
  durationText,
  failureReturns,
  findTier,
  matchMaterials,
  materialScore,
  materialShortfalls,
  parseBlocks,
  parseDc,
  parseMaterials,
  parseQtyName,
  recipeFromPage,
  rerollBlocks,
  rollSalvagePct,
  salvageReturn,
  timeBlocksLeft
} from '../src/renderer/lib/crafting'
import { typedD20 } from '../src/renderer/lib/gathering'
import type { LootItemRecord } from '../src/shared/domain'
import { activeRules, defaultParams, describeParams, HOUSE_RULE_KINDS, HOUSE_RULE_META, noRules, normalizeParams, type HouseRuleRecord } from '../src/shared/houseRules'
import { defaultCrafting, defaultGathering, normalizeCrafting, type CraftingParams } from '../src/shared/professions'

const crafting = (patch: Partial<CraftingParams> = {}): CraftingParams => ({ ...defaultCrafting(), ...patch })
const gathering = defaultGathering()

const loot = (id: string, name: string, qty: number, ownerId: string | null = null): LootItemRecord => ({
  id,
  campaignId: 'c1',
  name,
  qty,
  valueGp: 0,
  weightLb: 0,
  ownerId,
  requiresAttunement: false,
  attuned: false,
  wikiId: null,
  notes: '',
  sortOrder: 0,
  createdAt: 0,
  updatedAt: 0
})

const page = (fields: Record<string, string>, title = 'Plain dagger') => ({ id: 'p1', title, data: { fields } })

describe('crafting rule', () => {
  it('is a single-valued house rule kind with neutral defaults', () => {
    expect(HOUSE_RULE_KINDS).toContain('crafting')
    expect(HOUSE_RULE_META.crafting.area).toBe('Professions')
    expect(noRules().crafting).toBeNull()
    const d = defaultParams('crafting')
    expect(d.blockMinutes).toBe(60)
    expect(d.complexity.map((c) => c.name)).toEqual(['Simple', 'Standard', 'Complex'])
    expect(describeParams('crafting', d)).toContain('60-minute blocks')
  })

  it('normalizes params and keeps the settings a DM gives', () => {
    const p = normalizeCrafting({
      blockMinutes: 20,
      workDayHours: 6,
      dcFrom: 'fixed',
      baseDc: 12,
      complexity: [{ name: 'Easy', dc: 0 }, { name: 'Hard', dc: 4 }, { name: '' }],
      tierBlocks: [{ tier: 'Fine', multiplier: 1.5 }, { tier: 'fine', multiplier: 9 }],
      crits: { reroll: { maxDc: 14, minutes: 30 }, nat1Ruins: true, nat20Halves: true },
      salvage: { mundane: [60, 40], magic: 25, blocks: 2 },
      failReturnPct: 150
    })
    expect(p.blockMinutes).toBe(20)
    expect(p.workDayHours).toBe(6)
    expect(p.dcFrom).toBe('fixed')
    expect(p.complexity).toEqual([
      { id: 'easy', name: 'Easy', dc: 0 },
      { id: 'hard', name: 'Hard', dc: 4 }
    ])
    expect(p.tierBlocks).toEqual([{ tier: 'fine', multiplier: 1.5 }])
    expect(p.crits.reroll).toEqual({ maxDc: 14, minutes: 30 })
    expect(p.crits.nat1Ruins).toBe(true)
    expect(p.salvage).toEqual({ mundane: [40, 60], magic: [25, 25], blocks: 2 })
    expect(p.failReturnPct).toBe(100)
    expect(normalizeCrafting({ crits: { reroll: null } }).crits.reroll).toBeNull()
    expect(normalizeParams('crafting', 'nonsense')).toEqual(defaultCrafting())
  })

  it('is active through activeRules like the other single-valued kinds', () => {
    const rule: HouseRuleRecord = {
      id: 'r1',
      worldId: 'w',
      kind: 'crafting',
      title: 'Crafting',
      text: '',
      params: normalizeParams('crafting', { blockMinutes: 30 }),
      editions: [],
      enabled: true,
      sortOrder: 0,
      createdAt: 0,
      updatedAt: 0
    }
    expect(activeRules([rule], '5.5e', []).crafting?.blockMinutes).toBe(30)
    expect(activeRules([rule], '5.5e', ['r1']).crafting).toBeNull()
  })
})

describe('recipe text', () => {
  it('reads materials with counts, ranges, alternatives and notes', () => {
    expect(parseMaterials('2 Iron ingot + 1 Leather strip')).toEqual([
      { text: '2 Iron ingot', qty: 2, qtyMax: 2, names: ['Iron ingot'], note: '' },
      { text: '1 Leather strip', qty: 1, qtyMax: 1, names: ['Leather strip'], note: '' }
    ])
    const m = parseMaterials('4–6 Planks, 1 Ingot (for the heads); Feathers and 2 units of Resin / Pitch')
    expect(m.map((x) => [x.qty, x.qtyMax, x.names, x.note])).toEqual([
      [4, 6, ['Planks'], ''],
      [1, 1, ['Ingot'], 'for the heads'],
      [1, 1, ['Feathers'], ''],
      [2, 2, ['Resin', 'Pitch'], '']
    ])
    expect(parseMaterials('Cloth x3\n- 2 Thread')).toMatchObject([{ qty: 3, names: ['Cloth'] }, { qty: 2, names: ['Thread'] }])
    expect(parseMaterials('1 Hide or Fur')[0]!.names).toEqual(['Hide', 'Fur'])
    expect(parseMaterials('')).toEqual([])
  })

  it('reads results, DCs and work blocks', () => {
    expect(parseQtyName('10 Arrows')).toEqual({ qty: 10, name: 'Arrows' })
    expect(parseQtyName('Arrows (x10)')).toEqual({ qty: 10, name: 'Arrows' })
    expect(parseQtyName('Healing salve')).toEqual({ qty: 1, name: 'Healing salve' })

    expect(parseDc('15')).toEqual({ base: 15, mod: 0, byTier: [] })
    expect(parseDc('DC 12')).toEqual({ base: 12, mod: 0, byTier: [] })
    expect(parseDc('+2')).toEqual({ base: null, mod: 2, byTier: [] })
    expect(parseDc('Fine +2, Masterwork 18')).toEqual({
      base: null,
      mod: 0,
      byTier: [
        { tier: 'Fine', value: 2, mod: true },
        { tier: 'Masterwork', value: 18, mod: false }
      ]
    })

    const r = crafting({ blockMinutes: 30, workDayHours: 8 })
    expect(parseBlocks('6', r)).toEqual({ min: 6, max: 6, byTier: [] })
    expect(parseBlocks('12–18', r)).toEqual({ min: 12, max: 18, byTier: [] })
    expect(parseBlocks('3 hours', r)).toEqual({ min: 6, max: 6, byTier: [] })
    expect(parseBlocks('45 minutes', r)).toEqual({ min: 2, max: 2, byTier: [] })
    expect(parseBlocks('2-3 work days', r)).toEqual({ min: 32, max: 48, byTier: [] })
    expect(parseBlocks('Common 1, Rare 2 blocks', r).byTier).toEqual([
      { tier: 'common', value: 1, mod: false },
      { tier: 'rare', value: 2, mod: false }
    ])
  })

  it('builds a recipe from its page', () => {
    const r = recipeFromPage(
      page({ profession: 'Smithing', complexity: 'Standard', dc: '+1', blocks: '4', materials: '2 Iron ingot + 1 Leather strip', result: '', makes: 'Dagger, Sickle', rank: 'Rank 2' }),
      crafting()
    )
    expect(r).toMatchObject({ pageId: 'p1', name: 'Plain dagger', profession: 'Smithing', complexity: 'Standard', rank: 2, makes: ['Dagger', 'Sickle'] })
    expect(r.blocks).toEqual({ min: 4, max: 4, byTier: [] })
    expect(r.materials).toHaveLength(2)
    expect(r.result).toEqual({ qty: 1, name: '' })
    expect(recipeFromPage(page({}), crafting()).rank).toBeNull()
  })
})

describe('DC and work blocks', () => {
  const rec = (fields: Record<string, string>) => recipeFromPage(page(fields), crafting())

  it('takes the material tier’s DC, adds complexity and modifiers', () => {
    const r = rec({ complexity: 'Standard', dc: '+1' })
    const tier = gathering.tiers[1]!
    const { dc, parts } = craftDc(r, crafting(), gathering, { tier: tier.id, extraDc: 3 })
    expect(parts).toEqual([
      { label: tier.name, value: tier.dc },
      { label: 'Standard', value: 2 },
      { label: 'Recipe', value: 1 },
      { label: 'This project', value: 3 }
    ])
    expect(dc).toBe(tier.dc + 6)
    // No tier picked, or a fixed base DC: the rule's base DC.
    expect(craftDc(r, crafting(), gathering, { tier: null }).parts[0]).toEqual({ label: 'Base DC', value: 10 })
    expect(craftDc(r, crafting({ dcFrom: 'fixed', baseDc: 13 }), gathering, { tier: tier.id }).dc).toBe(16)
    // The complexity picked for the project wins over the recipe's.
    expect(craftDc(r, crafting(), gathering, { tier: null, complexity: 'complex' }).dc).toBe(16)
  })

  it('uses a recipe’s fixed DC as the whole DC, also per tier', () => {
    expect(craftDc(rec({ dc: '17', complexity: 'Complex' }), crafting(), gathering, { tier: null }).dc).toBe(17)
    const t0 = gathering.tiers[0]!
    const t1 = gathering.tiers[1]!
    const perTier = rec({ dc: `${t0.name} 11, ${t1.name} +4` })
    expect(craftDc(perTier, crafting(), gathering, { tier: t0.id }).dc).toBe(11)
    expect(craftDc(perTier, crafting(), gathering, { tier: t1.id }).dc).toBe(t1.dc + 4)
    expect(findTier(gathering, t1.name.toUpperCase())?.id).toBe(t1.id)
  })

  it('multiplies blocks by the tier, rounds, and takes per-tier blocks as written', () => {
    const t = gathering.tiers[2]!
    const rules = crafting({ tierBlocks: [{ tier: t.id, multiplier: 1.5 }] })
    const r = rec({ blocks: '3' })
    expect(craftBlocks(r, rules, gathering, { tier: t.id })).toEqual({ blocks: 5, base: 3, multiplier: 1.5, minutes: 300 })
    expect(craftBlocks(r, { ...rules, roundUp: false }, gathering, { tier: t.id }).blocks).toBe(5)
    expect(craftBlocks(rec({ blocks: '5' }), { ...rules, roundUp: false }, gathering, { tier: t.id }).blocks).toBe(8)
    expect(craftBlocks(r, rules, gathering, { tier: null, extraBlocks: -9 }).blocks).toBe(1)
    // A range: the pick, kept inside it.
    expect(craftBlocks(rec({ blocks: '10-20' }), rules, gathering, { tier: null, blocks: 99 }).blocks).toBe(20)
    // Per tier: no multiplier.
    const perTier = rec({ blocks: `${t.name} 4` })
    expect(craftBlocks(perTier, rules, gathering, { tier: t.id })).toMatchObject({ blocks: 4, multiplier: 1 })
  })
})

describe('materials from loot', () => {
  it('scores names: same, ends with, contains', () => {
    expect(materialScore('Iron ingots', 'iron ingot')).toBe(3)
    expect(materialScore('Ingot', 'Iron ingot')).toBe(2)
    expect(materialScore('Iron', 'Iron ingot bundle')).toBe(1)
    expect(materialScore('Planks', 'Iron ingot')).toBe(0)
    expect(materialScore('Berries', 'berry')).toBe(3)
  })

  it('picks the best fitting row, the crafter’s own first, never one row twice', () => {
    const rows = [loot('a', 'Iron ingot', 1), loot('b', 'Iron ingot', 5, 'pc1'), loot('c', 'Ingot', 3), loot('d', 'Leather strip', 0)]
    const needs = parseMaterials('2 Iron ingot + 2 Ingot + 1 Leather strip')
    const m = matchMaterials(needs, rows, 'pc1')
    expect(m.map((x) => x.lootId)).toEqual(['b', 'c', null])
    expect(m[0]!.candidates.map((c) => c.id)).toEqual(['b', 'a', 'c'])
    expect(materialShortfalls(m, rows)).toEqual(['1 Leather strip (not in loot)'])
    expect(materialShortfalls([{ ...m[0]!, qty: 9 }], rows)).toEqual(['Iron ingot: 5 of 9'])
    // Two lines from one row count together.
    expect(materialShortfalls([{ ...m[1]!, qty: 2 }, { ...m[1]!, qty: 2 }], rows)).toEqual(['Ingot: 3 of 4'])
  })
})

describe('the check', () => {
  it('succeeds and fails by the total, with natural 1s and 20s', () => {
    const r = crafting()
    expect(craftCheck(r, { d20: typedD20(12), bonus: 3, dc: 15 })).toMatchObject({ total: 15, success: true, nat1: false })
    expect(craftCheck(r, { d20: typedD20(11), bonus: 3, dc: 15 }).success).toBe(false)
    expect(craftCheck(r, { d20: typedD20(20), bonus: 0, dc: 25 }).success).toBe(true)
    expect(craftCheck(r, { d20: typedD20(1), bonus: 30, dc: 10 }).success).toBe(false)
    expect(craftCheck({ ...r, crits: { ...r.crits, nat1Fails: false } }, { d20: typedD20(1), bonus: 30, dc: 10 }).success).toBe(true)
    expect(craftCheck({ ...r, crits: { ...r.crits, nat20Succeeds: false } }, { d20: typedD20(20), bonus: 0, dc: 25 }).success).toBe(false)
  })

  it('halves the work on a 20, ruins or allows one re-roll on a 1', () => {
    const r = crafting({ blockMinutes: 20, crits: { nat1Fails: true, nat1Ruins: true, reroll: { maxDc: 15, minutes: 30 }, nat20Succeeds: true, nat20Halves: true } })
    const twenty = craftCheck(r, { d20: typedD20(20), bonus: 0, dc: 12 })
    expect(twenty.halved).toBe(true)
    expect(blocksAfterCheck(7, twenty)).toBe(4)
    expect(blocksAfterCheck(7, null)).toBe(7)
    const one = craftCheck(r, { d20: typedD20(1), bonus: 5, dc: 15 })
    expect(one).toMatchObject({ success: false, ruined: true, canReroll: true })
    expect(craftCheck(r, { d20: typedD20(1), bonus: 5, dc: 16 }).canReroll).toBe(false)
    expect(craftCheck(r, { d20: typedD20(1), bonus: 5, dc: 15, rerolled: true }).canReroll).toBe(false)
    expect(rerollBlocks(r)).toBe(2)
    expect(rerollBlocks(crafting())).toBe(0)
  })

  it('gives XP per block and on success, and returns a share of the materials on a failure', () => {
    const r = crafting({ xpPerBlock: 2, successXp: 15, failReturnPct: 50 })
    expect(craftXp(r, 6, true)).toBe(27)
    expect(craftXp(r, 6, false)).toBe(12)
    expect(failureReturns(r, [{ qty: 3 }, { qty: 1 }, { qty: 4 }], false)).toEqual([1, 0, 2])
    expect(failureReturns(r, [{ qty: 3 }], true)).toEqual([0])
  })
})

describe('salvage and crews', () => {
  it('rolls a share in the range and gives back that much of each material', () => {
    expect(rollSalvagePct([40, 60], () => 0)).toBe(40)
    expect(rollSalvagePct([40, 60], () => 0.9999)).toBe(60)
    expect(rollSalvagePct([50, 50], () => 0.5)).toBe(50)
    expect(salvageReturn(parseMaterials('4 Iron ingot + 1 Leather strip'), 50)).toEqual([{ name: 'Iron ingot', qty: 2 }])
    expect(salvageReturn(parseMaterials('3 Plank'), 50, 2)).toEqual([{ name: 'Plank', qty: 3 }])
  })

  it('works out the time left for a crew', () => {
    expect(durationText(140)).toBe('2 h 20 min')
    expect(durationText(0)).toBe('0 min')
    expect(durationText(1440 * 3 + 120)).toBe('3 days 2 h')
    expect(timeBlocksLeft(10, 3, 1)).toBe(7)
    expect(timeBlocksLeft(10, 3, 3)).toBe(3)
    expect(timeBlocksLeft(10, 12, 2)).toBe(0)
  })
})

/* ------------------------------ in the database ----------------------------- */

// Synthetic setting only (the Brindle workshop, bramblewood, copper ingots).

const opened: Database.Database[] = []
afterEach(() => {
  for (const d of opened.splice(0)) d.close()
})

function world(): WorldDb {
  const sqlite = new Database(':memory:')
  sqlite.pragma('foreign_keys = ON')
  runMigrations(sqlite)
  opened.push(sqlite)
  const db = drizzle(sqlite, { schema })
  repo.ensureWorldRow(db, 'Brindle')
  return db
}

function setup(params: Partial<CraftingParams> = { xpPerBlock: 2, successXp: 10, failReturnPct: 50 }) {
  const db = world()
  const campaign = repo.createCampaign(db, { name: 'Brindle Workshop' })
  repo.createHouseRule(db, { kind: 'crafting', params: normalizeParams('crafting', { ...defaultCrafting(), ...params }) })
  const recipe = repo.createWikiPage(db, { type: 'recipe', title: 'Copper bracer', data: { fields: { profession: 'Smithing', materials: '2 Copper ingot + 1 Leather strip', blocks: '3' } } })
  const ada = repo.createCharacter(db, campaign.id, { name: 'Ada' })
  const ingots = repo.createLootItem(db, campaign.id, { name: 'Copper ingot', qty: 5, ownerId: ada.id, valueGp: 2 })
  const strip = repo.createLootItem(db, campaign.id, { name: 'Leather strip', qty: 1 })
  return { db, campaign, recipe, ada, ingots, strip }
}

const startInput = (s: ReturnType<typeof setup>, over: Partial<Parameters<typeof repo.startCraft>[2]> = {}) => ({
  recipeId: s.recipe.id,
  name: 'Copper bracer',
  profession: 'Smithing',
  characterId: s.ada.id,
  tier: '',
  complexity: '',
  dc: 12,
  blocks: 3,
  crew: 1,
  materials: [
    { name: 'Copper ingot', lootId: s.ingots.id, qty: 2 },
    { name: 'Leather strip', lootId: s.strip.id, qty: 1 },
    { name: 'Rivets', lootId: null, qty: 4 }
  ],
  resultName: '',
  resultQty: 1,
  carry: true,
  check: craftCheck(defaultCrafting(), { d20: typedD20(14), bonus: 2, dc: 12 }),
  note: '',
  ...over
})

describe('crafting projects in the database', () => {
  it('starts a project: materials out of loot (a used-up row goes), the check kept, at the clock', () => {
    const s = setup()
    const start = repo.getCampaign(s.db, s.campaign.id)!
    const res = repo.startCraft(s.db, s.campaign.id, startInput(s))
    const p = res.projects[0]!
    expect(p).toMatchObject({ kind: 'craft', status: 'active', blocksTotal: 3, blocksDone: 0, resultName: 'Copper bracer', characterId: s.ada.id, recipeId: s.recipe.id })
    expect(p.check).toMatchObject({ kept: 14, total: 16, success: true })
    expect(p.startedAt).toBe(start.gameTime ?? p.startedAt)
    expect(p.materials.map((m) => [m.name, m.lootId, m.qty])).toEqual([
      ['Copper ingot', s.ingots.id, 2],
      ['Leather strip', s.strip.id, 1],
      ['Rivets', null, 4]
    ])
    expect(res.loot.upserted).toEqual([expect.objectContaining({ id: s.ingots.id, qty: 3 })])
    expect(res.loot.removed).toEqual([s.strip.id])
    expect(repo.listCraftingProjects(s.db, s.campaign.id)).toHaveLength(1)
    // Short materials are refused before anything changes.
    expect(() => repo.startCraft(s.db, s.campaign.id, startInput(s, { materials: [{ name: 'Copper ingot', lootId: s.ingots.id, qty: 9 }] }))).toThrow(/Not enough Copper ingot: 3 of 9/)
    expect(() => repo.startCraft(s.db, s.campaign.id, startInput(s, { materials: [{ name: 'x', lootId: s.strip.id, qty: 1 }] }))).toThrow(/no longer in the loot/)
    expect(repo.getLootItem(s.db, s.ingots.id)!.qty).toBe(3)
    expect(() => repo.startCraft(s.db, s.campaign.id, startInput(s, { name: ' ' }))).toThrow(/Name the project/)
  })

  it('works in blocks times the crew and ends a successful project: result into loot, XP on the sheet; undo takes all of it back', () => {
    const s = setup()
    const p = repo.startCraft(s.db, s.campaign.id, startInput(s)).projects[0]!
    const w1 = repo.workCraft(s.db, s.campaign.id, [{ id: p.id, blocks: 1 }])
    expect(w1.projects[0]).toMatchObject({ blocksDone: 1, status: 'active' })
    repo.updateCraft(s.db, s.campaign.id, p.id, { crew: 2, note: 'Two at the forge' })
    const done = repo.workCraft(s.db, s.campaign.id, [{ id: p.id, blocks: 5 }])
    const fin = done.projects[0]!
    expect(fin).toMatchObject({ status: 'success', blocksDone: 3, note: 'Two at the forge' })
    expect(fin.finishedAt).not.toBeNull()
    expect(fin.outputs).toEqual([{ lootId: expect.any(String), name: 'Copper bracer', qty: 1 }])
    expect(done.loot.upserted).toEqual([expect.objectContaining({ name: 'Copper bracer', qty: 1, ownerId: s.ada.id, notes: 'Crafted' })])
    // 3 blocks × 2 XP + 10 for the success; the profession is added to the sheet.
    expect(repo.getCharacter(s.db, s.ada.id)!.sheet.professions).toEqual([expect.objectContaining({ name: 'Smithing', xp: 16 })])
    expect(fin.gains).toEqual([{ characterId: s.ada.id, profession: 'Smithing', xp: 16, fieldMinutes: 0 }])
    // Finished projects are not worked again.
    expect(repo.workCraft(s.db, s.campaign.id, [{ id: p.id, blocks: 1 }]).projects).toEqual([])

    const undo = repo.undoCraft(s.db, s.campaign.id, p.id)
    expect(undo.removed).toEqual([p.id])
    expect(repo.listLootItems(s.db, s.campaign.id).map((l) => [l.name, l.qty, l.ownerId]).sort()).toEqual([
      ['Copper ingot', 5, s.ada.id],
      ['Leather strip', 1, null]
    ])
    // The used-up row comes back as it was (value, holder).
    expect(repo.getCharacter(s.db, s.ada.id)!.sheet.professions[0]!.xp).toBe(0)
    expect(repo.listCraftingProjects(s.db, s.campaign.id)).toEqual([])
    expect(() => repo.undoCraft(s.db, s.campaign.id, p.id)).toThrow(/already gone/)
  })

  it('fails by the check: part of the materials back, ruined on a natural 1; finish now picks an outcome', () => {
    const s = setup()
    const fail = repo.startCraft(s.db, s.campaign.id, startInput(s, { check: craftCheck(defaultCrafting(), { d20: typedD20(5), bonus: 2, dc: 12 }) })).projects[0]!
    const res = repo.workCraft(s.db, s.campaign.id, [{ id: fail.id, blocks: 3 }])
    const ended = res.projects[0]!
    expect(ended.status).toBe('failure')
    // 50 % of 2 ingots back; half of 1 strip rounds down to nothing; materials from outside loot don't come back.
    expect(ended.outputs).toEqual([{ lootId: s.ingots.id, name: 'Copper ingot', qty: 1 }])
    expect(repo.getLootItem(s.db, s.ingots.id)!.qty).toBe(4)
    expect(ended.gains[0]!.xp).toBe(6)
    // Undo: the 1 back comes out again, then all the materials go back.
    repo.undoCraft(s.db, s.campaign.id, fail.id)
    expect(repo.getLootItem(s.db, s.ingots.id)!.qty).toBe(5)
    expect(repo.listLootItems(s.db, s.campaign.id).find((l) => l.name === 'Leather strip')!.qty).toBe(1)

    const ruinRules = { ...defaultCrafting(), crits: { ...defaultCrafting().crits, nat1Ruins: true } }
    const s2 = setup({ crits: ruinRules.crits })
    const ruined = repo.startCraft(s2.db, s2.campaign.id, startInput(s2, { check: craftCheck(ruinRules, { d20: typedD20(1), bonus: 9, dc: 5 }) })).projects[0]!
    expect(ruined.check?.ruined).toBe(true)
    expect(repo.finishCraft(s2.db, s2.campaign.id, ruined.id, null).projects[0]).toMatchObject({ status: 'failure', outputs: [] })
    expect(() => repo.finishCraft(s2.db, s2.campaign.id, ruined.id, null)).toThrow(/already finished/)

    // No check: finish now with the DM's outcome.
    const free = repo.startCraft(s2.db, s2.campaign.id, startInput(s2, { recipeId: null, check: null, materials: [], resultName: 'Brass key', resultQty: 2, carry: false })).projects[0]!
    const made = repo.finishCraft(s2.db, s2.campaign.id, free.id, true)
    expect(made.loot.upserted).toEqual([expect.objectContaining({ name: 'Brass key', qty: 2, ownerId: null })])
  })

  it('cancels an active project with everything back, and salvages an item', () => {
    const s = setup()
    const p = repo.startCraft(s.db, s.campaign.id, startInput(s)).projects[0]!
    repo.workCraft(s.db, s.campaign.id, [{ id: p.id, blocks: 1 }])
    repo.undoCraft(s.db, s.campaign.id, p.id)
    expect(repo.getLootItem(s.db, s.ingots.id)!.qty).toBe(5)

    const bracer = repo.createLootItem(s.db, s.campaign.id, { name: 'Copper bracer', qty: 2, ownerId: s.ada.id })
    const res = repo.recordSalvage(s.db, s.campaign.id, {
      lootId: bracer.id,
      recipeId: s.recipe.id,
      profession: 'Smithing',
      characterId: s.ada.id,
      pct: 50,
      returns: salvageReturn(parseMaterials('2 Copper ingot + 1 Leather strip'), 50),
      blocks: 1,
      xp: 3,
      carry: true,
      note: ''
    })
    const sv = res.projects[0]!
    expect(sv).toMatchObject({ kind: 'salvage', status: 'success', name: 'Copper bracer', salvagePct: 50, blocksDone: 1 })
    expect(repo.getLootItem(s.db, bracer.id)!.qty).toBe(1)
    expect(repo.getLootItem(s.db, s.ingots.id)!.qty).toBe(6)
    expect(repo.getCharacter(s.db, s.ada.id)!.sheet.professions[0]!.xp).toBe(3)
    repo.undoCraft(s.db, s.campaign.id, sv.id)
    expect(repo.getLootItem(s.db, bracer.id)!.qty).toBe(2)
    expect(repo.getLootItem(s.db, s.ingots.id)!.qty).toBe(5)
    expect(() => repo.recordSalvage(s.db, s.campaign.id, { ...sv, lootId: 'nope', returns: [], pct: 50, blocks: 1, xp: 0, carry: true })).toThrow(/no longer in the loot/)
  })

  it('keeps projects when the recipe or crafter is deleted', () => {
    const s = setup()
    const p = repo.startCraft(s.db, s.campaign.id, startInput(s)).projects[0]!
    repo.deleteWikiPage(s.db, s.recipe.id)
    repo.deleteCharacter(s.db, s.ada.id)
    expect(repo.listCraftingProjects(s.db, s.campaign.id)[0]).toMatchObject({ id: p.id, recipeId: null, characterId: null })
  })

  it('is part of snapshots, reverts and campaign files', () => {
    const s = setup()
    repo.updateCampaign(s.db, s.campaign.id, { gameTime: 1000 })
    timeline.recordCheckpoint(s.db, s.campaign.id, 1000)
    const p = repo.startCraft(s.db, s.campaign.id, startInput(s)).projects[0]!
    expect(timeline.captureSnapshot(s.db, s.campaign.id).crafting.map((x) => x.id)).toEqual([p.id])
    expect(timeline.fillSnapshot({}).crafting).toEqual([])
    const save = timeline.saveCampaign(s.db, s.campaign.id, 'At the forge')
    timeline.revertCampaign(s.db, s.campaign.id, 1000, null)
    expect(repo.listCraftingProjects(s.db, s.campaign.id)).toEqual([])
    expect(repo.getLootItem(s.db, s.ingots.id)!.qty).toBe(5)
    timeline.restoreSave(s.db, s.campaign.id, save.id, null)
    expect(repo.listCraftingProjects(s.db, s.campaign.id).map((x) => x.id)).toEqual([p.id])

    const pkg = buildCampaignPackage(s.db, '/nowhere', s.campaign.id)
    const copy = importCampaignPackage(s.db, '/nowhere', pkg)
    const [copied] = repo.listCraftingProjects(s.db, copy.id)
    expect(copied!.id).not.toBe(p.id)
    expect(copied!.recipeId).toBe(s.recipe.id)
    const ada2 = repo.listCharacters(s.db, copy.id).find((c) => c.name === 'Ada')!
    expect(copied!.characterId).toBe(ada2.id)
    const ingots2 = repo.listLootItems(s.db, copy.id).find((l) => l.name === 'Copper ingot')!
    expect(copied!.materials[0]!.lootId).toBe(ingots2.id)
    expect(copied!.materials[0]!.item!.ownerId).toBe(ada2.id)
    // Cancelling the copy gives its own loot back, not the original campaign's.
    repo.undoCraft(s.db, copy.id, copied!.id)
    expect(repo.getLootItem(s.db, ingots2.id)!.qty).toBe(5)
    expect(repo.getLootItem(s.db, s.ingots.id)!.qty).toBe(3)
  })
})

describe('migration 0018', () => {
  it('adds the crafting projects table to an existing world', () => {
    const old = new Database(':memory:')
    opened.push(old)
    old.pragma('foreign_keys = ON')
    const all = bundledMigrations()
    runMigrations(old, all.slice(0, 18))
    old.prepare(`INSERT INTO worlds (id, name) VALUES ('w', 'W')`).run()
    old.prepare(`INSERT INTO campaigns (id, world_id, name) VALUES ('c', 'w', 'Old')`).run()
    expect(runMigrations(old, all)).toEqual(['0018_phase20_crafting', '0019_map_layers', '0020_marker_versions', '0021_map_floors', '0022_map_media', '0023_wall_vision'])
    const db = drizzle(old, { schema })
    expect(repo.listCraftingProjects(db, 'c')).toEqual([])
  })
})
