/**
 * The species adjustment overlay engine (Phase 17, pure, unit-tested): what an overlay gives a
 * character at its total level — progression steps, the chosen variant's milestones, ability
 * locks and substitutions, natural armor, damage reduction, fast healing, the resource pool and
 * its tier, the exhaustion clock — and which features are switched off by the clock's
 * thresholds, weaknesses the character is exposed to and suppressions that last until a turn.
 * Everything comes from the pack; nothing here knows a particular overlay.
 */
import type { CharacterRecord, GameRules } from '@shared/domain'
import { abilityScoreMax, type ActiveRules } from '@shared/houseRules'
import type { AbilityKey } from '@shared/statblock'
import {
  addPoolPoints,
  BUILT_IN_TAGS,
  clockStatus,
  isChoiceRef,
  stepPoolTime,
  type AbilityChoiceRule,
  type AbilityChoiceState,
  type AbilityRef,
  type BreedStep,
  type ByArchetype,
  type CharacterOverlayState,
  type ClockStatus,
  type HealingTag,
  type OverlayAbility,
  type OverlayArchetype,
  type OverlayBreed,
  type OverlayFeature,
  type OverlayModifier,
  type OverlayThresholdEffect,
  type OverlayTier,
  type OverlayVariant,
  type OverlayWeakness,
  type PoolGain,
  type PoolOverflow,
  type ProgressionStep,
  type SpeciesOverlayDefinition,
  type SpeedMode,
  type SubstituteAbility
} from '@shared/speciesOverlay'
import { mentionsName } from '@shared/homebrew'
import { roll, type Rng } from './diceEngine'
import { abilityMod } from './dnd'
import { armorClass, proficiencyBonus, savingThrows, type SaveLine } from './houseRules'

export const ABILITY_KEY: Record<OverlayAbility, AbilityKey> = { STR: 'str', DEX: 'dex', CON: 'con', INT: 'int', WIS: 'wis', CHA: 'cha' }
const ABILITY_NAMES: Record<OverlayAbility, string> = { STR: 'Strength', DEX: 'Dexterity', CON: 'Constitution', INT: 'Intelligence', WIS: 'Wisdom', CHA: 'Charisma' }

export const CATEGORY_LABELS: Record<SpeciesOverlayDefinition['category'], string> = {
  cursed: 'Cursed',
  planar: 'Planar',
  spiritual: 'Spiritual',
  template: 'Template'
}
export const SPIKE_LABELS: Record<ProgressionStep['spikeType'], string> = { major: 'Major', minor: 'Minor', fork: 'Fork' }
export const DURATION_LABELS: Record<OverlayWeakness['duration'], string> = {
  while_exposed: 'While exposed',
  until_next_turn: 'Until its next turn',
  instant: 'Instant'
}

/** A tag for people: "direct_sunlight" → "direct sunlight". */
export const tagLabel = (tag: string) => tag.replace(/[_-]+/g, ' ')

export interface OverlayFeatureView {
  feature: OverlayFeature
  level: number
  source: 'base' | 'variant' | 'breed'
  /** Title of the step or milestone it comes from. */
  from: string
  suppressed: boolean
  /** "2 / long rest" with the count worked out; null without uses. */
  usesText: string | null
  /** How it works for the character's archetype, when the pack says. */
  archetype: ArchetypePart | null
}

/** A feature's or threshold's part for one archetype. */
export interface ArchetypePart {
  archetype: string
  description?: string
  modifiers: OverlayModifier[]
}

/** The part of `byArchetype` for an archetype (null when it has none). */
export function archetypePart(by: ByArchetype | undefined, archetype: OverlayArchetype | null): ArchetypePart | null {
  const x = archetype ? by?.[archetype.id] : undefined
  if (!x || !archetype) return null
  const out: ArchetypePart = { archetype: archetype.name, modifiers: x.modifiers ?? [] }
  if (x.description) out.description = x.description
  return out
}

/** A bonus from the ability choice: what it adds and why. */
export interface ChoiceBonus {
  ability: OverlayAbility
  value: number
  why: string
}

export interface Suppression {
  tag: string
  /** What switched it off ("Wilting level 3", "Salted ground", "until its next turn"). */
  by: string
}

export interface OverlayTotals {
  ac: number
  attack: number
  saveDc: number
  walk: number
  /** Speeds gained (fly, climb, swim, burrow) in feet. */
  speeds: Partial<Record<SpeedMode, number>>
  saves: Partial<Record<AbilityKey | 'all', number>>
  hpMax: number
}

