import fs from 'node:fs'
import path from 'node:path'
import Ajv2020 from 'ajv/dist/2020'
import { describe, expect, it } from 'vitest'
import { normalizeBundle } from '../src/shared/importBundle'
import { abilityChoiceBonuses, overlaySummary, overlayView, suggestArchetype } from '../src/renderer/lib/speciesOverlays'
import { newOverlayState, normalizeAbilityChoice, normalizeOverlayState, validateOverlay, type CharacterOverlayState, type SpeciesOverlayDefinition } from '../src/shared/speciesOverlay'

// Synthetic example pack only (docs/examples/thornbound.overlay.json): no setting's overlays here.
const root = path.join(__dirname, '..')
const SCHEMA = JSON.parse(fs.readFileSync(path.join(root, 'schemas', 'realmforge_species_overlay_v1.schema.json'), 'utf8')) as object
const EXAMPLE = JSON.parse(fs.readFileSync(path.join(root, 'docs', 'examples', 'thornbound.overlay.json'), 'utf8')) as Record<string, unknown>
const schemaValid = new Ajv2020({ allErrors: true, strict: true }).compile(SCHEMA)
const example = (): Record<string, any> => structuredClone(EXAMPLE)
const def = (): SpeciesOverlayDefinition => {
  const r = validateOverlay(example())
  if (!r.overlay) throw new Error(r.errors.join('\n'))
  return r.overlay
}
const ABILITIES = { str: 10, dex: 14, con: 12, int: 10, wis: 16, cha: 8 }
const state = (p: Partial<CharacterOverlayState> = {}): CharacterOverlayState => ({ ...newOverlayState({ id: 'thornbound' }), ...p })
const view = (p: Partial<CharacterOverlayState>, level: number) => overlayView(def(), state(p), { abilities: ABILITIES, level })

