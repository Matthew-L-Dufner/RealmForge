import Database from 'better-sqlite3'
import { drizzle } from 'drizzle-orm/better-sqlite3'
import { afterEach, describe, expect, it } from 'vitest'
import type { WorldDb } from '../src/main/db/client'
import { bundledMigrations, runMigrations } from '../src/main/db/migrate'
import * as repo from '../src/main/db/repo'
import * as schema from '../src/main/db/schema'
import * as timeline from '../src/main/db/timeline'
import { applyBundle } from '../src/main/services/bundleImporter'
import { buildCampaignPackage, importCampaignPackage } from '../src/main/services/campaignPackage'
import { fromReview, toReview } from '../src/renderer/lib/importReview'
import { normalizeBundle } from '../src/shared/importBundle'
import { makeTempDir, removeDir } from './helpers'
import {
  areaKeyFor,
  canJoin,
  cellKey,
  gathererBonus,
  gatherOutcome,
  mentorXpFor,
  priorFinds,
  resourcesAt,
  rollD20,
  searchDc,
  searchesPerDay,
  searchOutcome,
  tierOf,
  typedD20
} from '../src/renderer/lib/gathering'
import { hexCenters } from '../src/renderer/lib/mapMath'
import { normalizeCalendar } from '../src/shared/calendar'
import type { ZoneRecord } from '../src/shared/domain'
import { activeRules, defaultParams, describeParams, HOUSE_RULE_META, noRules, normalizeParams, type HouseRuleRecord } from '../src/shared/houseRules'
import { normalizeSheet } from '../src/shared/pcSheet'
import {
  defaultGathering,
  defaultProfessions,
  gainXp,
  newCharacterProfession,
  normalizeCharacterProfessions,
  normalizeGathering,
  normalizeProfessions,
  normalizeZoneResources,
  rankOf,
  slugId,
  studyXp,
  unfamiliarDisadvantage,
  type CharacterProfession
} from '../src/shared/professions'

// Synthetic setting only (Valdorn, the Thornwild, Glimmersteel ore).

const prof = (over: Partial<CharacterProfession> = {}): CharacterProfession => ({ ...newCharacterProfession('Mining', null), ...over })

/** A small custom ruleset: a gated fourth rank, learning from books, a mentor cap. */
const customProfessions = () =>
  normalizeProfessions({
    professions: ['Mining', { name: 'Herbalism' }, { name: 'Glimmersmithing', kind: 'crafting' }, 'mining'],
    ranks: [
      { title: 'Digger', xp: 50, bonus: 0 },
      { title: 'Prospector', xp: 20, bonus: 1 },
      { title: 'Delver', xp: 60, bonus: 2 },
      { title: 'Lodemaster', xp: 200, bonus: 4, gate: true }
    ],
    gear: [
      { name: 'Pick', bonus: 1 },
      { name: 'Glimmersteel pick', bonus: 3, minRank: 2 }
    ],
    bookStart: { penalty: 1, fieldHours: 2 },
    mentorXp: 3,
    mentorCap: 2,
    unfamiliarBelow: 3,
    study: [{ name: 'Valdorn mine survey', xp: 15, capRank: 2 }, { name: 'Endless notes', xp: 5, capRank: null }]
  })