export interface OverlayView {
  def: SpeciesOverlayDefinition
  level: number
  /** What the pack calls its variant, breed and archetype. */
  labels: { variant: string; breed: string; archetype: string }
  variant: OverlayVariant | null
  /** At or past the fork with variants to choose from but none chosen. */
  needsVariant: boolean
  breed: OverlayBreed | null
  /** The pack has breeds and none is chosen. */
  needsBreed: boolean
  /** The breed's steps up to this level. */
  breedSteps: BreedStep[]
  archetype: OverlayArchetype | null
  /** The pack has archetypes and none is chosen. */
  needsArchetype: boolean
  /** The ability choice, what it adds now and what is still to be placed. */
  abilityChoice: {
    rule: AbilityChoiceRule
    bonuses: ChoiceBonus[]
    /** "ability" = nothing placed, "second" = a split without its second ability, "levelBonus" = the level bonus reached but not placed. */
    missing: ('ability' | 'second' | 'levelBonus')[]
  } | null
  /** Exhaustion thresholds in force with their part for the archetype. */
  clockParts: { effect: OverlayThresholdEffect; part: ArchetypePart }[]
  steps: ProgressionStep[]
  milestones: OverlayVariant['milestones']
  /** The next level that brings something (base step or milestone); null at the top. */
  next: { level: number; title: string } | null
  features: OverlayFeatureView[]
  suppressed: Suppression[]
  /** The pack's scaling dice at this level. */
  dice: { id: string; name: string; formula: string }[]
  /** Scores with the overlay's bonuses and locks. */
  abilities: Record<AbilityKey, number>
  /** Scores the overlay changed: before → after. */
  abilityChanges: { ability: OverlayAbility; base: number; value: number; locked: boolean; capped: boolean }[]
  conRemoved: boolean
  substitutions: { hp?: SubstituteAbility; concentration?: SubstituteAbility; conSave?: SubstituteAbility } | null
  /** Unlocks at this level (shown before it does). */
  substitutionsAt: number | null
  saveDc: number
  /** The ability the save DC uses; null while a choice it names isn't made (and there is no fallback). */
  saveAbility: OverlayAbility | null
  naturalArmor: { base: number; ac: number; suppressed: boolean } | null
  dr: { value: number; bypass: string; apexBonus?: number; suppressed: boolean } | null
  healing: { value: string; tag: HealingTag; suppressed: boolean } | null
  resource: {
    id: string
    name: string
    decayRule: string
    cap: number | null
    points: number
    tier: OverlayTier | null
    tierSuppressed: boolean
    /** Tiers unlocked at this level, lowest first. */
    tiers: OverlayTier[]
    /** The ability the cap uses (capacity), and the ones the character may choose from. */
    ability: OverlayAbility | null
    abilityOptions: OverlayAbility[]
    gain: PoolGain | null
    overflow: PoolOverflow | null
  } | null
  clock: ClockStatus | null
  weaknesses: { weakness: OverlayWeakness; exposed: boolean; damage: { formula: string; damageType: string } | null; planeNotes: string[] }[]
  /** Modifiers in force (features and the tier, not switched off). */
  modifiers: OverlayModifier[]
  totals: OverlayTotals
  /** Lines for what the modifiers give that isn't a number the app adds up. */
  traits: string[]
  languages: string[]
  /** Tags the pack reacts to (weakness triggers, plane exceptions), for the environment picker. */
  knownTags: string[]
}

const clampLevel = (n: number) => Math.max(1, Math.min(20, Math.round(Number.isFinite(n) ? n : 1)))

/** Total level of the overlay's bearer: a PC's level, or the level set on an NPC's overlay. */
export function bearerLevel(state: Pick<CharacterOverlayState, 'level'>, characterLevel?: number): number {
  return clampLevel(characterLevel ?? state.level ?? 1)
}

/**
 * The ability a choice reference names (`CHOICE_PRIMARY`: the first ability; `CHOICE_SECONDARY`:
 * the second of a split, the first again with a single choice; `CHOICE_LEVEL_BONUS`: the level
 * bonus's ability). Plain abilities are themselves; null while the choice isn't made.
 */
export function resolveAbilityRef(ref: AbilityRef, choice: AbilityChoiceState | undefined): OverlayAbility | null {
  if (!isChoiceRef(ref)) return ref
  if (!choice) return null
  if (ref === 'CHOICE_PRIMARY') return choice.primaryAbility
  if (ref === 'CHOICE_SECONDARY') {
    if (choice.mode !== 'split') return choice.primaryAbility
    return choice.secondaryAbility && choice.secondaryAbility !== choice.primaryAbility ? choice.secondaryAbility : null
  }
  return choice.levelBonusAbility ?? null
}

const NEUTRAL_ABILITIES: Record<AbilityKey, number> = { str: 10, dex: 10, con: 10, int: 10, wis: 10, cha: 10 }

/** The abilities a pool's capacity can use for this character (choice references resolved). */
export function capacityAbilities(def: SpeciesOverlayDefinition, state: Pick<CharacterOverlayState, 'abilityChoice'> | undefined): OverlayAbility[] {
  const list = def.resourcePool?.capacity?.abilities ?? []
  return [...new Set(list.map((r) => resolveAbilityRef(r, state?.abilityChoice)).filter((a): a is OverlayAbility => !!a))]
}

/** The ability a pool's capacity uses: the one chosen (pick "chosen", first by default) or the best modifier. */
export function capacityAbility(
  def: SpeciesOverlayDefinition,
  state: Pick<CharacterOverlayState, 'abilityChoice' | 'resourceAbility'> | undefined,
  abilities: Record<AbilityKey, number>
): OverlayAbility | null {
  const options = capacityAbilities(def, state)
  if (!options.length) return null
  if (def.resourcePool?.capacity?.pick === 'chosen') return options.find((a) => a === state?.resourceAbility) ?? options[0]!
  return options.reduce((best, a) => (abilities[ABILITY_KEY[a]] > abilities[ABILITY_KEY[best]] ? a : best))
}

/**
 * The resource cap at a level: worked out from the character (`capacity`), else the highest base
 * cap at or below the level; plus the variant's bonus above 8th. `bearer` gives the scores the
 * capacity reads (the overlay's own bonuses included) and the character's choices.
 */
export function resourceCap(
  def: SpeciesOverlayDefinition,
  level: number,
  variant: OverlayVariant | null,
  bearer?: { abilities: Record<AbilityKey, number>; state?: Pick<CharacterOverlayState, 'abilityChoice' | 'resourceAbility'> }
): number | null {
  const pool = def.resourcePool
  if (!pool) return null
  let cap: number
  if (pool.capacity) {
    const c = pool.capacity
    const abilities = bearer?.abilities ?? NEUTRAL_ABILITIES
    const ability = capacityAbility(def, bearer?.state, abilities)
    let n = (c.base ?? 0) + (ability ? abilityMod(abilities[ABILITY_KEY[ability]]) : 0) + (c.proficiency ? proficiencyBonus(level) : 0) + Math.floor((c.perLevel ?? 0) * level + 1e-9)
    if (c.min !== undefined) n = Math.max(c.min, n)
    if (c.max !== undefined) n = Math.min(c.max, n)
    cap = Math.max(0, n)
  } else {
    const caps = pool.baseCapsByLevel ?? {}
    if (!Object.keys(caps).length) return null
    const keys = Object.keys(caps)
      .map(Number)
      .filter((k) => k <= level)
      .sort((a, b) => b - a)
    cap = keys.length ? (caps[keys[0]!] ?? 0) : 0
  }
  if (variant && level > 8) cap += (variant.resourceCapBonusPerLevelAbove8 ?? 0) * (level - 8)
  if (variant?.resourceCapMax !== undefined) cap = Math.min(cap, variant.resourceCapMax)
  return cap
}

