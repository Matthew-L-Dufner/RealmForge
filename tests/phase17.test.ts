import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import Ajv2020 from 'ajv/dist/2020'
import Database from 'better-sqlite3'
import { drizzle } from 'drizzle-orm/better-sqlite3'
import { afterEach, describe, expect, it } from 'vitest'
import type { WorldDb } from '../src/main/db/client'
import { bundledMigrations, runMigrations } from '../src/main/db/migrate'
import * as repo from '../src/main/db/repo'
import * as schema from '../src/main/db/schema'
import * as timeline from '../src/main/db/timeline'
import { applyBundle } from '../src/main/services/bundleImporter'
import { buildCampaignPackage, importCampaignPackage, readCampaignFile, writeCampaignFile } from '../src/main/services/campaignPackage'
import { readFolderFile, readImportFile, scanImportFolder } from '../src/main/services/importFiles'
import { fromReview, reviewSummary, toReview } from '../src/renderer/lib/importReview'
import { emptySheet } from '../src/shared/pcSheet'
import { noRules } from '../src/shared/houseRules'
import { emptyBundle, mergeBundles, normalizeBundle } from '../src/shared/importBundle'
import {
  activeTier,
  characterArmorClass,
  characterSaves,
  conSaveAbility,
  expireSuppressions,
  hpAbility,
  overlayArmorBreakdown,
  overlayArmorClass,
  overlaySummary,
  overlayView,
  resourceCap,
  restraintResult,
  rollOverlayFormula,
  triggerWeakness,
  turnStartEffects
} from '../src/renderer/lib/speciesOverlays'
import type { CharacterRecord } from '../src/shared/domain'
import {
  clockStatus,
  isOverlayPack,
  newOverlayState,
  normalizeOverlayState,
  readOverlayPack,
  slugTag,
  stepOverlayClock,
  validateOverlay,
  withExhaustionLevel,
  type CharacterOverlayState,
  type ExhaustionClock,
  type SpeciesOverlayDefinition
} from '../src/shared/speciesOverlay'

const root = path.join(__dirname, '..')
const SCHEMA = JSON.parse(fs.readFileSync(path.join(root, 'schemas', 'realmforge_species_overlay_v1.schema.json'), 'utf8')) as object
const EXAMPLE = JSON.parse(fs.readFileSync(path.join(root, 'docs', 'examples', 'thornbound.overlay.json'), 'utf8')) as Record<string, unknown>
const ajv = new Ajv2020({ allErrors: true, strict: true })
const schemaValid = ajv.compile(SCHEMA)

const example = (): Record<string, unknown> => structuredClone(EXAMPLE)
const def = (): SpeciesOverlayDefinition => {
  const r = validateOverlay(example())
  if (!r.overlay) throw new Error(r.errors.join('\n'))
  return r.overlay
}
const ABILITIES = { str: 10, dex: 14, con: 12, int: 10, wis: 16, cha: 8 }

