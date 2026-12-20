import fs from 'node:fs'
import path from 'node:path'
import Ajv2020 from 'ajv/dist/2020'
import Database from 'better-sqlite3'
import { drizzle } from 'drizzle-orm/better-sqlite3'
import { afterEach, describe, expect, it } from 'vitest'
import type { WorldDb } from '../src/main/db/client'
import { runMigrations } from '../src/main/db/migrate'
import * as repo from '../src/main/db/repo'
import * as schema from '../src/main/db/schema'
import * as timeline from '../src/main/db/timeline'
import {
  abilityChoiceBonuses,
  abilityRefLabel,
  activeTier,
  choiceTotals,
  gainResource,
  multiplyDice,
  overflowResult,
  overlayView,
  poolTimeStep,
  resolveAbilityRef,
  resourceCap,
  scalingDieAt,
  tierStart,
  turnStartEffects
} from '../src/renderer/lib/speciesOverlays'
import type { CharacterRecord } from '../src/shared/domain'
import { normalizeBundle } from '../src/shared/importBundle'
import {
  addPoolPoints,
  humanizeId,
  newOverlayState,
  normalizeOverlayState,
  stepPoolTime,
  validateOverlay,
  type CharacterOverlayState,
  type SpeciesOverlayDefinition
} from '../src/shared/speciesOverlay'

const root = path.join(__dirname, '..')
const SCHEMA = JSON.parse(fs.readFileSync(path.join(root, 'schemas', 'realmforge_species_overlay_v1.schema.json'), 'utf8')) as object
const EXAMPLE = JSON.parse(fs.readFileSync(path.join(root, 'docs', 'examples', 'kettlesoul.overlay.json'), 'utf8')) as Record<string, unknown>
const schemaValid = new Ajv2020({ allErrors: true, strict: true }).compile(SCHEMA)
const example = (): Record<string, any> => structuredClone(EXAMPLE)
const def = (raw: Record<string, unknown> = example()): SpeciesOverlayDefinition => {
  const r = validateOverlay(raw)
  if (!r.overlay) throw new Error(r.errors.join('\n'))
  return r.overlay
}
const ABILITIES = { str: 10, dex: 12, con: 16, int: 10, wis: 14, cha: 8 }
const SPLIT = { mode: 'split' as const, primaryAbility: 'CON' as const, secondaryAbility: 'WIS' as const }
const state = (p: Partial<CharacterOverlayState> = {}): CharacterOverlayState => ({ ...newOverlayState({ id: 'kettlesoul' }), ...p })
const view = (p: Partial<CharacterOverlayState>, level: number, d = def()) => overlayView(d, state(p), { abilities: ABILITIES, level })
/** Dice that always roll their highest face. */
const high = () => 0.999999