/** Where a tier starts: its `minPoints`, or its share of the cap rounded up (null without a cap). */
export function tierStart(t: Pick<OverlayTier, 'minPoints' | 'minFraction'>, cap: number | null): number | null {
  if (t.minPoints !== undefined) return t.minPoints
  if (t.minFraction === undefined || cap === null) return null
  return Math.ceil(cap * t.minFraction - 1e-9)
}

/** The tier a number of points reaches at a level (the highest unlocked one it fits). */
export function activeTier(def: SpeciesOverlayDefinition, points: number, level: number, cap: number | null = null): OverlayTier | null {
  const tiers = (def.resourcePool?.tiers ?? [])
    .map((t) => ({ t, start: tierStart(t, cap) }))
    .filter((x): x is { t: OverlayTier; start: number } => x.start !== null && (x.t.unlockAtLevel ?? 1) <= level && points >= x.start && (x.t.maxPoints === undefined || points <= x.t.maxPoints))
  return tiers.sort((a, b) => b.start - a.start || (b.t.minFraction ?? 0) - (a.t.minFraction ?? 0))[0]?.t ?? null
}

/** A scaling die at a level: the highest level key at or below it (null before the first). */
export function scalingDieAt(byLevel: Record<number, string>, level: number): string | null {
  const keys = Object.keys(byLevel)
    .map(Number)
    .filter((k) => k <= level)
    .sort((a, b) => b - a)
  return keys.length ? (byLevel[keys[0]!] ?? null) : null
}

/** The overlay's save DC formula's level part. */
export function levelScalingBonus(scaling: SpeciesOverlayDefinition['saveDcFormula']['levelScaling'], level: number): number {
  if (scaling === 'total_level') return level
  if (scaling === 'half_level') return Math.floor(level / 2)
  return proficiencyBonus(level)
}

const suppressedBy = (tags: readonly string[], map: Map<string, Suppression>) => tags.some((t) => map.has(t))

/** Words for a modifier ("+1 AC", "Resistance to fire", "Fly 30 ft"). */
export function describeModifier(m: OverlayModifier): string {
  const sign = (n: number) => (n >= 0 ? `+${n}` : `${n}`)
  switch (m.type) {
    case 'ability':
      return `${sign(m.value)} ${m.ability}${m.max ? ` (max ${m.max})` : ''}`
    case 'ac':
      return `${sign(m.value)} AC`
    case 'speed':
      return !m.mode || m.mode === 'walk' ? `${sign(m.value)} ft speed` : `${m.mode[0]!.toUpperCase()}${m.mode.slice(1)} ${m.value} ft`
    case 'save':
      return m.ability === 'all' ? `${sign(m.value)} to all saving throws` : `${sign(m.value)} to ${m.ability} saving throws`
    case 'attack':
      return `${sign(m.value)} to attack rolls`
    case 'damage':
      return `+${m.formula}${m.damageType ? ` ${m.damageType}` : ''} damage on hits`
    case 'resistance':
      return `Resistance to ${m.damageType}`
    case 'immunity':
      return `Immunity to ${m.damageType}`
    case 'vulnerability':
      return `Vulnerable to ${m.damageType}`
    case 'condition_immunity':
      return `Can't be ${m.condition}`
    case 'sense':
      return `${m.sense[0]!.toUpperCase()}${m.sense.slice(1)} ${m.range} ft`
    case 'skill':
      return `${sign(m.value)} ${m.skill}`
    case 'advantage':
      return `Advantage on ${m.on}`
    case 'disadvantage':
      return `Disadvantage on ${m.on}`
    case 'hp_max':
      return `${sign(m.value)} hit point maximum${m.perLevel ? ' per level' : ''}`
    case 'save_dc':
      return `${sign(m.value)} to the overlay's save DC`
    case 'note':
      return m.text
  }
}

const PERIOD_LABELS: Record<NonNullable<OverlayFeature['uses']>['per'], string> = {
  turn: 'turn',
  round: 'round',
  encounter: 'encounter',
  short_rest: 'short rest',
  long_rest: 'long rest',
  day: 'day'
}

export interface OverlayBearer {
  abilities: Record<AbilityKey, number>
  /** Total character level (PCs); NPCs use the level on their overlay state. */
  level?: number
  /**
   * The ability score maximum (house rule): the overlay's bonuses don't raise a score past it,
   * unless a modifier has its own `max`. Null or missing = no maximum.
   */
  maxScore?: number | null
}

type ChoiceMissing = 'ability' | 'second' | 'levelBonus'

/**
 * The ability choice's bonuses for a character at a level: the rule's own (`single` / `split`,
 * the level bonus once reached), then the steps' bonuses to `CHOICE_*` references up to the level.
 */
export function abilityChoiceBonuses(
  rule: AbilityChoiceRule,
  state: CharacterOverlayState,
  level: number,
  steps: Pick<BreedStep, 'level' | 'abilityBonuses'>[] = []
): { bonuses: ChoiceBonus[]; missing: ChoiceMissing[] } {
  const bonuses: ChoiceBonus[] = []
  const missing = new Set<ChoiceMissing>()
  const c = state.abilityChoice
  const add = (ability: OverlayAbility | null | undefined, value: number, why: string, need: ChoiceMissing) => {
    if (!value) return
    if (ability) bonuses.push({ ability, value, why })
    else missing.add(need)
  }
  if (!c) missing.add('ability')
  else if (c.mode === 'single') add(c.primaryAbility, rule.single, rule.name, 'ability')
  else {
    add(c.primaryAbility, rule.split[0], rule.name, 'ability')
    add(resolveAbilityRef('CHOICE_SECONDARY', c), rule.split[1], rule.name, 'second')
  }
  const lb = rule.levelBonus
  if (lb && level >= lb.level) add(c?.levelBonusAbility, lb.value, `${rule.name} (level ${lb.level})`, 'levelBonus')
  for (const s of steps) {
    if (s.level > level) continue
    for (const [k, v] of Object.entries(s.abilityBonuses ?? {})) {
      if (!isChoiceRef(k) || !v) continue
      if (!c) {
        missing.add(k === 'CHOICE_LEVEL_BONUS' ? 'levelBonus' : 'ability')
        continue
      }
      add(resolveAbilityRef(k, c), v, `${rule.name} (level ${s.level})`, k === 'CHOICE_LEVEL_BONUS' ? 'levelBonus' : k === 'CHOICE_SECONDARY' ? 'second' : 'ability')
    }
  }
  return { bonuses, missing: [...missing] }
}