describe('professions rule', () => {
  it('fills neutral defaults and reads custom tables', () => {
    expect(normalizeProfessions(undefined)).toEqual(defaultProfessions())
    const p = customProfessions()
    expect(p.professions).toEqual([
      { name: 'Mining', kind: 'gathering' },
      { name: 'Herbalism', kind: 'gathering' },
      { name: 'Glimmersmithing', kind: 'crafting' }
    ])
    // Rank 0 needs no XP and XP never goes down; rank 0 is never gated.
    expect(p.ranks.map((r) => [r.xp, r.gate])).toEqual([
      [0, false],
      [20, false],
      [60, false],
      [200, true]
    ])
    expect(p.gear.map((g) => [g.id, g.minRank])).toEqual([
      ['pick', 0],
      ['glimmersteel-pick', 2]
    ])
    expect(p.study.map((s) => [s.id, s.capRank])).toEqual([
      ['valdorn-mine-survey', 2],
      ['endless-notes', null]
    ])
    expect(p.bookStart).toEqual({ penalty: 1, fieldHours: 2 })
    expect(normalizeProfessions({ bookStart: null, unfamiliarBelow: null }).unfamiliarBelow).toBeNull()
    expect(slugId('Pick', ['pick'])).toBe('pick-2')
  })

  it('works out ranks with gates, book learning and gear', () => {
    const rules = customProfessions()
    expect(rankOf(prof({ xp: 19 }), rules)).toMatchObject({ rank: 0, title: 'Digger', nextXp: 20 })
    expect(rankOf(prof({ xp: 60 }), rules)).toMatchObject({ rank: 2, bonus: 2, nextXp: 200, waitingForBreakthrough: null })
    // Enough XP for the gated rank, but no breakthrough yet.
    expect(rankOf(prof({ xp: 500 }), rules)).toMatchObject({ rank: 2, waitingForBreakthrough: 3 })
    expect(rankOf(prof({ xp: 500, unlocked: [3] }), rules)).toMatchObject({ rank: 3, title: 'Lodemaster', nextXp: null })
    // Book learning lowers the bonus until the field hours are done.
    expect(rankOf(prof({ xp: 20, bookOnly: true, fieldMinutes: 60 }), rules)).toMatchObject({ bonus: 0, bookPenalty: 1 })
    expect(rankOf(prof({ xp: 20, bookOnly: true, fieldMinutes: 120 }), rules)).toMatchObject({ bonus: 1, bookPenalty: 0 })
    // Gear above the rank gives nothing.
    expect(rankOf(prof({ xp: 20, gear: 'glimmersteel-pick' }), rules)).toMatchObject({ gearTooHigh: true, gearBonus: 0 })
    expect(rankOf(prof({ xp: 60, gear: 'glimmersteel-pick' }), rules)).toMatchObject({ gearTooHigh: false, gearBonus: 3 })

    const up = gainXp(prof({ xp: 15 }), rules, 50, 30)
    expect(up).toMatchObject({ from: 0, to: 2, next: { xp: 65, fieldMinutes: 30 } })
    expect(unfamiliarDisadvantage(rules, 2)).toBe(true)
    expect(unfamiliarDisadvantage(rules, 3)).toBe(false)
    expect(studyXp(rules.study[0]!, 1)).toBe(15)
    expect(studyXp(rules.study[0]!, 2)).toBe(0)
    expect(studyXp(rules.study[1]!, 9)).toBe(5)
  })

  it('reads character professions from sheets, old sheets have none', () => {
    expect(normalizeSheet({}).professions).toEqual([])
    expect(
      normalizeCharacterProfessions(['Mining', { name: 'mining', xp: 9 }, { profession: 'Herbalism', xp: '40', unlocked: [3, 0, 3, 'x'], gear: 'Pick' }, { xp: 3 }])
    ).toEqual([
      { name: 'Mining', xp: 0, gear: null, bookOnly: false, fieldMinutes: 0, unlocked: [], bonus: 0 },
      { name: 'Herbalism', xp: 40, gear: 'pick', bookOnly: false, fieldMinutes: 0, unlocked: [3], bonus: 0 }
    ])
    expect(newCharacterProfession('Mining', customProfessions()).gear).toBe('pick')
  })
})

describe('gathering rule', () => {
  it('fills neutral defaults and reads tiers, criticals and pace', () => {
    expect(normalizeGathering(null)).toEqual(defaultGathering())
    const g = normalizeGathering({
      tiers: [
        { name: 'Shallow seam', dc: 8, pointsPerUnit: 3 },
        { name: 'Deep seam', dc: 18, minutesPerUnit: 45, xpPerUnit: 6 }
      ],
      yield: 'points',
      outOfArea: [10, 5, 5, 0],
      respawnDays: null,
      pace: [{ pace: 'Brisk', rolls: 0 }, { name: 'Careful', rolls: 3 }, { pace: 'brisk', rolls: 9 }],
      crits: { nat1Fails: true, nat1SalvageRank: 2, nat20Tier: 'Deep seam', nat20Gather: { units: 4, minutes: 20, tiers: ['deep-seam', 'nope'] }, double20: { units: 8 } }
    })
    expect(g.tiers.map((t) => [t.id, t.dc, t.pointsPerUnit, t.minutesPerUnit])).toEqual([
      ['shallow-seam', 8, 3, 10],
      ['deep-seam', 18, 18, 45]
    ])
    expect(g.outOfArea).toEqual([5, 10])
    expect(g.respawnDays).toBeNull()
    expect(g.pace).toEqual([
      { pace: 'Brisk', rolls: 0 },
      { pace: 'Careful', rolls: 3 }
    ])
    // A natural 20 that finds a better tier always finds something.
    expect(g.crits).toMatchObject({ nat1Fails: true, nat1SalvageRank: 2, nat20Succeeds: true, nat20Tier: 'deep-seam' })
    expect(g.crits.nat20Gather).toEqual({ units: 4, minutes: 20, tiers: ['deep-seam'] })
    expect(g.crits.double20).toEqual({ units: 8, minutes: null })
    expect(searchesPerDay(g, 'careful')).toBe(3)
    expect(searchesPerDay(g, 'Unknown')).toBe(0)
    expect(tierOf(g, 'Deep Seam')?.id).toBe('deep-seam')
  })

  it('is a house rule kind like the others', () => {
    expect(HOUSE_RULE_META.professions.area).toBe('Professions')
    expect(HOUSE_RULE_META.gathering.area).toBe('Professions')
    expect(normalizeParams('gathering', { escalation: '3' })).toMatchObject({ escalation: 3, tiers: defaultGathering().tiers })
    expect(describeParams('gathering', defaultParams('gathering'))).toMatch(/Common DC 10/)
    expect(describeParams('professions', defaultParams('professions'))).toMatch(/10 professions, ranks 0–4/)
    expect(noRules('5e')).toMatchObject({ professions: null, gathering: null })
    const rule = (kind: 'professions' | 'gathering', params: unknown, over: Partial<HouseRuleRecord> = {}): HouseRuleRecord => ({
      id: `${kind}-1`,
      worldId: 'w',
      kind,
      title: HOUSE_RULE_META[kind].title,
      text: '',
      params: params as HouseRuleRecord['params'],
      editions: [],
      enabled: true,
      sortOrder: 0,
      createdAt: 0,
      updatedAt: 0,
      ...over
    })
    const active = activeRules([rule('professions', { mentorXp: 9 }), rule('gathering', { escalation: 4 })], '5.5e')
    expect(active.professions?.mentorXp).toBe(9)
    expect(active.gathering?.escalation).toBe(4)
    expect(activeRules([rule('gathering', {})], '5e', ['gathering-1']).gathering).toBeNull()
    expect(activeRules([rule('gathering', {}, { enabled: false })], '5e').gathering).toBeNull()
  })
})