describe('overlay format: pools, dice, choice names and short features', () => {
  it('the example passes the schema and the app without a warning', () => {
    expect(schemaValid(EXAMPLE), JSON.stringify(schemaValid.errors)).toBe(true)
    const r = validateOverlay(EXAMPLE)
    expect(r.errors).toEqual([])
    expect(r.warnings).toEqual([])
    expect(r.overlay).toMatchObject({ id: 'kettlesoul', version: 2, scalingDice: [{ id: 'steam_die' }] })
  })

  it('refuses what the schema refuses', () => {
    const cases: [string, (o: Record<string, any>) => void][] = [
      ['tier without a start', (o) => delete o.resourcePool.tiers[0].minFraction],
      ['fraction above 1', (o) => (o.resourcePool.tiers[0].minFraction = 1.5)],
      ['capacity pick', (o) => (o.resourcePool.capacity.pick = 'worst')],
      ['capacity ability', (o) => (o.resourcePool.capacity.abilities = ['LUCK'])],
      ['self damage', (o) => (o.resourcePool.overflow.selfDamage = 'double')],
      ['overflow without a name', (o) => delete o.resourcePool.overflow.name],
      ['self save ability', (o) => (o.resourcePool.overflow.selfSave.ability = 'CHOICE_PRIMARY')],
      ['gain hours', (o) => (o.resourcePool.gain.everyHours = 0)],
      ['pool without a name', (o) => delete o.resourcePool.name],
      ['ability bonus name', (o) => (o.baseProgression[1].abilityBonuses = { CHOICE_THIRD: 1 })],
      ['fallback is a choice', (o) => (o.saveDcFormula.fallbackAbility = 'CHOICE_PRIMARY')],
      ['save DC ability', (o) => (o.saveDcFormula.ability = 'BEST')],
      ['feature id', (o) => (o.baseProgression[0].features[0] = 'Warm Hands')],
      ['feature type', (o) => (o.baseProgression[0].features[0] = 7)],
      ['milestone level 0', (o) => (o.variants[0].milestones[0].level = 0)],
      ['die level', (o) => (o.scalingDice[0].byLevel = { '21': '1d6' })],
      ['die without a name', (o) => delete o.scalingDice[0].name],
      ['version', (o) => (o.version = 'two')]
    ]
    for (const [label, mutate] of cases) {
      const o = example()
      mutate(o)
      expect(schemaValid(o), `${label}: schema`).toBe(false)
      const r = validateOverlay(o)
      expect(r.overlay, `${label}: app`).toBeNull()
      expect(r.errors.length, label).toBeGreaterThan(0)
    }
  })

  it('accepts what the schema accepts: milestones at any level, a pool with only a name, short features', () => {
    const o = example()
    o.variants[0].milestones[0].level = 4
    o.resourcePool = { id: 'heat', name: 'Heat' }
    delete o.scalingDice
    expect(schemaValid(o), JSON.stringify(schemaValid.errors)).toBe(true)
    const r = validateOverlay(o)
    expect(r.overlay?.resourcePool).toEqual({ id: 'heat', name: 'Heat' })
    expect(r.overlay?.variants[0]!.milestones[0]!.level).toBe(4)
    expect(r.warnings.join('\n')).toMatch(/comes before the fork at level 11/)
    expect(r.overlay?.baseProgression[0]!.features[0]).toEqual({ id: 'warm_hands', name: 'Warm hands', description: '' })
    expect(humanizeId('steam-burst_2')).toBe('Steam burst 2')
  })

  it('warns about parts that cannot work', () => {
    const o = example()
    delete o.abilityChoice
    o.resourcePool.baseCapsByLevel = { '1': 3 }
    o.resourcePool.overflow.diePerPoint = 'missing_die'
    const r = validateOverlay(o)
    expect(r.overlay).not.toBeNull()
    const w = r.warnings.join('\n')
    expect(w).toMatch(/need an abilityChoice/)
    expect(w).toMatch(/missing_die/)
    expect(w).toMatch(/capacity/)
  })

  it('reads the new state fields and drops bad ones', () => {
    const s = normalizeOverlayState({ overlayId: 'kettlesoul', resourceHours: 2.5, resourceAbility: 'wis' })
    expect(s).toMatchObject({ resourceHours: 2.5, resourceAbility: 'WIS' })
    const bad = normalizeOverlayState({ overlayId: 'kettlesoul', resourceHours: -4, resourceAbility: 'LUCK' })
    expect(bad?.resourceHours ?? 0).toBe(0)
    expect(bad?.resourceAbility ?? null).toBeNull()
  })

  it('bundles carry the new parts', () => {
    const b = normalizeBundle({ overlays: [EXAMPLE] })
    expect(b.bundle.overlays?.[0]).toMatchObject({ id: 'kettlesoul', resourcePool: { capacity: { pick: 'chosen' }, overflow: { diePerPoint: 'steam_die' } } })
  })
})

