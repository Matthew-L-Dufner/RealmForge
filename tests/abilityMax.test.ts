import fs from 'node:fs'
import path from 'node:path'
import { describe, expect, it } from 'vitest'
import type { DocBlock } from '../src/shared/importBundle'
import { normalizeBundle } from '../src/shared/importBundle'
import { ABILITY_SCORE_LIMIT, abilityInputMax, abilityScoreMax, activeRules, defaultParams, describeParams, HOUSE_RULE_META, noRules, normalizeParams, scoreOverMax, type HouseRuleRecord } from '../src/shared/houseRules'
import { overlayView } from '../src/renderer/lib/speciesOverlays'
import { houseRulesFromBlocks } from '../src/renderer/lib/rulesImport'
import { newOverlayState, validateOverlay, type CharacterOverlayState, type SpeciesOverlayDefinition } from '../src/shared/speciesOverlay'

// Synthetic settings only: no DM's rules here.
const EXAMPLE = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'docs', 'examples', 'thornbound.overlay.json'), 'utf8')) as Record<string, unknown>
const def = (): SpeciesOverlayDefinition => {
  const r = validateOverlay(structuredClone(EXAMPLE))
  if (!r.overlay) throw new Error(r.errors.join('\n'))
  return r.overlay
}
const state = (p: Partial<CharacterOverlayState> = {}): CharacterOverlayState => ({ ...newOverlayState({ id: 'thornbound' }), ...p })
const rule = (params: unknown, p: Partial<HouseRuleRecord> = {}): HouseRuleRecord =>
  ({ id: 'r1', worldId: 'w', kind: 'abilityMax', title: 'Ability score maximum', text: '', params: normalizeParams('abilityMax', params), editions: [], enabled: true, sortOrder: 0, createdAt: 0, updatedAt: 0, ...p })

describe('ability score maximum: the rule', () => {
  it('has neutral defaults (20 for player characters, 30 for any creature) and is off without the rule', () => {
    expect(defaultParams('abilityMax')).toEqual({ pcMax: 20, absoluteMax: 30 })
    expect(HOUSE_RULE_META.abilityMax).toMatchObject({ label: 'Ability score maximum', area: 'Characters' })
    expect(noRules().abilityMax).toBeNull()
    expect(abilityScoreMax(noRules(), 'pc')).toBeNull()
    expect(abilityInputMax(noRules(), 'pc')).toBe(30)
    expect(scoreOverMax(35, noRules(), 'pc')).toBeNull()
  })

  it('normalizes params: null = no maximum, noMaximum sets both, aliases and bounds', () => {
    expect(normalizeParams('abilityMax', {})).toEqual({ pcMax: 20, absoluteMax: 30 })
    expect(normalizeParams('abilityMax', { pcMax: null })).toEqual({ pcMax: null, absoluteMax: 30 })
    expect(normalizeParams('abilityMax', { pcMax: null, absoluteMax: null })).toEqual({ pcMax: null, absoluteMax: null })
    expect(normalizeParams('abilityMax', { noMaximum: true })).toEqual({ pcMax: null, absoluteMax: null })
    expect(normalizeParams('abilityMax', { characters: '24', creatures: '' })).toEqual({ pcMax: 24, absoluteMax: null })
    expect(normalizeParams('abilityMax', { pcMax: 0, absoluteMax: 5000 })).toEqual({ pcMax: 1, absoluteMax: ABILITY_SCORE_LIMIT })
    expect(describeParams('abilityMax', { pcMax: null, absoluteMax: null })).toBe('No maximum ability score')
    expect(describeParams('abilityMax', { pcMax: 24, absoluteMax: null })).toMatch(/up to 24.*no overall limit/)
  })

  it('works out the limit for player characters and creatures', () => {
    const r = activeRules([rule({ pcMax: 24, absoluteMax: 30 })], '5.5e', [])
    expect(abilityScoreMax(r, 'pc')).toBe(24)
    expect(abilityScoreMax(r, 'creature')).toBe(30)
    expect(abilityScoreMax(activeRules([rule({ pcMax: 40, absoluteMax: 30 })], '5.5e', []), 'pc')).toBe(30)
    expect(abilityScoreMax(activeRules([rule({ pcMax: null, absoluteMax: 30 })], '5.5e', []), 'pc')).toBe(30)
    const none = activeRules([rule({ noMaximum: true })], '5.5e', [])
    expect(abilityScoreMax(none, 'pc')).toBeNull()
    expect(abilityInputMax(none, 'pc')).toBeUndefined()
    expect(scoreOverMax(42, none, 'pc')).toBeNull()
    expect(scoreOverMax(25, r, 'pc')).toBe(24)
    expect(scoreOverMax(24, r, 'pc')).toBeNull()
    expect(abilityInputMax(r, 'creature')).toBe(30)
  })

  it('follows editions and the campaign switch', () => {
    const r = rule({ pcMax: 24 }, { editions: ['5e', '5.5e'] })
    expect(activeRules([r], '3.5e', []).abilityMax).toBeNull()
    expect(activeRules([r], '5e', []).abilityMax).toEqual({ pcMax: 24, absoluteMax: 30 })
    expect(activeRules([r], '5.5e', ['r1']).abilityMax).toBeNull()
    expect(activeRules([{ ...r, enabled: false }], '5.5e', []).abilityMax).toBeNull()
  })
})