describe('where the party is', () => {
  it('names square cells and the hexes the grid layer draws', () => {
    const square = { gridType: 'square', gridSize: 50, gridOffsetX: 10, gridOffsetY: 0 }
    expect(cellKey(square, 10, 0)).toBe('sq:0,0')
    expect(cellKey(square, 59, 49)).toBe('sq:0,0')
    expect(cellKey(square, 60, 49)).toBe('sq:1,0')
    expect(cellKey(square, 5, -1)).toBe('sq:-1,-1')
    expect(cellKey({ ...square, gridType: 'none' }, 60, 49)).toBe('map')
    expect(cellKey({ ...square, gridSize: 0 }, 60, 49)).toBe('map')

    const hex = { gridType: 'hex', gridSize: 60, gridOffsetX: 7, gridOffsetY: 11 }
    const centers = hexCenters(600, 600, hex.gridSize, hex.gridOffsetX, hex.gridOffsetY)
    const keys = centers.map((c) => cellKey(hex, c.x, c.y))
    expect(new Set(keys).size).toBe(keys.length)
    // Points a little off a centre stay in its hex.
    for (const c of centers.slice(10, 40)) {
      expect(cellKey(hex, c.x + 12, c.y - 9)).toBe(cellKey(hex, c.x, c.y))
      expect(cellKey(hex, c.x - 20, c.y + 5)).toBe(cellKey(hex, c.x, c.y))
    }
  })

  it('lists resources of the zones around a point and counts earlier finds until they respawn', () => {
    const rules = defaultGathering()
    const zone = (id: string, points: number[], resources: unknown): ZoneRecord =>
      ({ id, mapId: 'm', campaignId: null, name: id, points, color: '#0f0', playerVisible: false, randomTableId: null, notes: '', resources: normalizeZoneResources(resources), createdAt: 0, updatedAt: 0 }) as ZoneRecord
    const zones = [
      zone('Thornwild', [0, 0, 100, 0, 100, 100, 0, 100], [
        { name: 'Glimmersteel ore', profession: 'Mining', tier: 'Rare' },
        { name: 'Thornroot', profession: 'Herbalism', tier: 'common', respawnDays: 2 },
        { profession: 'Mining' }
      ]),
      zone('Hollow Reaches', [200, 0, 300, 0, 300, 100, 200, 100], [{ name: 'Glimmersteel ore', profession: 'Mining', tier: 'uncommon' }])
    ]
    const here = resourcesAt(zones, 50, 50, rules)
    expect(here.map((r) => [r.zoneName, r.resource.name, r.tier?.id, r.resource.respawnDays])).toEqual([
      ['Thornwild', 'Glimmersteel ore', 'rare', null],
      ['Thornwild', 'Thornroot', 'common', 2]
    ])
    // Tier names are stored lower case and match a tier's id or name.
    expect(here[0]!.resource.tier).toBe('rare')
    expect(resourcesAt(zones, 150, 50, rules)).toEqual([])

    expect(areaKeyFor(rules, 'sq:1,1', 'Thornwild')).toBe('sq:1,1')
    expect(areaKeyFor({ ...rules, escalationArea: 'zone' }, 'sq:1,1', 'Thornwild')).toBe('zone:Thornwild')
    expect(areaKeyFor({ ...rules, escalationArea: 'zone' }, 'sq:1,1', null)).toBe('sq:1,1')

    const day = 1440
    const finds = [
      { mapId: 'm', areaKey: 'sq:1,1', resource: 'Glimmersteel ore', foundAt: 10 * day },
      { mapId: 'm', areaKey: 'sq:1,1', resource: 'glimmersteel ore ', foundAt: 14 * day },
      { mapId: 'm', areaKey: 'sq:2,1', resource: 'Glimmersteel ore', foundAt: 14 * day },
      { mapId: 'other', areaKey: 'sq:1,1', resource: 'Glimmersteel ore', foundAt: 14 * day },
      // Found later than "now" (the past view) doesn't count.
      { mapId: 'm', areaKey: 'sq:1,1', resource: 'Glimmersteel ore', foundAt: 20 * day }
    ]
    const where = { mapId: 'm', areaKey: 'sq:1,1', resource: 'Glimmersteel ore' }
    expect(priorFinds(finds, where, 15 * day, 7)).toBe(2)
    expect(priorFinds(finds, where, 18 * day, 7)).toBe(1)
    expect(priorFinds(finds, where, 30 * day, null)).toBe(3)
    expect(searchDc(tierOf(rules, 'rare')!, 5, 2, rules.escalation)).toEqual({
      dc: 25,
      parts: [
        { label: 'Rare', value: 16 },
        { label: 'Outside its areas', value: 5 },
        { label: '2 earlier finds', value: 4 }
      ]
    })
    expect(searchDc(tierOf(rules, 'common')!, 0, 3, 0).dc).toBe(10)
  })
})