/**
 * What the ability choice adds over levels 1–20, for labels: `single` on one ability, `split`
 * over two, and the level picks (the rule's level bonus and steps naming `CHOICE_LEVEL_BONUS`).
 */
export function choiceTotals(
  def: Pick<SpeciesOverlayDefinition, 'abilityChoice' | 'baseProgression'>,
  breed: OverlayBreed | null = null
): { single: number; split: [number, number]; levelPicks: { level: number; value: number }[] } | null {
  const rule = def.abilityChoice
  if (!rule) return null
  let single = rule.single
  let first = rule.split[0]
  let second = rule.split[1]
  const levelPicks = rule.levelBonus ? [{ ...rule.levelBonus }] : []
  for (const s of [...def.baseProgression, ...(breed?.progression ?? [])]) {
    for (const [k, v] of Object.entries(s.abilityBonuses ?? {})) {
      if (!v) continue
      if (k === 'CHOICE_PRIMARY') {
        single += v
        first += v
      } else if (k === 'CHOICE_SECONDARY') {
        single += v
        second += v
      } else if (k === 'CHOICE_LEVEL_BONUS') levelPicks.push({ level: s.level, value: v })
    }
  }
  return { single, split: [first, second], levelPicks: levelPicks.sort((a, b) => a.level - b.level) }
}

/**
 * The archetype a character's classes suggest: the first archetype that names the class with the
 * most levels ("Fighter 5 / Wizard 2" tries Fighter first), then the next class. Null when the
 * pack has no archetypes or none fits.
 */
export function suggestArchetype(def: Pick<SpeciesOverlayDefinition, 'archetypes'>, classes: string): OverlayArchetype | null {
  const list = def.archetypes ?? []
  if (!list.length || !classes.trim()) return null
  const parts = classes
    .split(/[/,;+&]|\band\b/i)
    .map((p) => p.trim())
    .filter(Boolean)
    .map((p) => ({ text: p, level: Number(/\b(\d{1,2})\b/.exec(p)?.[1] ?? 0) }))
    .sort((a, b) => b.level - a.level)
  for (const part of parts) {
    const hit = list.find((a) => (a.classes ?? []).some((cls) => mentionsName(cls, part.text)))
    if (hit) return hit
  }
  return null
}