describe('overlay format', () => {
  it('the example pack passes the published JSON Schema and the app validator', () => {
    expect(schemaValid(EXAMPLE), JSON.stringify(schemaValid.errors)).toBe(true)
    const r = validateOverlay(EXAMPLE)
    expect(r.errors).toEqual([])
    expect(r.warnings).toEqual([])
    expect(r.overlay).toMatchObject({ id: 'thornbound', forkLevel: 9, exhaustionClock: { maxLevelOutcome: { type: 'torpor' } } })
    expect(SCHEMA).toMatchObject({ $schema: 'https://json-schema.org/draft/2020-12/schema', $id: 'https://realmforge.app/schemas/species_overlay/1' })
  })

  it('refuses what the schema refuses', () => {
    const cases: [string, (o: Record<string, any>) => void][] = [
      ['wrong schema', (o) => (o.schema = 'realmforge.species_overlay/2')],
      ['missing name', (o) => delete o.name],
      ['bad category', (o) => (o.category = 'blessed')],
      ['bad id', (o) => (o.id = 'Thorn Bound')],
      ['long rest clears', (o) => (o.exhaustionClock.clearedByLongRest = true)],
      ['bad outcome', (o) => (o.exhaustionClock.maxLevelOutcome = { type: 'explodes' })],
      ['negative grace', (o) => (o.exhaustionClock.maxLevelOutcome = { type: 'soul_consumption', graceHoursBeforeFatal: -1 })],
      ['milestone level', (o) => (o.variants[0].milestones[0].level = 21)],
      ['unknown modifier', (o) => (o.resourcePool.tiers[0].modifiers = [{ type: 'flight' }])],
      ['modifier without value', (o) => (o.resourcePool.tiers[0].modifiers = [{ type: 'ac' }])],
      ['bad dice', (o) => (o.weaknesses[0].damageByLevel[0].formula = 'lots')],
      ['level 21', (o) => (o.baseProgression[0].level = 21)],
      ['upper-case tag', (o) => (o.weaknesses[0].triggerTag = 'Salt')],
      ['cap key', (o) => (o.resourcePool.baseCapsByLevel = { '0': 1 })],
      ['bad lock', (o) => (o.abilityRules.locks = { LUCK: 10 })],
      ['substitute STR', (o) => (o.abilityRules.substitutions.hpPerLevelAbility = 'STR')],
      ['restraint die', (o) => (o.exhaustionClock.frenzyRule.restraintRoll.die = '1d12')],
      ['no weaknesses list', (o) => delete o.weaknesses],
      ['uses count', (o) => (o.variants[0].milestones[0].features[0].uses.count = 'often')]
    ]
    for (const [label, mutate] of cases) {
      const o = example()
      mutate(o)
      expect(schemaValid(o), `${label}: schema`).toBe(false)
      const r = validateOverlay(o)
      expect(r.overlay, `${label}: app`).toBeNull()
      expect(r.errors.length, label).toBeGreaterThan(0)
    }
    expect(validateOverlay({ ...example(), id: 'Thorn Bound' }).errors[0]).toMatch(/^id: “Thorn Bound” is not an id/)
  })

  it('maxLevelOutcome is optional and its fields are optional too', () => {
    for (const outcome of [undefined, { type: 'soul_consumption' }, { type: 'soul_consumption', graceHoursBeforeFatal: 24, recoveryRequirement: 'Drink from the Lattice spring within a day', fatalNote: 'The briar takes the body.' }]) {
      const o = example() as Record<string, any>
      if (outcome) o.exhaustionClock.maxLevelOutcome = outcome
      else delete o.exhaustionClock.maxLevelOutcome
      expect(schemaValid(o)).toBe(true)
      expect(validateOverlay(o).overlay?.exhaustionClock?.maxLevelOutcome).toEqual(outcome)
    }
  })

  it('warns about fields the format does not have and drops them', () => {
    const o = example() as Record<string, any>
    o.author = 'someone'
    o.baseProgression[0].notes = 'x'
    o['x-tool'] = { v: 1 }
    expect(schemaValid(o)).toBe(true)
    const r = validateOverlay(o)
    expect(r.overlay).not.toBeNull()
    expect(r.warnings).toEqual(['author: unknown field, ignored', 'baseProgression[0].notes: unknown field, ignored'])
    expect(r.overlay).not.toHaveProperty('author')
    expect(r.overlay!.baseProgression[0]).not.toHaveProperty('notes')
  })

  it('warns about duplicate ids, forks off the fork level and torpor fatal fields', () => {
    const o = example() as Record<string, any>
    o.variants[1].id = 'bramble_warden'
    o.baseProgression[1].spikeType = 'fork'
    o.exhaustionClock.maxLevelOutcome = { type: 'torpor', fatalNote: 'never' }
    const r = validateOverlay(o)
    expect(r.overlay).not.toBeNull()
    expect(r.warnings.join('\n')).toMatch(/variant id “bramble_warden” is used more than once/)
    expect(r.warnings.join('\n')).toMatch(/level 2 is a fork, but forkLevel is 9/)
    expect(r.warnings.join('\n')).toMatch(/torpor is never fatal/)
  })

  it('reads packs of one, a list or { overlays }', () => {
    const second = { ...example(), id: 'thornbound_elder', name: 'Thornbound elder' }
    expect(isOverlayPack(example())).toBe(true)
    expect(isOverlayPack([example(), second])).toBe(true)
    expect(isOverlayPack({ overlays: [example()] })).toBe(true)
    expect(isOverlayPack({ version: 1, creatures: [] })).toBe(false)
    expect(readOverlayPack([example(), second]).overlays.map((x) => x.id)).toEqual(['thornbound', 'thornbound_elder'])
    const bad = readOverlayPack({ overlays: [example(), { ...second, category: 'nope' }] })
    expect(bad.overlays).toHaveLength(1)
    expect(bad.errors).toEqual(['Thornbound elder › category: must be one of cursed, planar, spiritual, template'])
  })

  it('cleans character overlay state', () => {
    expect(normalizeOverlayState(null)).toBeNull()
    expect(normalizeOverlayState({ overlayId: '' })).toBeNull()
    const s = normalizeOverlayState({
      overlayId: 'thornbound',
      currentResourcePoints: '3',
      hoursSinceLastFed: 12.3333333,
      overlayExhaustionLevel: 40,
      activeEnvironmentalTags: ['Salt Ground', 'salt_ground', 7],
      activeRoundSuppressions: [{ tag: 'Regeneration', expiresAtTurnStartOfCombatantId: 'c1' }, { nope: 1 }],
      sanctuaryLocations: [{ name: 'Hollow Reaches grove', plane: 'plane_of_shadow' }, { name: 'Cellar', plane: 'moon' }],
      level: 30
    })
    expect(s).toEqual({
      overlayId: 'thornbound',
      selectedVariantId: null,
      currentResourcePoints: 3,
      hoursSinceLastFed: 12.333333333333334,
      overlayExhaustionLevel: 10,
      activeEnvironmentalTags: ['salt_ground'],
      activeRoundSuppressions: [{ tag: 'regeneration', expiresAtTurnStartOfCombatantId: 'c1' }],
      sanctuaryLocations: [
        { name: 'Hollow Reaches grove', plane: 'plane_of_shadow' },
        { name: 'Cellar', plane: 'material' }
      ],
      level: 20
    })
    expect(slugTag('  Direct Sunlight! ')).toBe('direct_sunlight')
  })
})