const faces = (...values: number[]) => {
  const q = [...values]
  return () => {
    const v = q.shift()
    return v === undefined ? 0 : (v - 1) / 20 + 0.0001
  }
}

describe('search and gather rolls', () => {
  it('rolls with advantage and takes typed dice', () => {
    expect(rollD20('advantage', faces(4, 17))).toEqual({ rolls: [4, 17], kept: 17, mode: 'advantage' })
    expect(rollD20('disadvantage', faces(4, 17)).kept).toBe(4)
    expect(typedD20(25)).toEqual({ rolls: [20], kept: 20, mode: 'normal' })
  })

  it('applies the criticals to searches', () => {
    const plain = defaultGathering()
    const rare = tierOf(plain, 'rare')!
    expect(searchOutcome(plain, { d20: typedD20(12), bonus: 4, dc: 16, tier: rare })).toMatchObject({ total: 16, success: true, tierId: 'rare', note: '' })
    // Without the criticals a 1 can still succeed and a 20 can still fail.
    expect(searchOutcome(plain, { d20: typedD20(1), bonus: 20, dc: 16, tier: rare }).success).toBe(true)
    expect(searchOutcome(plain, { d20: typedD20(20), bonus: -10, dc: 16, tier: rare }).success).toBe(false)

    const crit = normalizeGathering({ crits: { nat1Fails: true, nat20Tier: 'legendary' } })
    expect(searchOutcome(crit, { d20: typedD20(1), bonus: 20, dc: 16, tier: rare })).toMatchObject({ success: false, note: 'Natural 1: nothing' })
    expect(searchOutcome(crit, { d20: typedD20(20), bonus: -10, dc: 16, tier: rare })).toMatchObject({
      success: true,
      tierId: 'legendary',
      note: 'Natural 20: Legendary'
    })
  })

  it('yields units by points or by margin, with time and XP per unit', () => {
    const margin = defaultGathering()
    const uncommon = tierOf(margin, 'uncommon')!
    const base = { bonus: 3, tier: uncommon, rank: 0, searchNat20: false }
    expect(gatherOutcome(margin, { ...base, d20: typedD20(9) })).toMatchObject({ total: 12, units: 0, minutes: 20, unitXp: 0 })
    expect(gatherOutcome(margin, { ...base, d20: typedD20(10) })).toMatchObject({ total: 13, units: 1, minutes: 20, unitXp: 3 })
    expect(gatherOutcome(margin, { ...base, d20: typedD20(20) })).toMatchObject({ total: 23, units: 3, minutes: 60, unitXp: 9 })

    const points = normalizeGathering({ yield: 'points', tiers: [{ name: 'Seam', dc: 10, pointsPerUnit: 4, minutesPerUnit: 10, xpPerUnit: 2 }] })
    const seam = points.tiers[0]!
    expect(gatherOutcome(points, { d20: typedD20(9), bonus: 2, tier: seam, rank: 0, searchNat20: false })).toMatchObject({ units: 2, minutes: 20, unitXp: 4 })
    expect(gatherOutcome(points, { d20: typedD20(2), bonus: 1, tier: seam, rank: 0, searchNat20: false })).toMatchObject({ units: 0, minutes: 10 })
  })

  it('applies natural 1 salvage, sure finds and natural 20 gathers', () => {
    const g = normalizeGathering({
      yield: 'points',
      tiers: [
        { name: 'Shallow', dc: 10, pointsPerUnit: 4, minutesPerUnit: 10, xpPerUnit: 1 },
        { name: 'Deep', dc: 20, pointsPerUnit: 8, minutesPerUnit: 20, xpPerUnit: 5 }
      ],
      crits: {
        nat1Fails: true,
        nat1SalvageRank: 2,
        nat1SalvageMaxDc: 10,
        nat20Tier: 'deep',
        nat20MinUnits: 2,
        nat20Gather: { units: 4, minutes: 35, tiers: ['deep'] },
        double20: { units: 8, minutes: 50 }
      }
    })
    const [shallow, deep] = g.tiers as [(typeof g.tiers)[0], (typeof g.tiers)[0]]
    const go = (d: number, tier = deep, rank = 0, searchNat20 = false, bonus = 10) => gatherOutcome(g, { d20: typedD20(d), bonus, tier, rank, searchNat20 })
    expect(go(1, shallow, 1)).toMatchObject({ units: 0, note: 'Natural 1: nothing' })
    expect(go(1, shallow, 2)).toMatchObject({ units: 1, note: 'Natural 1: 1 unit salvaged' })
    // Salvage is only for low tiers.
    expect(go(1, deep, 5).units).toBe(0)
    // After a natural 20 search the gather can't fail: a natural 1 still gives the minimum.
    expect(go(1, deep, 0, true, -5)).toMatchObject({ units: 2, minutes: 40 })
    expect(go(20, deep)).toMatchObject({ units: 4, minutes: 35, unitXp: 20, note: 'Natural 20: 4 units' })
    // The natural 20 gather is only for the tiers it lists.
    expect(go(20, shallow)).toMatchObject({ units: 7, minutes: 70, note: '' })
    expect(go(20, deep, 0, true)).toMatchObject({ units: 8, minutes: 50, note: 'Two natural 20s: 8 units' })
  })

  it('adds up a gatherer’s bonuses and checks who can join', () => {
    const p = customProfessions()
    const g = normalizeGathering({ helperMinRank: 1 })
    const b = gathererBonus(prof({ xp: 60, gear: 'glimmersteel-pick', bonus: 1 }), p, 2)
    expect(b).toMatchObject({ rank: 2, title: 'Delver', search: 5, gather: 8 })
    expect(b.parts).toEqual([
      { label: 'Delver', value: 2 },
      { label: 'Other', value: 1 },
      { label: 'This roll', value: 2 },
      { label: 'Glimmersteel pick', value: 3 }
    ])
    expect(gathererBonus(prof({ xp: 60, gear: 'pick' }), { ...p, gearOnSearch: true }).search).toBe(3)
    const book = gathererBonus(prof({ xp: 20, bookOnly: true }), p)
    expect(book).toMatchObject({ search: 0, gather: 0 })
    expect(book.parts).toEqual([
      { label: 'Prospector', value: 1 },
      { label: 'Book learning', value: -1 }
    ])
    expect(canJoin(null, p, g)).toEqual({ ok: false, why: 'No such profession' })
    expect(canJoin(prof({ xp: 0 }), p, g)).toEqual({ ok: false, why: 'Needs rank 1' })
    expect(canJoin(prof({ xp: 20 }), p, g).ok).toBe(true)
    expect(canJoin(prof({ xp: 0 }), p, defaultGathering()).ok).toBe(true)
    expect(mentorXpFor(0, 2, p)).toBe(3)
    expect(mentorXpFor(2, 3, p)).toBe(0)
    expect(mentorXpFor(1, 1, p)).toBe(0)
  })
})