describe('ability score maximum: species adjustments', () => {
  // The example's step 1 gives CON +1; its ability choice gives +2 (single) and +1 more from level 4.
  const abilities = { str: 10, dex: 14, con: 20, int: 10, wis: 19, cha: 8 }
  const choice: Partial<CharacterOverlayState> = { abilityChoice: { mode: 'single', primaryAbility: 'WIS', levelBonusAbility: 'CON' } }
  const change = (v: ReturnType<typeof overlayView>, a: string) => v.abilityChanges.find((c) => c.ability === a)

  it('without a maximum the bonuses add up as before', () => {
    const v = overlayView(def(), state(choice), { abilities, level: 4 })
    expect(change(v, 'WIS')).toMatchObject({ base: 19, value: 21, capped: false })
    expect(change(v, 'CON')).toMatchObject({ base: 20, value: 22, capped: false })
    const nullMax = overlayView(def(), state(choice), { abilities, level: 4, maxScore: null })
    expect(nullMax.abilityChanges).toEqual(v.abilityChanges)
  })

  it('stops bonuses at the maximum and flags them', () => {
    const v = overlayView(def(), state(choice), { abilities, level: 4, maxScore: 20 })
    expect(change(v, 'WIS')).toMatchObject({ base: 19, value: 20, capped: true })
    // CON is already at the maximum: the bonuses don't raise it, and the change is still shown as capped.
    expect(change(v, 'CON')).toMatchObject({ base: 20, value: 20, capped: true })
  })

  it('never lowers a score that is already above the maximum', () => {
    const v = overlayView(def(), state(choice), { abilities: { ...abilities, wis: 23 }, level: 4, maxScore: 20 })
    expect(change(v, 'WIS')).toMatchObject({ base: 23, value: 23, capped: true })
  })
})

describe('ability score maximum: import', () => {
  it('keeps scores above 30 from bundles (for worlds without a maximum)', () => {
    const b = normalizeBundle({
      format: 'realmforge.bundle',
      version: 1,
      creatures: [{ name: 'Valdorn Colossus', stats: { abilities: { str: 34, dex: 8, con: 31, int: 3, wis: 10, cha: 1 } } }],
      characters: [{ name: 'Mira', abilities: { str: 26, dex: 12, con: 14, int: 10, wis: 10, cha: 10 } }],
      houseRules: [{ kind: 'ability-score-maximum', title: 'No cap', params: { pcMax: null, absoluteMax: null } }]
    })
    expect(b.bundle.creatures[0]!.stats!.abilities.str).toBe(34)
    expect(b.bundle.characters[0]!.abilities!.str).toBe(26)
    expect(b.bundle.houseRules[0]).toMatchObject({ kind: 'abilityMax', params: { pcMax: null, absoluteMax: null } })
  })

  const H = (text: string, level = 1): DocBlock => ({ text, level })
  const P = (text: string): DocBlock => ({ text, level: 0 })
  const read = (text: string) => houseRulesFromBlocks([H('Valdorn Table Rules'), P(`- ${text}`)]).rules.filter((r) => r.kind === 'abilityMax')

  it('reads "no maximum" and a stated maximum from rules documents', () => {
    expect(read('Ability Scores: there is no maximum ability score. Heroes have limitless potential.')[0]?.params).toEqual({ pcMax: null, absoluteMax: null })
    expect(read('Ability scores are uncapped; they can go above 20 with training.')[0]?.params).toEqual({ pcMax: null, absoluteMax: null })
    expect(read('The ability score maximum is 24 for player characters.')[0]?.params).toEqual({ pcMax: 24, absoluteMax: 30 })
    expect(read('Ability scores can never exceed 36.')[0]?.params).toEqual({ pcMax: 36, absoluteMax: 36 })
  })

  it('leaves point buy and species bonuses alone', () => {
    expect(read('Ability scores use point buy; no score above 15 before species bonuses.')).toEqual([])
    expect(read('Ability Score Increase: +2 to one ability score and +1 to another.')).toEqual([])
  })
})