describe('exhaustion clock', () => {
  const clock = (over: Partial<ExhaustionClock> = {}): ExhaustionClock => ({ ...def().exhaustionClock!, ...over })
  const state = (over: Partial<CharacterOverlayState> = {}): CharacterOverlayState => ({ ...newOverlayState({ id: 'thornbound' }), ...over })
  const hours = (h: number) => h * 60

  it('adds a level after the grace period, then one per step, up to the last level', () => {
    const c = clock()
    let s = state()
    let r = stepOverlayClock(c, s, hours(47))
    expect(r.state).toMatchObject({ hoursSinceLastFed: 47, overlayExhaustionLevel: 0 })
    expect(r.events).toEqual([])
    expect(clockStatus(c, r.state)).toMatchObject({ stage: 'none', hoursToNextLevel: 1 })
    r = stepOverlayClock(c, r.state, hours(1))
    expect(r.state.overlayExhaustionLevel).toBe(1)
    expect(r.events).toEqual([{ kind: 'level', from: 0, to: 1 }])
    expect(clockStatus(c, r.state)).toMatchObject({ stage: 'exhausted', hoursToNextLevel: 24, suppressedTags: ['regeneration'] })
    // Three days at once: levels 2, 3 and 4 (the last), stasis.
    r = stepOverlayClock(c, r.state, hours(72))
    expect(r.state).toMatchObject({ overlayExhaustionLevel: 4, hoursSinceLastFed: 120 })
    expect(r.events).toEqual([{ kind: 'level', from: 1, to: 4 }, { kind: 'stasis' }])
    expect(clockStatus(c, r.state)).toMatchObject({ stage: 'stasis', hoursToNextLevel: null, hoursToFatal: null })
    expect(clockStatus(c, r.state).suppressedTags).toEqual(['regeneration', 'resource_tiers', 'thorn_lash'])
    s = r.state
    // Feeding resets the hours but keeps the levels (the pack's clear rule says what removes them).
    s = { ...s, hoursSinceLastFed: 0 }
    expect(stepOverlayClock(c, s, hours(10)).state.overlayExhaustionLevel).toBe(4)
    expect(withExhaustionLevel(c, s, 2).overlayExhaustionLevel).toBe(2)
    expect(withExhaustionLevel(c, s, 9).overlayExhaustionLevel).toBe(4)
  })

  it('soul consumption counts down at the last level, then turns fatal', () => {
    const c = clock({ maxLevelOutcome: { type: 'soul_consumption', graceHoursBeforeFatal: 24, recoveryRequirement: 'Rest a night in the Thornwild' } })
    // 48 h grace + 3 × 24 h steps reaches level 4 at 120 h; run to 130 h.
    let r = stepOverlayClock(c, state(), hours(130))
    expect(r.state).toMatchObject({ overlayExhaustionLevel: 4, hoursAtMaxLevel: 10 })
    expect(r.events).toEqual([{ kind: 'level', from: 0, to: 4 }, { kind: 'dying', hoursToFatal: 14 }])
    expect(clockStatus(c, r.state)).toMatchObject({ stage: 'dying', hoursToFatal: 14 })
    r = stepOverlayClock(c, r.state, hours(13))
    expect(r.events).toEqual([])
    r = stepOverlayClock(c, r.state, hours(2))
    expect(r.events).toEqual([{ kind: 'fatal' }])
    expect(clockStatus(c, r.state)).toMatchObject({ stage: 'fatal', hoursToFatal: 0 })
    // Recovering (a level lower) clears the countdown.
    const back = withExhaustionLevel(c, r.state, 3)
    expect(back.hoursAtMaxLevel).toBeUndefined()
    expect(clockStatus(c, back).stage).toBe('exhausted')
  })

  it('soul consumption without a grace period is fatal at the last level', () => {
    const c = clock({ maxLevelOutcome: { type: 'soul_consumption' } })
    const r = stepOverlayClock(c, state({ overlayExhaustionLevel: 3, hoursSinceLastFed: 119 }), hours(1))
    expect(r.events).toEqual([{ kind: 'level', from: 3, to: 4 }, { kind: 'fatal' }])
  })

  it('without a clock only the hours grow', () => {
    expect(stepOverlayClock(undefined, state(), 90)).toEqual({ state: state({ hoursSinceLastFed: 1.5 }), events: [] })
    expect(stepOverlayClock(clock(), state(), 0).events).toEqual([])
  })
})