/* ------------------------------- database -------------------------------- */

const opened: Database.Database[] = []
const dirs: string[] = []
afterEach(() => {
  for (const s of opened.splice(0)) s.close()
  for (const d of dirs.splice(0)) removeDir(d)
})
function world(): WorldDb {
  const sqlite = new Database(':memory:')
  sqlite.pragma('foreign_keys = ON')
  runMigrations(sqlite)
  opened.push(sqlite)
  const db = drizzle(sqlite, { schema })
  repo.ensureWorldRow(db, 'Valdorn')
  return db
}
const mapInput = (name: string) => ({
  name,
  parentMapId: null,
  kind: 'image' as const,
  imagePath: `maps/${name}.png`,
  width: 1000,
  height: 1000,
  gridType: 'hex' as const,
  gridVisible: true,
  gridSize: 60,
  gridOffsetX: 0,
  gridOffsetY: 0,
  gridColor: '#fff',
  gridOpacity: 0.2,
  distancePerCell: 6,
  distanceUnit: 'mi',
  vtt: null
})

function setup() {
  const db = world()
  const campaign = repo.createCampaign(db, { name: 'Thornwild Expedition' })
  const map = repo.insertMap(db, mapInput('Valdorn'))
  const zone = repo.createZone(db, {
    mapId: map.id,
    points: [0, 0, 500, 0, 500, 500, 0, 500],
    name: 'Thornwild',
    resources: [{ name: 'Glimmersteel ore', profession: 'Mining', tier: 'Rare', respawnDays: 3 }, { tier: 'common' }] as never
  })
  const mira = repo.createCharacter(db, campaign.id, { name: 'Mira' })
  const tov = repo.createCharacter(db, campaign.id, { name: 'Tov' })
  repo.updateCharacter(db, mira.id, { sheet: { ...mira.sheet, professions: [prof({ xp: 40 })] } })
  return { db, campaign, map, zone, mira, tov }
}