describe('ability choice names', () => {
  it('resolve to the bearer’s choice', () => {
    expect(resolveAbilityRef('CHOICE_PRIMARY', SPLIT)).toBe('CON')
    expect(resolveAbilityRef('CHOICE_SECONDARY', SPLIT)).toBe('WIS')
    expect(resolveAbilityRef('CHOICE_SECONDARY', { mode: 'single', primaryAbility: 'CHA' })).toBe('CHA')
    expect(resolveAbilityRef('CHOICE_LEVEL_BONUS', { mode: 'single', primaryAbility: 'CHA' })).toBeNull()
    expect(resolveAbilityRef('CHOICE_PRIMARY', undefined)).toBeNull()
    expect(resolveAbilityRef('DEX', undefined)).toBe('DEX')
    expect(abilityRefLabel('CHOICE_PRIMARY', 'Hearth bond')).toBe('Hearth bond: first ability')
    expect(abilityRefLabel('WIS')).toBe('WIS')
  })

  it('step bonuses go where the bearer chose, level by level', () => {
    expect(view({ abilityChoice: SPLIT }, 5).abilities).toMatchObject({ con: 16, wis: 14 })
    expect(view({ abilityChoice: SPLIT }, 6).abilities).toMatchObject({ con: 17, wis: 14 })
    expect(view({ abilityChoice: SPLIT }, 10).abilities).toMatchObject({ con: 17, wis: 15 })
    // One ability: the second bonus lands on the same one.
    expect(view({ abilityChoice: { mode: 'single', primaryAbility: 'CON' } }, 10).abilities).toMatchObject({ con: 18, wis: 14 })
    // Nothing chosen yet: nothing added, and the sheet asks.
    const none = view({}, 10)
    expect(none.abilities).toMatchObject({ con: 16, wis: 14 })
    expect(none.abilityChoice?.missing).toContain('ability')
  })

  it('level picks are their own choice', () => {
    const d = def()
    const steps = [{ level: 4, abilityBonuses: { CHOICE_LEVEL_BONUS: 2 } }]
    const rule = d.abilityChoice!
    expect(abilityChoiceBonuses(rule, state({ abilityChoice: SPLIT }), 4, steps).missing).toEqual(['levelBonus'])
    const placed = abilityChoiceBonuses(rule, state({ abilityChoice: { ...SPLIT, levelBonusAbility: 'STR' } }), 4, steps)
    expect(placed.bonuses).toContainEqual(expect.objectContaining({ ability: 'STR', value: 2 }))
    expect(abilityChoiceBonuses(rule, state({ abilityChoice: SPLIT }), 3, steps).missing).toEqual([])
  })

  it('labels add the steps up', () => {
    const d = def()
    expect(choiceTotals(d)).toEqual({ single: 2, split: [1, 1], levelPicks: [] })
    const thorn = { ...d, abilityChoice: { name: 'Bond', single: 2, split: [1, 1] as [number, number], levelBonus: { level: 4, value: 1 } } }
    expect(choiceTotals(thorn)?.levelPicks).toEqual([{ level: 4, value: 1 }])
    expect(choiceTotals({ ...d, abilityChoice: undefined })).toBeNull()
  })

  it('the save DC follows the choice, with the fallback until it is made', () => {
    const chosen = view({ abilityChoice: { mode: 'single', primaryAbility: 'WIS' } }, 1)
    expect(chosen.saveAbility).toBe('WIS')
    expect(chosen.saveDc).toBe(8 + 2 + 2)
    const fallback = view({}, 1)
    expect(fallback.saveAbility).toBe('CON')
    expect(fallback.saveDc).toBe(8 + 2 + 3)
    const o = example()
    delete o.saveDcFormula.fallbackAbility
    const open = view({}, 1, def(o))
    expect(open.saveAbility).toBeNull()
    expect(open.saveDc).toBe(10)
  })
})