describe('overlay format: ability choice, breeds, archetypes', () => {
  it('the example pack with its choices passes the schema and the validator without warnings', () => {
    expect(schemaValid(EXAMPLE), JSON.stringify(schemaValid.errors)).toBe(true)
    const r = validateOverlay(EXAMPLE)
    expect(r.errors).toEqual([])
    expect(r.warnings).toEqual([])
    expect(r.overlay).toMatchObject({
      labels: { breed: 'Seedline', archetype: 'Calling' },
      abilityChoice: { name: 'Rootbond', single: 2, split: [1, 1], levelBonus: { level: 4, value: 1 } },
      breeds: [{ id: 'rosebriar' }, { id: 'blackthorn' }],
      archetypes: [{ id: 'warrior', classes: ['Fighter', 'Barbarian', 'Monk'] }, { id: 'scholar' }, { id: 'devout' }, { id: 'talker' }]
    })
    // A breed's steps may leave out the spike type.
    expect(r.overlay!.breeds![0]!.progression[0]).not.toHaveProperty('spikeType')
  })

  it('fills the ability choice defaults and keeps packs without the new parts as they were', () => {
    const o = example()
    o.abilityChoice = {}
    expect(schemaValid(o)).toBe(true)
    expect(validateOverlay(o).overlay!.abilityChoice).toEqual({ name: 'Ability choice', single: 2, split: [1, 1] })
    const plain = example()
    for (const k of ['labels', 'abilityChoice', 'breeds', 'archetypes']) delete plain[k]
    delete plain.exhaustionClock.thresholdEffects[1].byArchetype
    delete plain.baseProgression[0].features[0].byArchetype
    const r = validateOverlay(plain)
    expect(schemaValid(plain)).toBe(true)
    expect(r.warnings).toEqual([])
    for (const k of ['labels', 'abilityChoice', 'breeds', 'archetypes']) expect(r.overlay).not.toHaveProperty(k)
  })

  it('refuses what the schema refuses', () => {
    const cases: [string, (o: Record<string, any>) => void][] = [
      ['split of one', (o) => (o.abilityChoice.split = [1])],
      ['split too big', (o) => (o.abilityChoice.split = [1, 11])],
      ['split not numbers', (o) => (o.abilityChoice.split = ['1', 1])],
      ['single negative', (o) => (o.abilityChoice.single = -1)],
      ['level bonus at 21', (o) => (o.abilityChoice.levelBonus.level = 21)],
      ['level bonus without value', (o) => delete o.abilityChoice.levelBonus.value],
      ['empty choice name', (o) => (o.abilityChoice.name = '')],
      ['breed without progression', (o) => delete o.breeds[0].progression],
      ['breed bad id', (o) => (o.breeds[0].id = 'Rose Briar')],
      ['breed step level', (o) => (o.breeds[0].progression[0].level = 0)],
      ['breed step spike', (o) => (o.breeds[0].progression[0].spikeType = 'huge')],
      ['archetype without name', (o) => delete o.archetypes[0].name],
      ['archetype empty class', (o) => (o.archetypes[0].classes = [' '])],
      ['byArchetype key', (o) => (o.baseProgression[0].features[0].byArchetype = { Warrior: { description: 'x' } })],
      ['byArchetype modifier', (o) => (o.exhaustionClock.thresholdEffects[1].byArchetype.warrior.modifiers = [{ type: 'ac' }])],
      ['byArchetype not an object', (o) => (o.baseProgression[0].features[0].byArchetype = { warrior: 'x' })],
      ['empty label', (o) => (o.labels.breed = '')],
      ['breeds not a list', (o) => (o.breeds = { id: 'x' })]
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

  it('warns about archetypes nobody declared, duplicate breeds and breed features clashing with base ones', () => {
    const o = example()
    o.baseProgression[0].features[0].byArchetype.hermit = { description: 'Alone.' }
    o.breeds[1].id = 'rosebriar'
    o.breeds[0].progression[0].features[0].id = 'thorn_skin'
    expect(schemaValid(o)).toBe(true)
    const r = validateOverlay(o)
    expect(r.overlay).not.toBeNull()
    const w = r.warnings.join('\n')
    expect(w).toMatch(/byArchetype uses “hermit”, which isn’t one of the overlay’s archetypes/)
    expect(w).toMatch(/breed id “rosebriar” is used more than once/)
    expect(w).toMatch(/breed “rosebriar” feature id “thorn_skin” is also a base or variant feature id/)
  })
})

describe('the ability choice', () => {
  it('puts the whole bonus on one ability or splits it, and adds the level bonus once reached', () => {
    const single = view({ abilityChoice: { mode: 'single', primaryAbility: 'WIS', levelBonusAbility: 'STR' } }, 3)
    expect(single.abilities.wis).toBe(18)
    expect(single.abilities.str).toBe(10)
    expect(single.abilityChoice!.missing).toEqual([])
    const at4 = view({ abilityChoice: { mode: 'single', primaryAbility: 'WIS', levelBonusAbility: 'STR' } }, 4)
    expect(at4.abilities).toMatchObject({ wis: 18, str: 11 })
    expect(at4.abilityChanges).toEqual(expect.arrayContaining([{ ability: 'STR', base: 10, value: 11, locked: false, capped: false }]))
    const split = view({ abilityChoice: { mode: 'split', primaryAbility: 'WIS', secondaryAbility: 'INT' } }, 4)
    expect(split.abilities).toMatchObject({ wis: 17, int: 11 })
    expect(split.abilityChoice!.missing).toEqual(['levelBonus'])
  })

  it('says what is still to be placed, and locks still win', () => {
    expect(view({}, 1).abilityChoice!.missing).toEqual(['ability'])
    expect(view({}, 4).abilityChoice!.missing).toEqual(['ability', 'levelBonus'])
    expect(view({ abilityChoice: { mode: 'split', primaryAbility: 'CON' } }, 1).abilityChoice!.missing).toEqual(['second'])
    // The example locks DEX at 12.
    expect(view({ abilityChoice: { mode: 'single', primaryAbility: 'DEX' } }, 1).abilities.dex).toBe(12)
    const rule = def().abilityChoice!
    expect(abilityChoiceBonuses(rule, state({ abilityChoice: { mode: 'split', primaryAbility: 'CHA', secondaryAbility: 'CHA' } }), 1).bonuses).toEqual([{ ability: 'CHA', value: 1, why: 'Rootbond' }])
  })

  it('reads stored and imported choices, short names and full ability names included', () => {
    expect(normalizeAbilityChoice({ mode: 'split', primary: 'wis', secondary: 'Constitution', levelBonus: 'str' })).toEqual({
      mode: 'split',
      primaryAbility: 'WIS',
      secondaryAbility: 'CON',
      levelBonusAbility: 'STR'
    })
    expect(normalizeAbilityChoice({ mode: 'split', primaryAbility: 'WIS', secondaryAbility: 'WIS' })).toEqual({ mode: 'split', primaryAbility: 'WIS' })
    expect(normalizeAbilityChoice({ mode: 'single', primaryAbility: 'WIS', secondaryAbility: 'CON' })).toEqual({ mode: 'single', primaryAbility: 'WIS' })
    expect(normalizeAbilityChoice({ primaryAbility: 'LUCK' })).toBeUndefined()
    expect(normalizeAbilityChoice('WIS')).toBeUndefined()
    const s = normalizeOverlayState({ overlayId: 'thornbound', abilityChoice: { primaryAbility: 'cha' }, selectedBreedId: ' blackthorn ', classArchetype: '' })
    expect(s).toMatchObject({ abilityChoice: { mode: 'single', primaryAbility: 'CHA' }, selectedBreedId: 'blackthorn', classArchetype: null })
    // States from before these choices stay as they were.
    expect(normalizeOverlayState({ overlayId: 'thornbound' })).not.toHaveProperty('abilityChoice')
    expect(normalizeOverlayState({ overlayId: 'thornbound' })).not.toHaveProperty('selectedBreedId')
  })
})

describe('breeds', () => {
  it('adds the breed’s steps to the base progression', () => {
    const black = view({ selectedBreedId: 'blackthorn' }, 6)
    expect(black.breed?.name).toBe('Blackthorn')
    expect(black.needsBreed).toBe(false)
    // The breed's natural armor at level 1 wins over the base step of the same level.
    expect(black.naturalArmor).toMatchObject({ base: 13 })
    expect(black.features.filter((f) => f.source === 'breed').map((f) => f.feature.id)).toEqual(['black_bark', 'ironwood'])
    expect(black.traits).toContain('Resistance to bludgeoning')
    const rose = view({ selectedBreedId: 'rosebriar' }, 6)
    expect(rose.abilities.cha).toBe(9)
    expect(rose.naturalArmor).toMatchObject({ base: 12 })
    expect(view({ selectedBreedId: 'rosebriar' }, 5).next).toEqual({ level: 6, title: 'Blooming' })
    expect(overlaySummary(rose)).toMatch(/^Thornbound 6 · Rosebriar/)
  })

  it('asks for a breed when the pack has them, and ignores an unknown one', () => {
    const none = view({}, 3)
    expect(none.needsBreed).toBe(true)
    expect(none.labels).toEqual({ variant: 'Variant', breed: 'Seedline', archetype: 'Calling' })
    expect(view({ selectedBreedId: 'oak' }, 3)).toMatchObject({ breed: null, needsBreed: true, breedSteps: [] })
  })
})

describe('archetypes', () => {
  it('shows a feature’s part for the archetype and adds its modifiers', () => {
    const warrior = view({ classArchetype: 'warrior' }, 1)
    const skin = warrior.features.find((f) => f.feature.id === 'thorn_skin')!
    expect(skin.archetype).toEqual({ archetype: 'Warrior', description: 'Grapplers take 1d4 piercing damage instead.', modifiers: [{ type: 'skill', skill: 'Athletics', value: 1 }] })
    expect(warrior.traits).toContain('+1 Athletics')
    expect(view({ classArchetype: 'scholar' }, 1).features.find((f) => f.feature.id === 'thorn_skin')!.archetype).toBeNull()
    expect(view({}, 1)).toMatchObject({ archetype: null, needsArchetype: true })
  })

  it('exhaustion thresholds work by archetype while they are in force', () => {
    const atLevel = (archetype: string, exhaustion: number) => view({ classArchetype: archetype, overlayExhaustionLevel: exhaustion }, 5)
    expect(atLevel('warrior', 2).clockParts).toEqual([])
    const warrior = atLevel('warrior', 3)
    expect(warrior.clockParts.map((x) => x.part)).toEqual([{ archetype: 'Warrior', description: 'Stiff limbs.', modifiers: [{ type: 'attack', value: -1 }] }])
    expect(warrior.totals.attack).toBe(-1)
    expect(atLevel('scholar', 3).traits).toContain('Disadvantage on Intelligence checks')
    expect(atLevel('devout', 3).clockParts).toEqual([])
  })

  it('suggests one from the class with the most levels', () => {
    const d = def()
    expect(suggestArchetype(d, 'Fighter 5 / Wizard 2')?.id).toBe('warrior')
    expect(suggestArchetype(d, 'Wizard 7 / Fighter 1')?.id).toBe('scholar')
    expect(suggestArchetype(d, 'Rogue (Thief) 3')?.id).toBe('talker')
    expect(suggestArchetype(d, 'druid')?.id).toBe('devout')
    expect(suggestArchetype(d, 'Commoner 1')).toBeNull()
    expect(suggestArchetype(d, '')).toBeNull()
    expect(suggestArchetype({ archetypes: undefined }, 'Fighter 5')).toBeNull()
  })
})

describe('import', () => {
  it('bundle characters and NPCs carry their breed, archetype and ability choice', () => {
    const { bundle } = normalizeBundle({
      overlays: [example()],
      characters: [{ name: 'Mira', classes: 'Druid 5', overlay: { id: 'thornbound', breed: 'blackthorn', archetype: 'devout', abilityChoice: { mode: 'split', primary: 'WIS', secondary: 'CON', levelBonus: 'WIS' } } }],
      creatures: [{ name: 'Briar hag', kind: 'npc', overlay: { id: 'thornbound', level: 7, breedId: 'rosebriar', classArchetype: 'talker' } }]
    })
    expect(bundle.characters[0]!.overlay).toMatchObject({
      overlayId: 'thornbound',
      selectedBreedId: 'blackthorn',
      classArchetype: 'devout',
      abilityChoice: { mode: 'split', primaryAbility: 'WIS', secondaryAbility: 'CON', levelBonusAbility: 'WIS' }
    })
    expect(bundle.creatures[0]!.overlay).toMatchObject({ level: 7, selectedBreedId: 'rosebriar', classArchetype: 'talker' })
  })
})