describe('finds in the database', () => {
  it('stores zone resources', () => {
    const { db, zone } = setup()
    expect(zone.resources).toEqual([{ name: 'Glimmersteel ore', profession: 'Mining', tier: 'rare', respawnDays: 3 }])
    expect(repo.updateZone(db, zone.id, { resources: 'junk' as never }).resources).toEqual([])
  })

  it('records a find: loot stacks onto the holder’s item, XP and field time go on the sheets, all undone exactly', () => {
    const { db, campaign, map, zone, mira, tov } = setup()
    const start = normalizeCalendar(null).start
    const existing = repo.createLootItem(db, campaign.id, { name: 'Glimmersteel ore', qty: 2, ownerId: mira.id })
    const input = {
      mapId: map.id,
      zoneId: zone.id,
      areaKey: 'hex:1,2',
      resource: 'Glimmersteel ore',
      tier: 'rare',
      profession: 'Mining',
      characterId: mira.id,
      units: 3,
      minutes: 90,
      gains: [
        { characterId: mira.id, profession: 'Mining', xp: 29, fieldMinutes: 90 },
        { characterId: tov.id, profession: 'mining', xp: 5, fieldMinutes: 90 },
        { characterId: 'someone-else', profession: 'Mining', xp: 100, fieldMinutes: 0 }
      ],
      carry: true,
      note: 'Natural 20'
    }
    const res = repo.recordGather(db, campaign.id, input)
    // The clock is unset: the find is at the calendar start, like the clock shows.
    expect(res.find).toMatchObject({ foundAt: start, units: 3, lootId: existing.id, lootQty: 3, characterId: mira.id, zoneId: zone.id })
    expect(res.find.gains.map((g) => g.characterId)).toEqual([mira.id, tov.id])
    expect(res.loot.upserted).toEqual([expect.objectContaining({ id: existing.id, qty: 5 })])
    expect(repo.getCharacter(db, mira.id)!.sheet.professions).toEqual([expect.objectContaining({ name: 'Mining', xp: 69, fieldMinutes: 90 })])
    // A helper without the profession gets it on the sheet.
    expect(repo.getCharacter(db, tov.id)!.sheet.professions).toEqual([expect.objectContaining({ name: 'mining', xp: 5, fieldMinutes: 90 })])

    // To the stash, at the clock's time: a new loot row.
    repo.updateCampaign(db, campaign.id, { gameTime: start + 600 })
    const stash = repo.recordGather(db, campaign.id, { ...input, carry: false, units: 1, gains: [] })
    expect(stash.find.foundAt).toBe(start + 600)
    expect(stash.loot.upserted[0]).toMatchObject({ name: 'Glimmersteel ore', qty: 1, ownerId: null, notes: 'Gathered' })
    expect(repo.listGatheringFinds(db, campaign.id).map((f) => f.id)).toEqual([stash.find.id, res.find.id])

    const undo = repo.undoGather(db, campaign.id, res.find.id)
    expect(undo.loot.upserted).toEqual([expect.objectContaining({ id: existing.id, qty: 2 })])
    expect(repo.getCharacter(db, mira.id)!.sheet.professions[0]).toMatchObject({ xp: 40, fieldMinutes: 0 })
    expect(repo.getCharacter(db, tov.id)!.sheet.professions[0]).toMatchObject({ xp: 0, fieldMinutes: 0 })
    const undoStash = repo.undoGather(db, campaign.id, stash.find.id)
    expect(undoStash.loot.removed).toEqual([stash.loot.upserted[0]!.id])
    expect(repo.listGatheringFinds(db, campaign.id)).toEqual([])
    expect(() => repo.undoGather(db, campaign.id, stash.find.id)).toThrow(/already gone/)
    // Nothing found: no loot row, the find still counts for escalation.
    const empty = repo.recordGather(db, campaign.id, { ...input, units: 0, gains: [] })
    expect(empty.find).toMatchObject({ lootId: null, lootQty: 0 })
    expect(() => repo.recordGather(db, campaign.id, { ...input, resource: '  ' })).toThrow(/Name the resource/)
  })

  it('adds study XP and keeps finds when the map is deleted', () => {
    const { db, campaign, map, mira } = setup()
    const chars = repo.addProfessionGains(db, campaign.id, [{ characterId: mira.id, profession: 'Mining', xp: 15, fieldMinutes: 0 }])
    expect(chars[0]!.sheet.professions[0]!.xp).toBe(55)
    expect(repo.addProfessionGains(db, campaign.id, [{ characterId: mira.id, profession: 'Mining', xp: 0, fieldMinutes: 0 }])).toEqual([])
    repo.recordGather(db, campaign.id, { mapId: map.id, zoneId: null, areaKey: 'map', resource: 'Thornroot', tier: 'common', profession: 'Herbalism', characterId: null, units: 1, minutes: 10, gains: [], carry: false, note: '' })
    repo.deleteMap(db, map.id)
    expect(repo.listGatheringFinds(db, campaign.id)).toEqual([])
  })

  it('is part of snapshots, reverts and campaign files', () => {
    const { db, campaign, map, zone, mira } = setup()
    const base = { mapId: map.id, zoneId: zone.id, areaKey: 'hex:0,0', resource: 'Glimmersteel ore', tier: 'rare', profession: 'Mining', characterId: mira.id, minutes: 30, carry: true, note: '' }
    repo.updateCampaign(db, campaign.id, { gameTime: 1000 })
    timeline.recordCheckpoint(db, campaign.id, 1000)
    const find = repo.recordGather(db, campaign.id, { ...base, units: 2, gains: [{ characterId: mira.id, profession: 'Mining', xp: 10, fieldMinutes: 30 }] })
    expect(timeline.captureSnapshot(db, campaign.id).finds.map((f) => f.id)).toEqual([find.find.id])
    expect(timeline.fillSnapshot({}).finds).toEqual([])
    const save = timeline.saveCampaign(db, campaign.id, 'With the ore')

    timeline.revertCampaign(db, campaign.id, 1000, null)
    expect(repo.listGatheringFinds(db, campaign.id)).toEqual([])
    expect(repo.listLootItems(db, campaign.id)).toEqual([])
    expect(repo.getCharacter(db, mira.id)!.sheet.professions[0]!.xp).toBe(40)
    timeline.restoreSave(db, campaign.id, save.id, null)
    expect(repo.listGatheringFinds(db, campaign.id).map((f) => f.lootId)).toEqual([find.find.lootId])

    const pkg = buildCampaignPackage(db, '/nowhere', campaign.id)
    const copy = importCampaignPackage(db, '/nowhere', pkg)
    const copied = repo.listGatheringFinds(db, copy.id)
    expect(copied).toHaveLength(1)
    expect(copied[0]!.id).not.toBe(find.find.id)
    const copiedLoot = repo.listLootItems(db, copy.id)
    expect(copied[0]!.lootId).toBe(copiedLoot[0]!.id)
    expect(copied[0]!.characterId).toBe(repo.listCharacters(db, copy.id).find((c) => c.name === 'Mira')!.id)
    expect(copied[0]!.gains[0]!.characterId).toBe(copied[0]!.characterId)
    expect(copied[0]!.mapId).toBe(map.id)
  })
})