/** Everything the overlay gives this character now. */
export function overlayView(def: SpeciesOverlayDefinition, state: CharacterOverlayState, bearer: OverlayBearer): OverlayView {
  const level = bearerLevel(state, bearer.level)
  const labels = { variant: def.labels?.variant ?? 'Variant', breed: def.labels?.breed ?? 'Breed', archetype: def.labels?.archetype ?? 'Archetype' }
  const variant = level >= def.forkLevel ? (def.variants.find((v) => v.id === state.selectedVariantId) ?? null) : null
  const needsVariant = level >= def.forkLevel && !variant && def.variants.length > 0
  const steps = def.baseProgression.filter((s) => s.level <= level)
  const milestones = variant ? variant.milestones.filter((m) => m.level <= level) : []
  const breeds = def.breeds ?? []
  const breed = breeds.find((b) => b.id === state.selectedBreedId) ?? null
  const breedSteps = breed ? breed.progression.filter((s) => s.level <= level) : []
  const archetype = (def.archetypes ?? []).find((a) => a.id === state.classArchetype) ?? null
  /** Base steps, then the breed's (a breed step wins over a base step of the same level). */
  const allSteps: BreedStep[] = [...steps, ...breedSteps].sort((a, b) => a.level - b.level)

  // What is switched off, and by what.
  const suppressedMap = new Map<string, Suppression>()
  const suppress = (tags: readonly string[], by: string) => {
    for (const t of tags) if (!suppressedMap.has(t)) suppressedMap.set(t, { tag: t, by })
  }
  const clock = def.exhaustionClock ? clockStatus(def.exhaustionClock, state) : null
  if (clock && def.exhaustionClock) for (const e of clock.effects) suppress(e.suppressesTags, `${def.exhaustionClock.name} level ${e.minExhaustionLevel}+`)
  const env = new Set(state.activeEnvironmentalTags)
  const weaknesses = def.weaknesses.map((w) => {
    const exposed = w.duration === 'while_exposed' && env.has(w.triggerTag)
    if (exposed) suppress(w.suppressesTags, w.name)
    const d = w.damageByLevel?.find((x) => x.minLevel <= level && level <= x.maxLevel)
    return {
      weakness: w,
      exposed,
      damage: d ? { formula: d.formula, damageType: d.damageType } : null,
      planeNotes: (w.planeExceptions ?? []).filter((p) => env.has(p.planeTag)).map((p) => p.note)
    }
  })
  for (const r of state.activeRoundSuppressions) suppress([r.tag], r.expiresAtTurnStartOfCombatantId ? 'until a turn starts' : 'until cleared')

  // Features, newest replacing what they improve.
  const all: OverlayFeatureView[] = []
  const add = (f: OverlayFeature, lv: number, source: OverlayFeatureView['source'], from: string) =>
    all.push({ feature: f, level: lv, source, from, suppressed: false, usesText: null, archetype: archetypePart(f.byArchetype, archetype) })
  for (const s of steps) for (const f of s.features) add(f, s.level, 'base', s.title || `Level ${s.level}`)
  for (const s of breedSteps) for (const f of s.features) add(f, s.level, 'breed', s.title || `${breed?.name ?? labels.breed} ${s.level}`)
  for (const m of milestones) for (const f of m.features) add(f, m.level, 'variant', m.title)
  const replaced = new Set(all.map((f) => f.feature.replaces).filter((x): x is string => !!x))
  const features = all
    .filter((f) => !replaced.has(f.feature.id))
    .map((f) => ({ ...f, suppressed: suppressedBy([f.feature.id, ...(f.feature.tags ?? [])], suppressedMap) }))

  const clockParts = (clock?.effects ?? [])
    .map((effect) => ({ effect, part: archetypePart(effect.byArchetype, archetype) }))
    .filter((x): x is { effect: OverlayThresholdEffect; part: ArchetypePart } => !!x.part)
  const featureMods = features.filter((f) => !f.suppressed).flatMap((f) => [...(f.feature.modifiers ?? []), ...(f.archetype?.modifiers ?? [])])
  const clockMods = clockParts.flatMap((x) => x.part.modifiers)

  // Abilities: base + step bonuses + the ability choice (up to the maximum), + modifiers (up to
  // their own max, else the maximum), then locks. A raise never lowers a score already above its limit.
  const maxScore = bearer.maxScore ?? null
  const stepBonus: Partial<Record<AbilityKey, number>> = {}
  for (const s of allSteps) {
    for (const [k, v] of Object.entries(s.abilityBonuses ?? {})) {
      if (isChoiceRef(k)) continue
      const key = ABILITY_KEY[k as OverlayAbility]
      stepBonus[key] = (stepBonus[key] ?? 0) + v
    }
  }
  const choice = def.abilityChoice ? { rule: def.abilityChoice, ...abilityChoiceBonuses(def.abilityChoice, state, level, allSteps) } : null
  for (const b of choice?.bonuses ?? []) stepBonus[ABILITY_KEY[b.ability]] = (stepBonus[ABILITY_KEY[b.ability]] ?? 0) + b.value
  const locks = def.abilityRules?.locks ?? {}
  const scoresWith = (mods: OverlayModifier[]) => {
    const scores = { ...bearer.abilities }
    const stopped = new Set<AbilityKey>()
    const raise = (key: AbilityKey, by: number, limit: number | null) => {
      const cur = scores[key]
      const next = cur + by
      if (by > 0 && limit !== null && next > limit) {
        scores[key] = Math.max(cur, limit)
        stopped.add(key)
      } else scores[key] = next
    }
    for (const [key, by] of Object.entries(stepBonus) as [AbilityKey, number][]) raise(key, by, maxScore)
    for (const m of mods) if (m.type === 'ability') raise(ABILITY_KEY[m.ability], m.value, m.max !== undefined ? m.max : maxScore)
    for (const [k, v] of Object.entries(locks)) scores[ABILITY_KEY[k as OverlayAbility]] = v
    return { scores, stopped }
  }

  // Resource pool and tier. A cap worked out from the character reads the scores without the
  // tier's own modifiers (the tier depends on the cap).
  let resource: OverlayView['resource'] = null
  let tierMods: OverlayModifier[] = []
  if (def.resourcePool) {
    const pool = def.resourcePool
    const scores = pool.capacity ? scoresWith([...featureMods, ...clockMods]).scores : bearer.abilities
    const cap = resourceCap(def, level, variant, { abilities: scores, state })
    const points = state.currentResourcePoints
    const tier = activeTier(def, points, level, cap)
    const tierSuppressed = !!tier && suppressedBy([BUILT_IN_TAGS.tiers, tier.id], suppressedMap)
    if (tier && !tierSuppressed) tierMods = tier.modifiers ?? []
    resource = {
      id: pool.id,
      name: pool.name,
      decayRule: pool.decayRule ?? '',
      cap,
      points,
      tier,
      tierSuppressed,
      tiers: (pool.tiers ?? []).filter((t) => (t.unlockAtLevel ?? 1) <= level),
      ability: pool.capacity ? capacityAbility(def, state, scores) : null,
      abilityOptions: pool.capacity?.pick === 'chosen' ? capacityAbilities(def, state) : [],
      gain: pool.gain ?? null,
      overflow: pool.overflow ?? null
    }
  }

  const modifiers = [...featureMods, ...tierMods, ...clockMods]
  const { scores: abilities, stopped: capped } = scoresWith(modifiers)
  const abilityChanges = (Object.keys(ABILITY_KEY) as OverlayAbility[])
    .map((a) => ({
      ability: a,
      base: bearer.abilities[ABILITY_KEY[a]],
      value: abilities[ABILITY_KEY[a]],
      locked: locks[a] !== undefined,
      /** A bonus stopped at the maximum. */
      capped: locks[a] === undefined && capped.has(ABILITY_KEY[a])
    }))
    .filter((x) => x.value !== x.base || x.locked || x.capped)

  const subs = def.abilityRules?.substitutions
  const unlocked = !!subs && level >= subs.unlockAtLevel
  const substitutions = unlocked && subs ? { hp: subs.hpPerLevelAbility, concentration: subs.concentrationAbility, conSave: subs.conSaveAbility } : null
  const conRemoved = unlocked && !!subs?.removesConScore

  // Natural armor, DR and healing: the latest step that sets each.
  const latest = <K extends 'naturalArmorBase' | 'dr' | 'fastHealingOrRegen'>(key: K) => [...allSteps].reverse().find((s) => s[key] !== undefined)?.[key]
  const dexMod = abilityMod(abilities.dex)
  const naBase = latest('naturalArmorBase')
  const naturalArmor = naBase !== undefined ? { base: naBase, ac: naBase + dexMod, suppressed: suppressedMap.has(BUILT_IN_TAGS.naturalArmor) } : null
  const drStep = latest('dr')
  const dr = drStep ? { ...drStep, suppressed: suppressedMap.has(BUILT_IN_TAGS.dr) } : null
  const heal = latest('fastHealingOrRegen')
  const healing = heal ? { ...heal, suppressed: suppressedMap.has(heal.tag) } : null

  const totals: OverlayTotals = { ac: 0, attack: 0, saveDc: 0, walk: 0, speeds: {}, saves: {}, hpMax: 0 }
  const traits: string[] = []
  for (const m of modifiers) {
    switch (m.type) {
      case 'ability':
        break
      case 'ac':
        totals.ac += m.value
        break
      case 'attack':
        totals.attack += m.value
        break
      case 'save_dc':
        totals.saveDc += m.value
        break
      case 'speed':
        if (!m.mode || m.mode === 'walk') totals.walk += m.value
        else totals.speeds[m.mode] = Math.max(totals.speeds[m.mode] ?? 0, m.value)
        break
      case 'save': {
        const k = m.ability === 'all' ? 'all' : ABILITY_KEY[m.ability]
        totals.saves[k] = (totals.saves[k] ?? 0) + m.value
        break
      }
      case 'hp_max':
        totals.hpMax += m.perLevel ? m.value * level : m.value
        break
      default:
        traits.push(describeModifier(m))
    }
  }

  const saveAbility = resolveAbilityRef(def.saveDcFormula.ability, state.abilityChoice) ?? def.saveDcFormula.fallbackAbility ?? null
  const saveDc = def.saveDcFormula.base + levelScalingBonus(def.saveDcFormula.levelScaling, level) + (saveAbility ? abilityMod(abilities[ABILITY_KEY[saveAbility]]) : 0) + totals.saveDc
  const dice = (def.scalingDice ?? [])
    .map((d) => ({ id: d.id, name: d.name, formula: scalingDieAt(d.byLevel, level) }))
    .filter((d): d is { id: string; name: string; formula: string } => d.formula !== null)

  const levels = [
    ...def.baseProgression.map((s) => ({ level: s.level, title: s.title || `Level ${s.level}` })),
    ...(breed?.progression ?? []).map((s) => ({ level: s.level, title: s.title || `${breed!.name} ${s.level}` })),
    ...(variant?.milestones ?? []).map((m) => ({ level: m.level, title: m.title })),
    ...(def.abilityChoice?.levelBonus ? [{ level: def.abilityChoice.levelBonus.level, title: `${def.abilityChoice.name}: +${def.abilityChoice.levelBonus.value} to an ability` }] : [])
  ]
    .filter((x) => x.level > level)
    .sort((a, b) => a.level - b.level)
  const knownTags = [...new Set(def.weaknesses.flatMap((w) => [w.triggerTag, ...(w.planeExceptions ?? []).map((p) => p.planeTag)]))]

  for (const f of features) f.usesText = usesText(f.feature, level, abilities)

  return {
    def,
    level,
    labels,
    variant,
    needsVariant,
    breed,
    needsBreed: breeds.length > 0 && !breed,
    breedSteps,
    archetype,
    needsArchetype: (def.archetypes?.length ?? 0) > 0 && !archetype,
    abilityChoice: choice,
    clockParts,
    steps,
    milestones,
    next: levels[0] ?? null,
    features,
    suppressed: [...suppressedMap.values()],
    abilities,
    abilityChanges,
    conRemoved,
    substitutions,
    substitutionsAt: subs && !unlocked ? subs.unlockAtLevel : null,
    saveDc,
    saveAbility,
    naturalArmor,
    dr,
    healing,
    resource,
    clock,
    weaknesses,
    modifiers,
    dice,
    totals,
    traits,
    languages: def.languagesAdded ?? [],
    knownTags
  }
}