describe('overlay view', () => {
  const view = (level: number, over: Partial<CharacterOverlayState> = {}) =>
    overlayView(def(), { ...newOverlayState({ id: 'thornbound' }), ...over }, { abilities: ABILITIES, level })

  it('gives levels 1 to L at once (instant on-ramp)', () => {
    const v1 = view(1)
    expect(v1.features.map((f) => f.feature.id)).toEqual(['thorn_skin'])
    expect(v1.next).toEqual({ level: 2, title: 'Level 2' })
    const v4 = view(4)
    expect(v4.features.map((f) => f.feature.id)).toEqual(['thorn_skin', 'thorn_lash'])
    expect(v4.healing).toEqual({ value: '2', tag: 'regeneration', suppressed: false })
    expect(v4.dr).toBeNull()
    const v8 = view(8)
    expect(v8.dr).toEqual({ value: 3, bypass: 'slashing', suppressed: false })
    expect(v8.traits).toContain("Can't be prone")
  })

  it('applies ability bonuses and locks, and unlocks substitutions', () => {
    const v1 = view(1)
    expect(v1.abilities).toMatchObject({ con: 13, dex: 12 })
    expect(v1.abilityChanges).toEqual([
      { ability: 'DEX', base: 14, value: 12, locked: true, capped: false },
      { ability: 'CON', base: 12, value: 13, locked: false, capped: false }
    ])
    expect(v1.substitutions).toBeNull()
    expect(v1.substitutionsAt).toBe(4)
    expect(hpAbility(v1)).toBe('con')
    const v4 = view(4)
    expect(v4.substitutions).toEqual({ hp: 'WIS', concentration: 'WIS', conSave: undefined })
    expect(hpAbility(v4)).toBe('wis')
    expect(conSaveAbility(v4, true)).toBe('wis')
    expect(conSaveAbility(v4)).toBe('con')
    expect(view(12).abilities.wis).toBe(18)
  })

  it('natural armor is base + the full DEX modifier when it beats the armor', () => {
    const v = view(1)
    expect(v.naturalArmor).toEqual({ base: 12, ac: 13, suppressed: false })
    expect(overlayArmorClass(v, 11)).toBe(13)
    expect(overlayArmorClass(v, 11, 2)).toBe(15)
    expect(overlayArmorClass(v, 16)).toBe(16)
  })

  it('works out the save DC from the formula', () => {
    // 8 + proficiency (+2 at level 4) + WIS modifier (+3).
    expect(view(4).saveDc).toBe(13)
    expect(view(12).saveDc).toBe(8 + 4 + 4)
  })

  it('asks for a variant at the fork; the variant adds milestones and resource cap', () => {
    const v9 = view(9)
    expect(v9.needsVariant).toBe(true)
    expect(v9.resource?.cap).toBe(6)
    const w = view(12, { selectedVariantId: 'bramble_warden', currentResourcePoints: 5 })
    expect(w.needsVariant).toBe(false)
    expect(w.milestones.map((m) => m.title)).toEqual(['Hedge wall', 'Thick bark'])
    // 6 at level 8 + 1 per level above 8 = 10 (its maximum).
    expect(w.resource?.cap).toBe(10)
    expect(resourceCap(def(), 20, w.variant)).toBe(10)
    expect(resourceCap(def(), 12, def().variants[1]!)).toBe(14)
    // The greater lash replaces the lash.
    expect(w.features.map((f) => f.feature.id)).toEqual(['thorn_skin', 'deep_roots', 'thorn_lash_2', 'hedge_wall', 'thick_bark'])
    expect(w.features.find((f) => f.feature.id === 'hedge_wall')?.usesText).toBe('4 / long rest')
    expect(w.resource?.tier?.id).toBe('in_bloom')
    expect(w.totals.ac).toBe(2)
    expect(w.traits).toEqual(["Can't be prone", 'Resistance to piercing', 'Advantage on saves against being moved'])
    expect(overlaySummary(w)).toBe('Thornbound 12 · Bramble warden · Sap 5/10 (In bloom)')
    // A variant chosen early does nothing before the fork.
    expect(view(8, { selectedVariantId: 'bramble_warden' }).variant).toBeNull()
  })

  it('tiers unlock by level and need the points', () => {
    expect(activeTier(def(), 1, 20)).toBeNull()
    expect(activeTier(def(), 3, 20)?.id).toBe('budding')
    expect(activeTier(def(), 6, 5)?.id).toBe('budding')
    expect(activeTier(def(), 6, 8)?.id).toBe('in_bloom')
    expect(view(5, { currentResourcePoints: 2 }).totals.walk).toBe(5)
  })

  it('the clock, exposure and round suppressions switch features off', () => {
    const tired = view(12, { overlayExhaustionLevel: 3, currentResourcePoints: 5 })
    expect(tired.suppressed.map((s) => s.tag)).toEqual(['regeneration', 'resource_tiers', 'thorn_lash'])
    expect(tired.suppressed[0]).toEqual({ tag: 'regeneration', by: 'Wilting level 1+' })
    expect(tired.healing?.suppressed).toBe(true)
    expect(tired.resource?.tierSuppressed).toBe(true)
    expect(tired.totals.ac).toBe(0)
    expect(tired.features.find((f) => f.feature.id === 'thorn_lash_2')?.suppressed).toBe(true)

    const salted = view(4, { activeEnvironmentalTags: ['salt_ground', 'thornwild'] })
    expect(salted.weaknesses[0]).toMatchObject({ exposed: true, damage: { formula: '1d4', damageType: 'necrotic' }, planeNotes: ['In the Thornwild salt loses its bite.'] })
    expect(salted.suppressed).toEqual([{ tag: 'regeneration', by: 'Salted ground' }])
    expect(salted.knownTags).toEqual(['salt_ground', 'thornwild', 'fire_hit'])

    const burnt = view(4, { activeRoundSuppressions: [{ tag: 'regeneration', expiresAtTurnStartOfCombatantId: 'me' }] })
    expect(burnt.healing?.suppressed).toBe(true)
  })
})