describe('migration 0016', () => {
  it('adds the finds table and zone resources to an existing world', () => {
    const old = new Database(':memory:')
    opened.push(old)
    old.pragma('foreign_keys = ON')
    const all = bundledMigrations()
    runMigrations(old, all.slice(0, 16))
    old.prepare(`INSERT INTO worlds (id, name) VALUES ('w', 'W')`).run()
    old.prepare(`INSERT INTO campaigns (id, world_id, name) VALUES ('c', 'w', 'Old')`).run()
    old.prepare(
      `INSERT INTO maps (id, world_id, name, kind, image_path, width, height) VALUES ('m', 'w', 'Valdorn', 'image', 'maps/m.png', 10, 10)`
    ).run()
    old.prepare(`INSERT INTO map_zones (id, map_id, name, points) VALUES ('z', 'm', 'Thornwild', '[0,0,1,0,1,1]')`).run()
    expect(runMigrations(old, all)).toEqual(['0016_phase18_gathering', '0017_phase19_world_calendar', '0018_phase20_crafting', '0019_map_layers', '0020_marker_versions', '0021_map_floors', '0022_map_media', '0023_wall_vision'])
    const db = drizzle(old, { schema })
    expect(repo.listZones(db, 'm', 'c')[0]!.resources).toEqual([])
    expect(repo.listGatheringFinds(db, 'c')).toEqual([])
  })
})