describe('pool capacity and stages', () => {
  it('works the cap out from a chosen ability and the proficiency bonus', () => {
    const d = def()
    expect(resourceCap(d, 1, null, { abilities: ABILITIES, state: state() })).toBe(3 + 2) // CON until chosen
    expect(resourceCap(d, 1, null, { abilities: ABILITIES, state: state({ resourceAbility: 'WIS' }) })).toBe(2 + 2)
    expect(resourceCap(d, 1, null, { abilities: ABILITIES, state: state({ resourceAbility: 'CHA' }) })).toBe(2) // −1 + 2, at least 2
    expect(resourceCap(d, 17, null, { abilities: ABILITIES, state: state() })).toBe(3 + 6)
    // An ability the capacity doesn't list counts as not chosen.
    expect(resourceCap(d, 1, null, { abilities: ABILITIES, state: state({ resourceAbility: 'STR' }) })).toBe(5)
  })

  it('takes the best modifier, per-level parts and bounds', () => {
    const d = def()
    const pool = { ...d.resourcePool!, capacity: { base: 1, abilities: ['WIS', 'CON'] as const, pick: 'best' as const, perLevel: 0.5, max: 9 } }
    const best = { ...d, resourcePool: { ...pool, capacity: { ...pool.capacity, abilities: [...pool.capacity.abilities] } } }
    expect(resourceCap(best, 4, null, { abilities: ABILITIES, state: state() })).toBe(1 + 3 + 2)
    expect(resourceCap(best, 20, null, { abilities: ABILITIES, state: state() })).toBe(9)
    // Without the bearer's scores the formula has no ability part.
    expect(resourceCap(best, 4, null)).toBe(1 + 2)
  })

  it('counts the overlay’s own bonuses, not the stage modifiers', () => {
    const v = view({ abilityChoice: SPLIT }, 6)
    expect(v.abilities.con).toBe(17)
    expect(v.resource?.cap).toBe(3 + 3)
    expect(v.resource?.ability).toBe('CON')
    expect(v.resource?.abilityOptions).toEqual(['CON', 'WIS', 'CHA'])
  })

  it('stages start at a share of the cap', () => {
    const d = def()
    expect(tierStart({ minFraction: 0.5 }, 5)).toBe(3)
    expect(tierStart({ minFraction: 0.5 }, 6)).toBe(3)
    expect(tierStart({ minFraction: 1 }, 7)).toBe(7)
    expect(tierStart({ minFraction: 0.5 }, null)).toBeNull()
    expect(tierStart({ minPoints: 4 }, null)).toBe(4)
    expect(activeTier(d, 2, 1, 5)).toBeNull()
    expect(activeTier(d, 3, 1, 5)?.id).toBe('simmering')
    expect(activeTier(d, 5, 1, 5)?.id).toBe('whistling')
    const v = view({ currentResourcePoints: 5 }, 1)
    expect(v.resource?.tier?.id).toBe('whistling')
    expect(v.modifiers.some((m) => m.type === 'disadvantage')).toBe(true)
  })
})

describe('filling and boiling over', () => {
  it('adds points: grows without a cap, stops at it without an overflow, releases with one', () => {
    expect(addPoolPoints(2, 3, null)).toEqual({ points: 5, overflows: [] })
    expect(addPoolPoints(4, 3, 5)).toEqual({ points: 5, overflows: [] })
    expect(addPoolPoints(3, -5, 5)).toEqual({ points: 0, overflows: [] })
    expect(addPoolPoints(5, 1, 5, {})).toEqual({ points: 0, overflows: [6] })
    expect(addPoolPoints(4, 3, 5, {})).toEqual({ points: 1, overflows: [6] })
    expect(addPoolPoints(5, 1, 5, { resetTo: 2 })).toEqual({ points: 2, overflows: [6] })
    // Points already over the cap (set by hand) go first.
    expect(addPoolPoints(7, 1, 5, {})).toEqual({ points: 1, overflows: [7] })
    expect(addPoolPoints(5, 6, 5, {})).toEqual({ points: 5, overflows: [6] })
    expect(addPoolPoints(5, 7, 5, {})).toEqual({ points: 0, overflows: [6, 6] })
  })

  it('gains at the start of the bearer’s turn', () => {
    const v = view({ currentResourcePoints: 1 }, 1)
    expect(turnStartEffects(v, { current: 10, max: 10 }).gain).toBe(1)
    const g = gainResource(v, state({ currentResourcePoints: 5 }), 1)
    expect(g.state.currentResourcePoints).toBe(0)
    expect(g.overflows).toEqual([6])
  })

  it('rolls the scaling die per point released', () => {
    const v = view({ currentResourcePoints: 5 }, 5)
    expect(v.dice).toEqual([{ id: 'steam_die', name: 'Steam die', formula: '1d6' }])
    const o = overflowResult(v, 'Brann', 6, high)!
    expect(o.damage).toEqual({ amount: 36, formula: '6d6', damageType: 'fire' })
    expect(o.self).toBe(18)
    expect(o.dc).toBe(16)
    expect(o.resetTo).toBe(0)
    expect(o.text).toBe('Brann: Boil over — 6 Steam released · 36 fire damage (6d6) · Brann takes 18 · DC 16 CON save · Steam back to 0')
    const o2 = example()
    delete o2.resourcePool.overflow
    expect(overflowResult(view({}, 5, def(o2)), 'Brann', 6)).toBeNull()
  })

  it('reads dice by level and multiplies them', () => {
    expect(scalingDieAt({ 1: '1d4', 5: '1d6', 11: '1d8' }, 4)).toBe('1d4')
    expect(scalingDieAt({ 1: '1d4', 5: '1d6', 11: '1d8' }, 11)).toBe('1d8')
    expect(scalingDieAt({ 5: '1d6' }, 2)).toBeNull()
    expect(multiplyDice('1d8', 6)).toBe('6d8')
    expect(multiplyDice('2d8', 3)).toBe('6d8')
    expect(multiplyDice('1d6+1', 3)).toBe('3d6+3')
    expect(multiplyDice('d10', 2)).toBe('2d10')
    expect(multiplyDice('4', 2)).toBe('8')
    expect(multiplyDice('a lot', 2)).toBeNull()
  })

  it('fills with game time, carrying the part of a period already passed', () => {
    const d = def()
    const r = stepPoolTime(d.resourcePool, state({ currentResourcePoints: 0 }), 9 * 60, 5)
    expect(r.gained).toBe(2)
    expect(r.state).toMatchObject({ currentResourcePoints: 2, resourceHours: 1 })
    const next = stepPoolTime(d.resourcePool, r.state, 3 * 60, 5)
    expect(next.gained).toBe(1)
    expect(next.state.currentResourcePoints).toBe(3)
    expect(next.state.resourceHours).toBeUndefined()
    const full = poolTimeStep(d, state({ currentResourcePoints: 5 }), 4 * 60, { abilities: ABILITIES, level: 1 })
    expect(full.overflows).toEqual([6])
    expect(full.state.currentResourcePoints).toBe(0)
    expect(stepPoolTime(d.resourcePool, state(), -60, 5).gained).toBe(0)
  })
})