describe('overlays in combat', () => {
  const d = def()
  const rng = () => 0.999
  const at = (level: number, over: Partial<CharacterOverlayState> = {}) => overlayView(d, { ...newOverlayState(d), ...over }, { abilities: ABILITIES, level })

  it('regenerates at the start of the turn unless switched off or at 0 HP', () => {
    expect(turnStartEffects(at(4), { current: 10, max: 20 }, rng).heal).toEqual({ amount: 2, tag: 'regeneration' })
    expect(turnStartEffects(at(4), { current: 19, max: 20 }, rng).heal).toEqual({ amount: 1, tag: 'regeneration' })
    expect(turnStartEffects(at(4), { current: 0, max: 20 }, rng).heal).toBeNull()
    expect(turnStartEffects(at(4), { current: 20, max: 20 }, rng).heal).toBeNull()
    const off = turnStartEffects(at(4, { overlayExhaustionLevel: 1 }), { current: 10, max: 20 }, rng)
    expect(off.heal).toBeNull()
    expect(off.healBlocked).toBe('Regeneration is off (Wilting level 1+)')
  })

  it('exposure weaknesses deal their damage by level at the start of the turn', () => {
    const fx = turnStartEffects(at(10, { activeEnvironmentalTags: ['salt_ground'] }), { current: 10, max: 20 }, rng)
    expect(fx.damage).toEqual([{ weakness: 'Salted ground', amount: 8, damageType: 'necrotic' }])
  })

  it('a hit by a trigger switches tags off until the bearer’s next turn', () => {
    const s = newOverlayState(d)
    const hit = triggerWeakness(d, s, 'fire', 'troll-1', 4)
    expect(hit.state.activeRoundSuppressions).toEqual([{ tag: 'regeneration', expiresAtTurnStartOfCombatantId: 'troll-1' }])
    // Hit again: still one entry.
    expect(triggerWeakness(d, hit.state, 'fire', 'troll-1', 4).state.activeRoundSuppressions).toHaveLength(1)
    // The turn starts: no regeneration this turn, then the suppression ends.
    const v = overlayView(d, hit.state, { abilities: ABILITIES, level: 4 })
    expect(turnStartEffects(v, { current: 5, max: 20 }, rng).heal).toBeNull()
    expect(expireSuppressions(hit.state, 'troll-1').activeRoundSuppressions).toEqual([])
    expect(expireSuppressions(hit.state, 'someone-else')).toBe(hit.state)
    // Exposure weaknesses toggle their tag and give damage when they start.
    const salted = triggerWeakness(d, s, 'salt', 'troll-1', 4)
    expect(salted.state.activeEnvironmentalTags).toEqual(['salt_ground'])
    expect(salted.damage).toEqual({ formula: '1d4', damageType: 'necrotic' })
    expect(triggerWeakness(d, salted.state, 'salt', 'troll-1', 4).state.activeEnvironmentalTags).toEqual([])
  })

  it('rolls pack formulas and the restraint roll', () => {
    expect(rollOverlayFormula('2d6+1', rng)).toBe(13)
    expect(rollOverlayFormula('5')).toBe(5)
    expect(rollOverlayFormula('half the damage taken')).toBeNull()
    expect(restraintResult(5, { failMax: 5, passMin: 6 })).toBe('fail')
    expect(restraintResult(6, { failMax: 5, passMin: 6 })).toBe('pass')
    expect(restraintResult(7, { failMax: 5, passMin: 9 })).toBe('neither')
  })
})

/* ------------------------------- storage ------------------------------- */

const opened: Database.Database[] = []
const dirs: string[] = []
afterEach(() => {
  for (const s of opened.splice(0)) s.close()
  for (const d of dirs.splice(0)) fs.rmSync(d, { recursive: true, force: true })
})
function world(name = 'Valdorn'): WorldDb {
  const sqlite = new Database(':memory:')
  sqlite.pragma('foreign_keys = ON')
  runMigrations(sqlite)
  opened.push(sqlite)
  const db = drizzle(sqlite, { schema })
  repo.ensureWorldRow(db, name)
  return db
}