function usesText(f: OverlayFeature, level: number, abilities: Record<AbilityKey, number>): string | null {
  if (!f.uses) return null
  const c = f.uses.count
  const n = typeof c === 'number' ? c : c === 'proficiency' ? proficiencyBonus(level) : Math.max(1, abilityMod(abilities[ABILITY_KEY[c]]))
  return `${n} / ${PERIOD_LABELS[f.uses.per]}`
}

/** "CHA" → "Charisma". */
export const abilityName = (a: OverlayAbility) => ABILITY_NAMES[a]

/** Words for an ability or a reference to the ability choice ("Gift: first ability"). */
export function abilityRefLabel(ref: AbilityRef | string, choiceName = 'Ability choice'): string {
  if (ref === 'CHOICE_PRIMARY') return `${choiceName}: first ability`
  if (ref === 'CHOICE_SECONDARY') return `${choiceName}: second ability`
  if (ref === 'CHOICE_LEVEL_BONUS') return `${choiceName}: picked ability`
  return ref
}

/* ------------------------------ on the sheet ------------------------------ */

/**
 * Armor Class with the overlay: natural armor (base + full DEX, a shield on top) when it beats
 * the computed AC, plus AC modifiers. `computed` is the AC without the overlay.
 */
export function overlayArmorClass(view: OverlayView, computed: number, shield = 0): number {
  const natural = view.naturalArmor && !view.naturalArmor.suppressed ? view.naturalArmor.ac + shield : -Infinity
  return Math.max(computed, natural) + view.totals.ac
}

/**
 * A character's worked-out Armor Class with their overlay: the armor uses the overlay's ability
 * scores, then `overlayArmorClass`. Without an overlay (or its pack) it is `armorClass`.
 */
export function characterArmorClass(
  pc: Pick<CharacterRecord, 'abilities' | 'sheet' | 'level' | 'overlay'>,
  edition: GameRules,
  rules: ActiveRules,
  def: SpeciesOverlayDefinition | null
): number {
  if (!def || !pc.overlay || pc.overlay.overlayId !== def.id) return armorClass(pc, edition, rules).ac
  const view = overlayView(def, pc.overlay, { abilities: pc.abilities, level: pc.level, maxScore: abilityScoreMax(rules, 'pc') })
  return overlayArmorClass(view, armorClass({ ...pc, abilities: view.abilities }, edition, rules).ac, pc.sheet.armor.shield)
}

/**
 * The armor section's numbers with the overlay: the armor worked out with the overlay's ability
 * scores (`base`) and the final AC, with a note on what the overlay added.
 */