const opened: Database.Database[] = []
afterEach(() => {
  for (const s of opened.splice(0)) s.close()
})
function world(): WorldDb {
  const sqlite = new Database(':memory:')
  sqlite.pragma('foreign_keys = ON')
  runMigrations(sqlite)
  opened.push(sqlite)
  const db = drizzle(sqlite, { schema })
  repo.ensureWorldRow(db, 'Test world')
  return db
}

describe('pools on the game clock', () => {
  it('the clock fills the party’s pools and says when one boils over', () => {
    const db = world()
    const c = repo.createCampaign(db, { name: 'Test' }).id
    repo.saveSpeciesOverlay(db, example())
    const pc = repo.createCharacter(db, c, { name: 'Brann', level: 1, abilities: ABILITIES, overlay: state({ currentResourcePoints: 3 }) })
    const r = repo.tickOverlayClocks(db, c, 0, 9 * 60)
    expect(r.characters.map((x) => x.name)).toEqual(['Brann'])
    expect(r.overlayEvents).toEqual([])
    expect(repo.getCharacter(db, pc.id)!.overlay).toMatchObject({ currentResourcePoints: 5, resourceHours: 1 })
    const boil = repo.tickOverlayClocks(db, c, 9 * 60, 12 * 60)
    expect(boil.overlayEvents).toHaveLength(1)
    expect(boil.overlayEvents[0]).toMatchObject({ characterId: pc.id, serious: true })
    expect(boil.overlayEvents[0]!.text).toMatch(/^Brann: Boil over — 6 Steam released · \d+ fire damage \(6d4\)/)
    expect(repo.getCharacter(db, pc.id)!.overlay?.currentResourcePoints).toBe(0)
  })

  it('the past view fills pools too', () => {
    const db = world()
    const c = repo.createCampaign(db, { name: 'Test' }).id
    repo.saveSpeciesOverlay(db, example())
    repo.createCharacter(db, c, { name: 'Brann', level: 1, abilities: ABILITIES, overlay: state() })
    timeline.recordCheckpoint(db, c, 0)
    const past = timeline.snapshotAt(db, c, 8 * 60)!
    expect((past.snapshot.characters[0] as CharacterRecord).overlay).toMatchObject({ currentResourcePoints: 2 })
  })
})