describe('overlay storage', () => {
  it('saves packs by their id, replaces on re-import and refuses bad definitions', () => {
    const db = world()
    const first = repo.saveSpeciesOverlay(db, example())
    expect(first.replaced).toBe(false)
    expect(first.overlay).toMatchObject({ key: 'thornbound', name: 'Thornbound' })
    const again = repo.saveSpeciesOverlay(db, { ...example(), name: 'Thornbound (v2)' })
    expect(again).toMatchObject({ replaced: true, overlay: { id: first.overlay.id, name: 'Thornbound (v2)' } })
    expect(repo.listSpeciesOverlays(db)).toHaveLength(1)
    expect(() => repo.saveSpeciesOverlay(db, { ...example(), forkLevel: 0 })).toThrow(/forkLevel: must be at least 1/)
  })

  it('renaming an overlay id moves its characters, creatures and monsters along', () => {
    const db = world()
    const c = repo.createCampaign(db, { name: 'Test' }).id
    const o = repo.saveSpeciesOverlay(db, example()).overlay
    const pc = repo.createCharacter(db, c, { name: 'Mira', level: 5, overlay: { ...newOverlayState(o.definition), currentResourcePoints: 3 } })
    expect(pc.overlay).toMatchObject({ overlayId: 'thornbound', currentResourcePoints: 3 })
    const npc = repo.createCreature(db, { kind: 'npc', name: 'Briar hag', overlay: newOverlayState(o.definition, 11) })
    expect(npc.overlay?.level).toBe(11)
    const enc = repo.createEncounter(db, c, { name: 'Grove' })
    repo.updateEncounter(db, enc.id, { combatants: [{ id: 'x', kind: 'creature', refId: npc.id, name: 'Briar hag', overlay: newOverlayState(o.definition, 11) } as never] })
    repo.updateSpeciesOverlay(db, o.id, { ...example(), id: 'briarbound' })
    expect(repo.getCharacter(db, pc.id)!.overlay?.overlayId).toBe('briarbound')
    expect(repo.getCreature(db, npc.id)!.overlay?.overlayId).toBe('briarbound')
    expect(repo.listEncounters(db, c)[0]!.combatants[0]!.overlay?.overlayId).toBe('briarbound')
    repo.saveSpeciesOverlay(db, example())
    expect(() => repo.updateSpeciesOverlay(db, o.id, example())).toThrow(/already uses the id “thornbound”/)
    // Deleting the overlay keeps the character's state, so a re-import brings it back.
    repo.deleteSpeciesOverlay(db, o.id)
    expect(repo.getCharacter(db, pc.id)!.overlay?.overlayId).toBe('briarbound')
  })

  it('the game clock runs the exhaustion clock of the party', () => {
    const db = world()
    const c = repo.createCampaign(db, { name: 'Test' }).id
    repo.saveSpeciesOverlay(db, example())
    const pc = repo.createCharacter(db, c, { name: 'Mira', overlay: { ...newOverlayState({ id: 'thornbound' }), hoursSinceLastFed: 40 } })
    repo.createCharacter(db, c, { name: 'Plain' })
    repo.createCharacter(db, c, { name: 'Lost pack', overlay: newOverlayState({ id: 'missing' }) })
    const r = repo.tickOverlayClocks(db, c, 0, 10 * 60)
    expect(r.characters.map((x) => x.name)).toEqual(['Mira'])
    expect(r.overlayEvents).toEqual([{ characterId: pc.id, name: 'Mira', text: 'Mira: Wilting reaches level 1', serious: false }])
    expect(repo.getCharacter(db, pc.id)!.overlay).toMatchObject({ hoursSinceLastFed: 50, overlayExhaustionLevel: 1 })
    expect(repo.tickOverlayClocks(db, c, 100, 50)).toEqual({ characters: [], overlayEvents: [] })
  })

  it('the past view steps the clock; older snapshots restore without an overlay', () => {
    const db = world()
    const c = repo.createCampaign(db, { name: 'Test' }).id
    repo.saveSpeciesOverlay(db, example())
    const pc = repo.createCharacter(db, c, { name: 'Mira', overlay: newOverlayState({ id: 'thornbound' }) })
    timeline.recordCheckpoint(db, c, 0)
    const past = timeline.snapshotAt(db, c, 50 * 60)!
    expect((past.snapshot.characters[0] as CharacterRecord).overlay).toMatchObject({ hoursSinceLastFed: 50, overlayExhaustionLevel: 1 })
    const snap = timeline.captureSnapshot(db, c)
    const old = JSON.parse(JSON.stringify(snap)) as typeof snap
    for (const x of old.characters) delete (x as Partial<CharacterRecord>).overlay
    timeline.restoreSnapshot(db, c, old)
    expect(repo.getCharacter(db, pc.id)!.overlay).toBeNull()
  })

  it('campaign files carry the overlays their characters use', () => {
    const src = world('Valdorn')
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'rf-ov-'))
    dirs.push(dir)
    for (const f of ['maps', 'tokens', 'handouts']) fs.mkdirSync(path.join(dir, f))
    const c = repo.createCampaign(src, { name: 'Briars' }).id
    repo.saveSpeciesOverlay(src, example())
    repo.saveSpeciesOverlay(src, { ...example(), id: 'unused', name: 'Unused' })
    repo.createCharacter(src, c, { name: 'Mira', overlay: newOverlayState({ id: 'thornbound' }) })
    const pkg = buildCampaignPackage(src, dir, c)
    expect(pkg.world.overlays.map((o) => o.key)).toEqual(['thornbound'])
    expect(buildCampaignPackage(src, dir, c, { wholeWorld: true }).world.overlays).toHaveLength(2)
    const file = path.join(dir, 'briars.rfcampaign')
    writeCampaignFile(pkg, file, dir)
    const dest = world('Hollow Reaches')
    const destDir = fs.mkdtempSync(path.join(os.tmpdir(), 'rf-ov-'))
    dirs.push(destDir)
    const imported = importCampaignPackage(dest, destDir, readCampaignFile(file))
    expect(repo.listSpeciesOverlays(dest).map((o) => o.key)).toEqual(['thornbound'])
    expect(repo.listCharacters(dest, imported.id)[0]!.overlay?.overlayId).toBe('thornbound')
    // A world with its own overlay of that id keeps it.
    const own = world('Lattice')
    repo.saveSpeciesOverlay(own, { ...example(), name: 'Our Thornbound' })
    const ownDir = fs.mkdtempSync(path.join(os.tmpdir(), 'rf-ov-'))
    dirs.push(ownDir)
    importCampaignPackage(own, ownDir, readCampaignFile(file))
    expect(repo.listSpeciesOverlays(own).map((o) => o.name)).toEqual(['Our Thornbound'])
  })
})

describe('migration 0015', () => {
  it('adds the overlay table and columns to an existing world', () => {
    const old = new Database(':memory:')
    opened.push(old)
    old.pragma('foreign_keys = ON')
    const all = bundledMigrations()
    runMigrations(old, all.slice(0, 15))
    old.prepare(`INSERT INTO worlds (id, name) VALUES ('w', 'W')`).run()
    old.prepare(`INSERT INTO campaigns (id, world_id, name) VALUES ('c', 'w', 'Old')`).run()
    old.prepare(`INSERT INTO characters (id, campaign_id, name, abilities, conditions) VALUES ('p', 'c', 'Mira', '{"str":10,"dex":10,"con":10,"int":10,"wis":10,"cha":10}', '[]')`).run()
    old.prepare(`INSERT INTO creatures (id, world_id, kind, name, roleplay, tags) VALUES ('n', 'w', 'npc', 'Hag', '{}', '[]')`).run()
    expect(runMigrations(old, all)).toEqual(['0015_phase17_species_overlays', '0016_phase18_gathering', '0017_phase19_world_calendar', '0018_phase20_crafting', '0019_map_layers', '0020_marker_versions', '0021_map_floors', '0022_map_media', '0023_wall_vision'])
    const db = drizzle(old, { schema })
    expect(repo.getCharacter(db, 'p')!.overlay).toBeNull()
    expect(repo.getCreature(db, 'n')!.overlay).toBeNull()
    expect(repo.listSpeciesOverlays(db)).toEqual([])
  })
})