describe('importing professions and gathering', () => {
  const raw = {
    format: 'realmforge',
    name: 'Valdorn gathering',
    houseRules: [
      { kind: 'Mastery', title: 'Valdorn mastery', params: JSON.stringify({ ranks: [{ title: 'Seedling', xp: 0, bonus: 0 }, { title: 'Grower', xp: 30, bonus: 1, gate: true }] }) },
      { kind: 'resource tiers', params: { tiers: [{ name: 'Thornwild bloom', dc: 14 }], escalation: 3 } }
    ],
    maps: [
      {
        name: 'Valdorn',
        image: { svg: '<svg xmlns="http://www.w3.org/2000/svg" width="400" height="300"></svg>' },
        zones: [{ name: 'Thornwild', points: [0, 0, 100, 0, 100, 100], campaignOnly: false, resources: [{ name: 'Thornroot', profession: 'Herbalism', tier: 'Thornwild bloom' }] }]
      }
    ],
    characters: [{ name: 'Mira', classes: 'Druid 3', professions: ['Herbalism', { name: 'Mining', xp: 12, gear: 'Pick', unlocked: [1] }] }, { name: 'Tov', classes: 'Fighter 2' }]
  }

  it('reads the rules, zone resources and character professions from a bundle and through the review', () => {
    const { bundle, warnings } = normalizeBundle(raw)
    expect(warnings).toEqual([])
    expect(bundle.houseRules.map((r) => [r.kind, r.title])).toEqual([
      ['professions', 'Valdorn mastery'],
      ['gathering', HOUSE_RULE_META.gathering.title]
    ])
    expect((bundle.houseRules[0]!.params as { ranks: { title: string; gate: boolean }[] }).ranks.map((r) => [r.title, r.gate])).toEqual([
      ['Seedling', false],
      ['Grower', true]
    ])
    expect(bundle.maps[0]!.zones[0]!.resources).toEqual([{ name: 'Thornroot', profession: 'Herbalism', tier: 'thornwild bloom', respawnDays: null }])
    expect(bundle.characters[0]!.professions!.map((p) => [p.name, p.xp, p.gear, p.unlocked])).toEqual([
      ['Herbalism', 0, null, []],
      ['Mining', 12, 'pick', [1]]
    ])
    expect(bundle.characters[1]!.professions).toBeUndefined()
    const existing = { wiki: new Set<string>(), creature: new Set<string>(), quest: new Set<string>(), table: new Set<string>(), map: new Set<string>() }
    const back = fromReview(toReview(bundle, [], existing), 'x')
    expect(back.maps[0]!.zones[0]!.resources).toEqual(bundle.maps[0]!.zones[0]!.resources)
    expect(back.characters[0]!.professions).toEqual(bundle.characters[0]!.professions)
  })

  it('writes them into the world and the campaign', () => {
    const db = world()
    const dir = makeTempDir()
    dirs.push(dir)
    const campaign = repo.createCampaign(db, { name: 'Thornwild Expedition' })
    const res = applyBundle(db, dir, campaign.id, normalizeBundle(raw).bundle)
    expect(res.counts).toMatchObject({ houseRules: 2, zones: 1, characters: 2 })
    const map = repo.listMaps(db)[0]!
    expect(repo.listZones(db, map.id, campaign.id)[0]!.resources).toEqual([{ name: 'Thornroot', profession: 'Herbalism', tier: 'thornwild bloom', respawnDays: null }])
    const chars = repo.listCharacters(db, campaign.id)
    expect(chars.find((c) => c.name === 'Mira')!.sheet.professions.map((p) => p.name)).toEqual(['Herbalism', 'Mining'])
    expect(chars.find((c) => c.name === 'Tov')!.sheet.professions).toEqual([])
    const active = activeRules(repo.listHouseRules(db), '5.5e')
    expect(active.professions?.ranks[1]).toMatchObject({ title: 'Grower', gate: true })
    expect(active.gathering?.tiers.map((t) => t.id)).toEqual(['thornwild-bloom'])
    // The zone's tier name matches the rule's tier.
    expect(tierOf(active.gathering!, 'thornwild bloom')?.dc).toBe(14)
  })
})