export function overlayArmorBreakdown(
  pc: Pick<CharacterRecord, 'abilities' | 'sheet' | 'level'>,
  edition: GameRules,
  rules: ActiveRules,
  view: OverlayView | null
): { base: ReturnType<typeof armorClass>; ac: number; note: string | null } {
  if (!view) {
    const base = armorClass(pc, edition, rules)
    return { base, ac: base.ac, note: null }
  }
  const base = armorClass({ ...pc, abilities: view.abilities }, edition, rules)
  const ac = overlayArmorClass(view, base.ac, pc.sheet.armor.shield)
  const n = view.naturalArmor
  const natural = n && !n.suppressed && n.ac + pc.sheet.armor.shield > base.ac
  const parts = [
    natural ? `natural armor ${n.ac}${pc.sheet.armor.shield ? ` + shield ${pc.sheet.armor.shield}` : ''}` : null,
    view.totals.ac ? `${view.totals.ac > 0 ? '+' : ''}${view.totals.ac} AC` : null
  ].filter((p): p is string => p !== null)
  return { base, ac, note: parts.length ? `${view.def.name}: ${parts.join(', ')}` : null }
}

const SAVE_ABILITY_35: Record<string, AbilityKey> = { fort: 'con', ref: 'dex', will: 'wis' }

/**
 * Saving throws with the overlay: its ability scores (CON saves with the substitute ability once
 * unlocked), then its save bonuses. Without an overlay it is `savingThrows`.
 */
export function characterSaves(
  pc: Pick<CharacterRecord, 'abilities' | 'sheet' | 'level'>,
  edition: GameRules,
  rules: ActiveRules,
  view: OverlayView | null
): SaveLine[] {
  if (!view) return savingThrows(pc, edition, rules)
  const sub = view.substitutions?.conSave
  const abilities = sub ? { ...view.abilities, con: view.abilities[ABILITY_KEY[sub]] } : view.abilities
  const all = view.totals.saves.all ?? 0
  return savingThrows({ ...pc, abilities }, edition, rules).map((s) => {
    const k = edition === '3.5e' ? SAVE_ABILITY_35[s.key] : (s.key as AbilityKey)
    return { ...s, value: s.value + all + (k ? (view.totals.saves[k] ?? 0) : 0) }
  })
}

/** The ability hit points per level use: the overlay's substitute once unlocked, else CON. */
export function hpAbility(view: OverlayView | null): AbilityKey {
  const s = view?.substitutions?.hp
  return s ? ABILITY_KEY[s] : 'con'
}

/** The ability a Constitution save is made with (concentration has its own substitute). */
export function conSaveAbility(view: OverlayView | null, concentration = false): AbilityKey {
  const s = concentration ? (view?.substitutions?.concentration ?? view?.substitutions?.conSave) : view?.substitutions?.conSave
  return s ? ABILITY_KEY[s] : 'con'
}

/* -------------------------------- in combat -------------------------------- */

const FORMULA = /^\s*(\d{0,3}[dD]\d{1,4}(\s*[+-]\s*\d{1,4})?|\d{1,4})\s*$/

/** Rolls a pack formula ("2d6+1", "5"); null when it is words the app can't roll. */
export function rollOverlayFormula(formula: string, rng?: Rng): number | null {
  if (!FORMULA.test(formula)) return null
  return Math.max(0, roll(formula.replace(/\s+/g, '').toLowerCase(), { rng }).total)
}

export interface TurnStartEffects {
  /** Points the resource pool gains at the start of the turn (0 = none). */
  gain: number
  /** Hit points regained (fast healing / regeneration); null when none applies. */
  heal: { amount: number; tag: HealingTag } | null
  /** Healing that is off this turn, and why. */
  healBlocked: string | null
  /** Damage from weaknesses the bearer is exposed to. */
  damage: { weakness: string; amount: number; damageType: string }[]
  /** Healing or damage written in words: the DM applies it. */
  manual: string[]
}

/**
 * What happens at the start of the bearer's turn: fast healing or regeneration (needs at least
 * 1 hit point and not switched off) and damage from weaknesses it is exposed to.
 */
export function turnStartEffects(view: OverlayView, hp: { current: number; max: number }, rng?: Rng): TurnStartEffects {
  const out: TurnStartEffects = { gain: view.resource?.gain?.perTurn ?? 0, heal: null, healBlocked: null, damage: [], manual: [] }
  const h = view.healing
  if (h) {
    const label = h.tag === 'regeneration' ? 'Regeneration' : 'Fast healing'
    const by = view.suppressed.find((s) => s.tag === h.tag)
    if (h.suppressed) out.healBlocked = `${label} is off (${by?.by ?? 'suppressed'})`
    else if (hp.current > 0 && hp.current < hp.max) {
      const amount = rollOverlayFormula(h.value, rng)
      if (amount === null) out.manual.push(`${label}: ${h.value}`)
      else if (amount > 0) out.heal = { amount: Math.min(amount, hp.max - hp.current), tag: h.tag }
    }
  }
  for (const w of view.weaknesses) {
    if (!w.exposed || !w.damage) continue
    const amount = rollOverlayFormula(w.damage.formula, rng)
    if (amount === null) out.manual.push(`${w.weakness.name}: ${w.damage.formula} ${w.damage.damageType}`)
    else out.damage.push({ weakness: w.weakness.name, amount, damageType: w.damage.damageType })
  }
  return out
}

/** Adds (or takes away) points of the bearer's pool; `overflows` lists the releases past the cap. */
export function gainResource(view: OverlayView, state: CharacterOverlayState, amount: number): { state: CharacterOverlayState; overflows: number[] } {
  const res = view.resource
  if (!res || !amount) return { state, overflows: [] }
  const r = addPoolPoints(state.currentResourcePoints, amount, res.cap, res.overflow ?? undefined)
  return { state: { ...state, currentResourcePoints: r.points }, overflows: r.overflows }
}