describe('importing overlays', () => {
  const existing = () => ({ wiki: new Set<string>(), creature: new Set<string>(), quest: new Set<string>(), table: new Set<string>(), map: new Set<string>() })

  it('reads an overlay file, a list or a bundle with overlays as a bundle', () => {
    expect(normalizeBundle(example()).bundle.overlays.map((o) => o.id)).toEqual(['thornbound'])
    expect(normalizeBundle([example(), { ...example(), id: 'briarbound', name: 'Briarbound' }]).bundle.overlays).toHaveLength(2)
    const res = normalizeBundle({
      format: 'realmforge',
      name: 'Grove',
      overlays: [example(), { ...example(), id: 'bad', name: 'Bad', forkLevel: 0 }],
      creatures: [{ name: 'Briar hag', kind: 'npc', overlay: { id: 'thornbound', level: 11, variant: 'bramble_warden', resourcePoints: 4 } }],
      characters: [{ name: 'Mira', classes: 'Druid 5', overlay: 'Thornbound' }]
    })
    expect(res.bundle.overlays.map((o) => o.id)).toEqual(['thornbound'])
    expect(res.warnings.some((w) => /^Skipped: Bad › forkLevel: must be at least 1/.test(w))).toBe(true)
    expect(res.bundle.creatures[0]!.overlay).toMatchObject({ overlayId: 'thornbound', level: 11, selectedVariantId: 'bramble_warden', currentResourcePoints: 4 })
    expect(res.bundle.characters[0]!.overlay).toMatchObject({ overlayId: 'thornbound', currentResourcePoints: 0 })
    expect(res.bundle.characters[0]!.overlay!.level).toBeUndefined()
    // Ordinary bundles and merged chunks keep working.
    expect(normalizeBundle({ creatures: [{ name: 'Wolf' }] }).bundle.overlays).toEqual([])
    const merged = mergeBundles('x', [res.bundle, { ...emptyBundle(), overlays: [def()] }])
    expect(merged.overlays).toHaveLength(1)
  })

  it('reads .overlay.json files alone and in a folder', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'rf-ovimp-'))
    dirs.push(dir)
    fs.writeFileSync(path.join(dir, 'thornbound.overlay.json'), '\uFEFF' + JSON.stringify(EXAMPLE))
    fs.mkdirSync(path.join(dir, 'Overlays'))
    fs.writeFileSync(path.join(dir, 'Overlays', 'pack.overlay.json'), JSON.stringify({ overlays: [example(), { ...example(), name: 'Broken', category: 'nope' }] }))
    const one = readImportFile(path.join(dir, 'thornbound.overlay.json'))
    expect(one.kind).toBe('bundle')
    if (one.kind !== 'bundle') return
    expect(one.bundle.name).toBe('Thornbound')
    expect(one.bundle.overlays.map((o) => o.name)).toEqual(['Thornbound'])
    expect(one.warnings[0]).toMatch(/species adjustment overlays/)
    const scan = scanImportFolder(dir)
    const files = scan.files.filter((f) => f.type === 'json')
    expect(files.map((f) => f.path)).toEqual(['Overlays/pack.overlay.json', 'thornbound.overlay.json'])
    const pack = readFolderFile(dir, files[0]!)
    expect(pack.kind === 'bundle' && pack.bundle.overlays.length).toBe(1)
    expect(pack.kind === 'bundle' && pack.warnings.some((w) => /Broken › category/.test(w))).toBe(true)
  })

  it('reviews overlays as their own rows and keeps NPC overlays', () => {
    const { bundle } = normalizeBundle({ overlays: [example()], creatures: [{ name: 'Briar hag', kind: 'npc', overlay: { id: 'thornbound', level: 9 } }] })
    const rows = toReview(bundle, [], { ...existing(), overlay: new Map([['thornbound', 'Our Thornbound']]) })
    const row = rows.find((r) => r.kind === 'overlay')!
    expect(row).toMatchObject({ name: 'Thornbound', include: true, updates: 'Our Thornbound' })
    expect(reviewSummary(row)).toContain('fork at level 9')
    const hag = rows.find((r) => r.kind === 'npc')!
    expect(reviewSummary(hag)).toBe('')
    const out = fromReview(rows.map((r) => (r.kind === 'overlay' ? { ...r, name: 'Thornbound (edited)', text: 'New lore.' } : r)), 'x')
    expect(out.overlays[0]).toMatchObject({ id: 'thornbound', name: 'Thornbound (edited)', loreSummary: 'New lore.' })
    expect(out.creatures[0]!.overlay).toMatchObject({ overlayId: 'thornbound', level: 9 })
    // What the renderer sends is checked again in Main.
    expect(normalizeBundle(JSON.parse(JSON.stringify(out))).bundle.overlays).toHaveLength(1)
  })

  it('applying a bundle saves overlays first and gives them to NPCs and characters', () => {
    const db = world()
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'rf-ovapp-'))
    dirs.push(dir)
    const c = repo.createCampaign(db, { name: 'Test' }).id
    repo.saveSpeciesOverlay(db, { ...example(), name: 'Old Thornbound' })
    const { bundle } = normalizeBundle({
      overlays: [example()],
      creatures: [{ name: 'Briar hag', kind: 'npc', overlay: { id: 'thornbound', level: 11 } }, { name: 'Ghost', kind: 'npc', overlay: 'not_here' }],
      characters: [{ name: 'Mira', classes: 'Druid 5', overlay: 'thornbound' }]
    })
    const res = applyBundle(db, dir, c, bundle)
    expect(res.counts.overlays).toBe(1)
    expect(res.warnings).toEqual([
      'The overlay “Thornbound” (thornbound) replaced the world\'s overlay with the same id; characters using it keep their state.',
      "Ghost uses the overlay “not_here”, which isn't in this world yet: import its pack and it applies."
    ])
    expect(repo.listSpeciesOverlays(db).map((o) => o.name)).toEqual(['Thornbound'])
    expect(repo.listCreatures(db).find((x) => x.name === 'Briar hag')!.overlay).toMatchObject({ overlayId: 'thornbound', level: 11 })
    expect(repo.listCharacters(db, c)[0]!.overlay).toMatchObject({ overlayId: 'thornbound' })
  })

  it('a character’s automatic AC uses the overlay’s natural armor and modifiers', () => {
    const d = def()
    const sheet = emptySheet()
    sheet.armor = { ...sheet.armor, auto: true, kind: 'none' }
    const pc = { abilities: ABILITIES, sheet, level: 1, overlay: null as CharacterOverlayState | null }
    expect(characterArmorClass(pc, '5.5e', noRules(), d)).toBe(12)
    // The pack locks DEX at 12: natural armor 12 + DEX +1 = 13 beats 10 + DEX (also with the locked score).
    expect(characterArmorClass({ ...pc, overlay: newOverlayState(d) }, '5.5e', noRules(), d)).toBe(13)
    // Without the pack the overlay does nothing.
    expect(characterArmorClass({ ...pc, overlay: newOverlayState(d) }, '5.5e', noRules(), null)).toBe(12)
  })

  it('the armor section explains the overlay’s part of the AC', () => {
    const d = def()
    const sheet = emptySheet()
    const pc = { abilities: ABILITIES, sheet, level: 1 }
    const plain = overlayArmorBreakdown(pc, '5.5e', noRules(), null)
    expect(plain).toMatchObject({ ac: 12, note: null })
    const view = overlayView(d, newOverlayState(d), { abilities: ABILITIES, level: 1 })
    const withOverlay = overlayArmorBreakdown(pc, '5.5e', noRules(), view)
    // The armor itself uses the locked DEX 12 (10 + 1), natural armor 12 + DEX +1 wins.
    expect(withOverlay.base.ac).toBe(11)
    expect(withOverlay).toMatchObject({ ac: 13, note: 'Thornbound: natural armor 13' })
    expect(withOverlay.ac).toBe(characterArmorClass({ ...pc, overlay: newOverlayState(d) }, '5.5e', noRules(), d))
    const shielded = overlayArmorBreakdown({ ...pc, sheet: { ...sheet, armor: { ...sheet.armor, shield: 2 } } }, '5.5e', noRules(), view)
    expect(shielded).toMatchObject({ ac: 15, note: 'Thornbound: natural armor 13 + shield 2' })
  })

  it('saving throws use the overlay’s scores, CON substitute and save bonuses', () => {
    const d = def()
    const sheet = { ...emptySheet(), saveProf: ['wis' as const] }
    const pc = { abilities: ABILITIES, sheet, level: 5 }
    const save = (lines: { key: string; value: number }[], k: string) => lines.find((l) => l.key === k)!.value
    expect(save(characterSaves(pc, '5.5e', noRules(), null), 'dex')).toBe(2)
    const view = overlayView(d, newOverlayState(d), { abilities: ABILITIES, level: 5 })
    const saves = characterSaves(pc, '5.5e', noRules(), view)
    expect(save(saves, 'dex')).toBe(1) // locked at 12
    expect(save(saves, 'con')).toBe(1) // 12 + 1 from level 1
    expect(save(saves, 'wis')).toBe(6) // proficient: +3 +3
    // A pack with a CON-save substitute and save bonuses.
    const d2 = structuredClone(d)
    d2.abilityRules!.substitutions = { ...d2.abilityRules!.substitutions!, conSaveAbility: 'WIS' }
    d2.baseProgression[0]!.features.push({ id: 'hardy', name: 'Hardy', description: '', tags: [], modifiers: [{ type: 'save', ability: 'all', value: 1 }, { type: 'save', ability: 'DEX', value: 2 }] })
    const v2 = overlayView(d2, newOverlayState(d2), { abilities: ABILITIES, level: 5 })
    const s2 = characterSaves(pc, '5.5e', noRules(), v2)
    expect(save(s2, 'con')).toBe(3 + 1) // WIS +3, all +1
    expect(save(s2, 'dex')).toBe(1 + 1 + 2)
    // 3.5e: Fort uses the substitute, Ref the locked DEX.
    const s35 = characterSaves(pc, '3.5e', noRules(), v2)
    expect(save(s35, 'fort')).toBe(3 + 1)
    expect(save(s35, 'ref')).toBe(1 + 1 + 2)
  })
})