/** A die `times` over: "1d8" × 6 → "6d8", "1d6+1" × 3 → "3d6+3", "4" × 2 → "8" (null for words). */
export function multiplyDice(formula: string, times: number): string | null {
  const n = Math.max(1, Math.min(999, Math.round(times)))
  const t = formula.replace(/\s+/g, '').toLowerCase()
  const flat = /^(\d{1,4})$/.exec(t)
  if (flat) return String(Number(flat[1]) * n)
  const m = /^(\d{0,3})d(\d{1,4})([+-]\d{1,4})?$/.exec(t)
  if (!m) return null
  const count = Math.min(999, (m[1] ? Number(m[1]) : 1) * n)
  const mod = m[3] ? Number(m[3]) * n : 0
  const modText = mod ? `${mod > 0 ? '+' : '-'}${Math.min(9999, Math.abs(mod))}` : ''
  return `${count}d${m[2]}${modText}`
}

export interface OverflowResult {
  /** One line for the toast and the session log. */
  text: string
  damage: { amount: number; formula: string; damageType: string } | null
  /** The bearer's share of the damage (0 = none). */
  self: number
  /** The bearer's save DC; null without one. */
  dc: number | null
  resetTo: number
}

/** What a release of `points` past the cap does: the damage rolled per point, the bearer's share and save. */
export function overflowResult(view: OverlayView, bearerName: string, points: number, rng?: Rng): OverflowResult | null {
  const res = view.resource
  const o = res?.overflow
  if (!res || !o) return null
  const die = o.diePerPoint ? view.dice.find((d) => d.id === o.diePerPoint) : undefined
  const formula = die ? multiplyDice(die.formula, points) : null
  const amount = formula ? rollOverlayFormula(formula, rng) : null
  const damage = formula && amount !== null ? { amount, formula, damageType: o.damageType ?? '' } : null
  const self = damage ? (o.selfDamage === 'full' ? damage.amount : o.selfDamage === 'half' ? Math.floor(damage.amount / 2) : 0) : 0
  const dc = o.selfSave ? o.selfSave.base + o.selfSave.perPoint * points : null
  const resetTo = Math.max(0, Math.min(res.cap ?? Infinity, o.resetTo ?? 0))
  const parts = [`${bearerName}: ${o.name} — ${points} ${res.name} released`]
  if (damage) parts.push(`${damage.amount}${damage.damageType ? ` ${damage.damageType}` : ''} damage (${damage.formula})`)
  else if (die) parts.push(`${points} × ${die.name}`)
  if (self) parts.push(`${bearerName} takes ${self}`)
  if (dc !== null && o.selfSave) parts.push(`DC ${dc} ${o.selfSave.ability} save`)
  parts.push(`${res.name} back to ${resetTo}`)
  return { text: parts.join(' · '), damage, self, dc, resetTo }
}

/**
 * Game time passing for a bearer's pool: the timed gain (`gain.everyHours`) with the cap worked
 * out for the character now. Releases past the cap are listed in `overflows`.
 */
export function poolTimeStep(
  def: SpeciesOverlayDefinition,
  state: CharacterOverlayState,
  minutes: number,
  bearer: OverlayBearer
): { state: CharacterOverlayState; gained: number; overflows: number[]; view: OverlayView } {
  const view = overlayView(def, state, bearer)
  const r = stepPoolTime(def.resourcePool, state, minutes, view.resource?.cap ?? null)
  return { ...r, view }
}

/** Suppressions that end when this combatant's turn starts are dropped. */
export function expireSuppressions(state: CharacterOverlayState, combatantId: string): CharacterOverlayState {
  const left = state.activeRoundSuppressions.filter((s) => s.expiresAtTurnStartOfCombatantId !== combatantId)
  return left.length === state.activeRoundSuppressions.length ? state : { ...state, activeRoundSuppressions: left }
}

/**
 * A weakness was triggered (hit by silver, stepped into sunlight…): exposure weaknesses toggle
 * their environment tag; "until its next turn" ones switch their tags off until the bearer's
 * next turn starts (`bearerId`; '' outside combat = until cleared). Returns the damage to roll.
 */
export function triggerWeakness(
  def: SpeciesOverlayDefinition,
  state: CharacterOverlayState,
  weaknessId: string,
  bearerId: string,
  level: number
): { state: CharacterOverlayState; damage: { formula: string; damageType: string } | null } {
  const w = def.weaknesses.find((x) => x.id === weaknessId)
  if (!w) return { state, damage: null }
  const d = w.damageByLevel?.find((x) => x.minLevel <= level && level <= x.maxLevel)
  const damage = d ? { formula: d.formula, damageType: d.damageType } : null
  if (w.duration === 'while_exposed') {
    const on = state.activeEnvironmentalTags.includes(w.triggerTag)
    const tags = on ? state.activeEnvironmentalTags.filter((t) => t !== w.triggerTag) : [...state.activeEnvironmentalTags, w.triggerTag]
    return { state: { ...state, activeEnvironmentalTags: tags }, damage: on ? null : damage }
  }
  if (w.duration === 'until_next_turn' && w.suppressesTags.length) {
    const keep = state.activeRoundSuppressions.filter((s) => !(w.suppressesTags.includes(s.tag) && s.expiresAtTurnStartOfCombatantId === bearerId))
    const added = w.suppressesTags.map((tag) => ({ tag, expiresAtTurnStartOfCombatantId: bearerId }))
    return { state: { ...state, activeRoundSuppressions: [...keep, ...added] }, damage }
  }
  return { state, damage }
}

/** The exhaustion clock's restraint roll: at or below failMax fails, at or above passMin holds. */
export function restraintResult(rollValue: number, rule: { failMax: number; passMin: number }): 'fail' | 'pass' | 'neither' {
  if (rollValue <= rule.failMax) return 'fail'
  if (rollValue >= rule.passMin) return 'pass'
  return 'neither'
}

/** One line for party cards and combat rows: "Thornbound 5 · Bramble warden · Sap 3/4 (Budding)". */
export function overlaySummary(view: OverlayView): string {
  const parts = [`${view.def.name} ${view.level}`]
  if (view.breed) parts.push(view.breed.name)
  if (view.variant) parts.push(view.variant.name)
  if (view.resource) parts.push(`${view.resource.name} ${view.resource.points}${view.resource.cap !== null ? `/${view.resource.cap}` : ''}${view.resource.tier ? ` (${view.resource.tier.name})` : ''}`)
  return parts.join(' · ')
}
