/**
 * Species adjustment overlays (Phase 17): data-driven packs that sit on top of a character's
 * species and classes and scale with total character level (1–20). The format is
 * `realmforge.species_overlay/1`, published as a JSON Schema in
 * `schemas/realmforge_species_overlay_v1.schema.json`; `validateOverlay` accepts exactly what
 * the schema accepts (and warns about fields it doesn't know). Nothing about a particular
 * overlay is built into the app: everything below reads the pack.
 *
 * This module also holds the character's overlay state (`CharacterOverlayState`) and the
 * exhaustion clock, which Main runs on the campaign's game clock.
 */

export const OVERLAY_SCHEMA = 'realmforge.species_overlay/1'
export const OVERLAY_SCHEMA_ID = 'https://realmforge.app/schemas/species_overlay/1'

export const OVERLAY_ABILITIES = ['STR', 'DEX', 'CON', 'INT', 'WIS', 'CHA'] as const
export type OverlayAbility = (typeof OVERLAY_ABILITIES)[number]
export const SUBSTITUTE_ABILITIES = ['CHA', 'WIS', 'INT'] as const
export type SubstituteAbility = (typeof SUBSTITUTE_ABILITIES)[number]

export const OVERLAY_CATEGORIES = ['cursed', 'planar', 'spiritual', 'template'] as const
export type OverlayCategory = (typeof OVERLAY_CATEGORIES)[number]
export const LEVEL_SCALINGS = ['total_level', 'half_level', 'proficiency'] as const
export type LevelScaling = (typeof LEVEL_SCALINGS)[number]
export const SPIKE_TYPES = ['major', 'minor', 'fork'] as const
export type SpikeType = (typeof SPIKE_TYPES)[number]
export const WEAKNESS_DURATIONS = ['while_exposed', 'until_next_turn', 'instant'] as const
export type WeaknessDuration = (typeof WEAKNESS_DURATIONS)[number]
export const HEALING_TAGS = ['fast_healing', 'regeneration'] as const
export type HealingTag = (typeof HEALING_TAGS)[number]
/** A variant milestone may sit at any total level (1–20). */
export type MilestoneLevel = number
/** What happens when the exhaustion clock reaches its last level. */
export const MAX_LEVEL_OUTCOMES = ['torpor', 'soul_consumption'] as const
export type MaxLevelOutcomeType = (typeof MAX_LEVEL_OUTCOMES)[number]
export const SANCTUARY_PLANES = ['material', 'plane_of_shadow'] as const
export type SanctuaryPlane = (typeof SANCTUARY_PLANES)[number]

export const FEATURE_ACTIVATIONS = ['passive', 'action', 'bonus_action', 'reaction', 'free', 'special'] as const
export type FeatureActivation = (typeof FEATURE_ACTIVATIONS)[number]
export const USE_PERIODS = ['turn', 'round', 'encounter', 'short_rest', 'long_rest', 'day'] as const
export type UsePeriod = (typeof USE_PERIODS)[number]
export const SPEED_MODES = ['walk', 'fly', 'climb', 'swim', 'burrow'] as const
export type SpeedMode = (typeof SPEED_MODES)[number]
/** An ability choice: the whole bonus on one ability, or split over two. */
export const ABILITY_CHOICE_MODES = ['single', 'split'] as const
export type AbilityChoiceMode = (typeof ABILITY_CHOICE_MODES)[number]
/**
 * Abilities a pack names through the character's ability choice: the first ability, the second
 * of a split (the first again with a single choice) and the ability picked for the level bonus.
 */
export const CHOICE_REFS = ['CHOICE_PRIMARY', 'CHOICE_SECONDARY', 'CHOICE_LEVEL_BONUS'] as const
export type ChoiceRef = (typeof CHOICE_REFS)[number]
/** An ability, or one the character's ability choice decides. */
export type AbilityRef = OverlayAbility | ChoiceRef
export const ABILITY_REFS: readonly AbilityRef[] = [...OVERLAY_ABILITIES, ...CHOICE_REFS]
export const isChoiceRef = (v: unknown): v is ChoiceRef => (CHOICE_REFS as readonly unknown[]).includes(v)
/** How a pool's capacity picks among its abilities: the best modifier, or the one the character chose. */
export const CAPACITY_PICKS = ['best', 'chosen'] as const
export type CapacityPick = (typeof CAPACITY_PICKS)[number]
/** How much of an overflow's damage the bearer takes. */
export const SELF_DAMAGE = ['none', 'half', 'full'] as const
export type SelfDamage = (typeof SELF_DAMAGE)[number]

/** Tags the app gives built-in parts of an overlay, so thresholds and weaknesses can switch them off. */
export const BUILT_IN_TAGS = {
  tiers: 'resource_tiers',
  naturalArmor: 'natural_armor',
  dr: 'damage_reduction'
} as const

/* --------------------------------- types --------------------------------- */

/**
 * A mechanical effect of a feature or a resource tier. The app adds the ones it can count
 * (abilities, AC, speed, saves, attack, DC, HP) and lists the rest on the character.
 */
export type OverlayModifier =
  | { type: 'ability'; ability: OverlayAbility; value: number; max?: number }
  | { type: 'ac'; value: number }
  /** Walking speed is raised by `value`; any other mode is gained at `value` feet. */
  | { type: 'speed'; value: number; mode?: SpeedMode }
  | { type: 'save'; ability: OverlayAbility | 'all'; value: number }
  | { type: 'attack'; value: number }
  | { type: 'damage'; formula: string; damageType?: string }
  | { type: 'resistance' | 'immunity' | 'vulnerability'; damageType: string }
  | { type: 'condition_immunity'; condition: string }
  | { type: 'sense'; sense: string; range: number }
  | { type: 'skill'; skill: string; value: number }
  | { type: 'advantage' | 'disadvantage'; on: string }
  /** Hit point maximum: `value`, or `value` per total level with `perLevel`. */
  | { type: 'hp_max'; value: number; perLevel?: boolean }
  /** Added to the overlay's save DC. */
  | { type: 'save_dc'; value: number }
  | { type: 'note'; text: string }

export type OverlayModifierType = OverlayModifier['type']
export const MODIFIER_TYPES: readonly OverlayModifierType[] = [
  'ability',
  'ac',
  'speed',
  'save',
  'attack',
  'damage',
  'resistance',
  'immunity',
  'vulnerability',
  'condition_immunity',
  'sense',
  'skill',
  'advantage',
  'disadvantage',
  'hp_max',
  'save_dc',
  'note'
]

/** A feature gained at a progression step or a variant milestone. */
export interface OverlayFeature {
  id: string
  name: string
  description: string
  /** Tags a weakness, an exhaustion threshold or a round suppression can switch off. */
  tags?: string[]
  activation?: FeatureActivation
  /** Resource points it costs. */
  cost?: number
  /** Uses per period: a number, the proficiency bonus or an ability modifier (at least 1). */
  uses?: { count: number | 'proficiency' | OverlayAbility; per: UsePeriod }
  /** A saving throw against the overlay's save DC. */
  save?: { ability: OverlayAbility; onSuccess?: string }
  damage?: { formula: string; damageType: string }
  range?: string
  modifiers?: OverlayModifier[]
  /** Id of an earlier feature this one improves: only the newer one is listed. */
  replaces?: string
  /** How it works for each archetype (keys are archetype ids). */
  byArchetype?: ByArchetype
}

/**
 * What a feature or an exhaustion threshold does for a character of one archetype: text shown
 * with it and modifiers added while it is in force. Keys are the definition's archetype ids.
 */
export type ByArchetype = Record<string, { description?: string; modifiers?: OverlayModifier[] }>

/**
 * A stage of the resource pool. It starts at `minPoints`, or at a share of the pool's cap
 * (`minFraction`: 0.5 = half full, rounded up; 1 = full); the highest stage reached counts.
 */
export interface OverlayTier {
  id: string
  name: string
  minPoints?: number
  minFraction?: number
  maxPoints?: number
  /** Level it unlocks at (1 when left out). */
  unlockAtLevel: number
  modifiers: OverlayModifier[]
  description: string
}

/**
 * A pool cap worked out from the character: `base` + the ability modifier (the best of
 * `abilities`, or the one the character chose) + the proficiency bonus with `proficiency`
 * + `perLevel` × total level (rounded down), kept between `min` and `max`.
 */
export interface PoolCapacity {
  base?: number
  abilities?: AbilityRef[]
  pick?: CapacityPick
  proficiency?: boolean
  perLevel?: number
  min?: number
  max?: number
}

/** Points the pool gains by itself: at the start of each of the bearer's turns in combat, and every so many hours. */
export interface PoolGain {
  perTurn?: number
  everyHours?: number
  /** Points per `everyHours` (1 when left out). */
  amount?: number
  description?: string
}

/**
 * What happens when the pool goes past its cap: the points are released (the app says so and
 * rolls `diePerPoint` once per point, the id of one of the pack's scaling dice), then the pool
 * drops to `resetTo`. `selfDamage` is the bearer's share of that damage; `selfSave` a save the
 * bearer makes (DC `base` + `perPoint` × points).
 */
export interface PoolOverflow {
  name: string
  description: string
  resetTo?: number
  diePerPoint?: string
  damageType?: string
  selfDamage?: SelfDamage
  selfSave?: { ability: OverlayAbility; base: number; perPoint: number }
}

export interface OverlayResourcePool {
  id: string
  name: string
  decayRule?: string
  /** Caps by level (keys "1"–"20"; the highest key at or below the level counts). */
  baseCapsByLevel?: Record<number, number>
  /** A cap worked out from the character (used instead of `baseCapsByLevel`). */
  capacity?: PoolCapacity
  gain?: PoolGain
  overflow?: PoolOverflow
  tiers?: OverlayTier[]
}

/** A die that grows with total level, e.g. 1d4 at 1st, 1d6 at 5th (keys "1"–"20"). */
export interface ScalingDie {
  id: string
  name: string
  byLevel: Record<number, string>
}

export interface OverlayThresholdEffect {
  minExhaustionLevel: number
  suppressesTags: string[]
  description: string
  byArchetype?: ByArchetype
}

export interface MaxLevelOutcome {
  type: MaxLevelOutcomeType
  /** Soul consumption: hours at the last level before the outcome is fatal (none = at once). */
  graceHoursBeforeFatal?: number
  recoveryRequirement?: string
  fatalNote?: string
}

export interface ExhaustionClock {
  id: string
  name: string
  /** Hours without feeding before the first level. */
  initialGraceHours: number
  /** Hours between later levels. */
  stepHours: number
  clearedByLongRest: false
  clearRule: string
  /** The clock's last level (stasis, or the countdown of a fatal outcome). */
  maxLevelBeforeStasis: number
  thresholdEffects: OverlayThresholdEffect[]
  frenzyRule?: {
    triggerSummary: string
    restraintRoll: { die: '1d20'; failMax: number; passMin: number }
    failEffect: string
  }
  maxLevelOutcome?: MaxLevelOutcome
}

export interface OverlayWeakness {
  id: string
  name: string
  triggerTag: string
  suppressesTags: string[]
  duration: WeaknessDuration
  damageByLevel?: Array<{ minLevel: number; maxLevel: number; formula: string; damageType: string }>
  planeExceptions?: Array<{ planeTag: string; note: string }>
  description: string
}

export interface ProgressionStep {
  level: number
  spikeType: SpikeType
  title?: string
  /** Bonuses to abilities, or to the abilities the character's ability choice names (`CHOICE_*`). */
  abilityBonuses?: Partial<Record<AbilityRef, number>>
  /** Natural armor: base + the full DEX modifier (no cap). */
  naturalArmorBase?: number
  dr?: { value: number; bypass: string; apexBonus?: number }
  fastHealingOrRegen?: { value: string; tag: HealingTag }
  features: OverlayFeature[]
}

export interface OverlayVariant {
  id: string
  name: string
  role: string
  resourceCapBonusPerLevelAbove8?: number
  resourceCapMax?: number
  milestones: Array<{ level: MilestoneLevel; title: string; features: OverlayFeature[] }>
}

/** A progression step of a breed: like a base step, the spike type is optional. */
export type BreedStep = Omit<ProgressionStep, 'spikeType'> & { spikeType?: SpikeType }

/** A breed chosen when the overlay is taken; its steps add to the base progression. */
export interface OverlayBreed {
  id: string
  name: string
  description?: string
  progression: BreedStep[]
}

/** A class archetype; features and exhaustion thresholds can work differently for each. */
export interface OverlayArchetype {
  id: string
  name: string
  description?: string
  /** Class names that suggest it (the character's class with the most levels counts). */
  classes?: string[]
}

/**
 * An ability bonus the character places: the whole `single` bonus on one ability, or `split`
 * over two different abilities, plus an optional bonus at a level to an ability they pick.
 */
export interface AbilityChoiceRule {
  name: string
  description?: string
  single: number
  split: [number, number]
  levelBonus?: { level: number; value: number }
}

/** What the pack calls its choices on character sheets. */
export interface OverlayLabels {
  variant?: string
  breed?: string
  archetype?: string
}

export interface SpeciesOverlayDefinition {
  schema: typeof OVERLAY_SCHEMA
  id: string
  /** The pack's own version number (shown; the app doesn't compare it). */
  version?: number
  name: string
  category: OverlayCategory
  loreSummary: string
  labels?: OverlayLabels
  languagesAdded?: string[]
  abilityChoice?: AbilityChoiceRule
  breeds?: OverlayBreed[]
  archetypes?: OverlayArchetype[]
  scalingDice?: ScalingDie[]
  /** `ability` may be one the ability choice names; `fallbackAbility` counts until it is chosen (NPCs too). */
  saveDcFormula: { base: number; levelScaling: LevelScaling; ability: AbilityRef; fallbackAbility?: OverlayAbility }
  abilityRules?: {
    locks?: Partial<Record<OverlayAbility, number>>
    substitutions?: {
      hpPerLevelAbility?: SubstituteAbility
      concentrationAbility?: SubstituteAbility
      conSaveAbility?: SubstituteAbility
      unlockAtLevel: number
      removesConScore?: boolean
    }
  }
  resourcePool?: OverlayResourcePool
  exhaustionClock?: ExhaustionClock
  weaknesses: OverlayWeakness[]
  baseProgression: ProgressionStep[]
  forkLevel: number
  variants: OverlayVariant[]
}

/** Where a character placed the overlay's ability choice. */
export interface AbilityChoiceState {
  mode: AbilityChoiceMode
  primaryAbility: OverlayAbility
  /** The second ability of a split (different from the first). */
  secondaryAbility?: OverlayAbility
  /** The ability that takes the level bonus once it is reached. */
  levelBonusAbility?: OverlayAbility
}

/** The overlay on one character (PC, NPC or a monster in combat). */
export interface CharacterOverlayState {
  /** The overlay's `id` (not a database id), so re-imported packs keep their bearers. */
  overlayId: string
  selectedVariantId?: string | null
  abilityChoice?: AbilityChoiceState
  selectedBreedId?: string | null
  /** One of the definition's archetype ids. */
  classArchetype?: string | null
  currentResourcePoints: number
  /** Hours counted towards the pool's next timed gain. */
  resourceHours?: number
  /** The ability the pool's capacity uses, when the pack lets the character choose. */
  resourceAbility?: OverlayAbility | null
  hoursSinceLastFed: number
  overlayExhaustionLevel: number
  activeEnvironmentalTags: string[]
  activeRoundSuppressions: Array<{ tag: string; expiresAtTurnStartOfCombatantId: string }>
  sanctuaryLocations?: Array<{ name: string; plane: SanctuaryPlane }>
  customNotes?: string
  /** Hours spent at the clock's last level (counts towards a fatal outcome). */
  hoursAtMaxLevel?: number
  /** Total character level of an NPC or monster (PCs use their own level). */
  level?: number
}

/** World content: an imported overlay pack. */
export interface SpeciesOverlayRecord {
  id: string
  worldId: string
  /** The definition's `id`. */
  key: string
  name: string
  definition: SpeciesOverlayDefinition
  createdAt: number
  updatedAt: number
}

/* ------------------------------- validation ------------------------------- */

export interface OverlayValidation {
  overlay: SpeciesOverlayDefinition | null
  errors: string[]
  warnings: string[]
}

export const ID_PATTERN = /^[a-z0-9][a-z0-9_-]{0,63}$/
export const TAG_PATTERN = /^[a-z0-9][a-z0-9_-]{0,63}$/
const DICE_FORMULA = /^\s*\d{0,3}[dD]\d{1,4}(\s*[+-]\s*\d{1,4})?\s*$|^\s*\d{1,4}\s*$/

const MAX = { short: 120, medium: 400, long: 8000, list: 100 }

type Json = Record<string, unknown>
const isObj = (v: unknown): v is Json => !!v && typeof v === 'object' && !Array.isArray(v)

class Checker {
  errors: string[] = []
  warnings: string[] = []
  err(path: string, msg: string) {
    if (this.errors.length < 50) this.errors.push(`${path || 'overlay'}: ${msg}`)
  }
  warn(path: string, msg: string) {
    if (this.warnings.length < 50) this.warnings.push(`${path || 'overlay'}: ${msg}`)
  }
  /** Warns about fields the format doesn't have (they are dropped). */
  known(o: Json, path: string, keys: readonly string[]) {
    for (const k of Object.keys(o)) {
      if (!keys.includes(k) && !k.startsWith('$') && !k.startsWith('x-')) this.warn(join(path, k), 'unknown field, ignored')
    }
  }
  obj(v: unknown, path: string): Json | null {
    if (isObj(v)) return v
    this.err(path, 'must be an object')
    return null
  }
  str(o: Json, key: string, path: string, opts: { required?: boolean; max?: number; min?: number; pattern?: RegExp; what?: string } = {}) {
    const v = o[key]
    const p = join(path, key)
    if (v === undefined) {
      if (opts.required) this.err(p, 'is required')
      return undefined
    }
    if (typeof v !== 'string') {
      this.err(p, 'must be text')
      return undefined
    }
    if ((opts.min ?? 0) > 0 && v.length < (opts.min ?? 0)) this.err(p, 'must not be empty')
    if (v.length > (opts.max ?? MAX.medium)) this.err(p, `is longer than ${opts.max ?? MAX.medium} characters`)
    if (opts.pattern && !opts.pattern.test(v)) this.err(p, `“${v.slice(0, 40)}” is not ${opts.what ?? 'valid'}`)
    return v
  }
  num(o: Json, key: string, path: string, opts: { required?: boolean; int?: boolean; min?: number; max?: number } = {}) {
    const v = o[key]
    const p = join(path, key)
    if (v === undefined) {
      if (opts.required) this.err(p, 'is required')
      return undefined
    }
    if (typeof v !== 'number' || !Number.isFinite(v)) {
      this.err(p, 'must be a number')
      return undefined
    }
    if (opts.int && !Number.isInteger(v)) this.err(p, 'must be a whole number')
    if (opts.min !== undefined && v < opts.min) this.err(p, `must be at least ${opts.min}`)
    if (opts.max !== undefined && v > opts.max) this.err(p, `must be at most ${opts.max}`)
    return v
  }
  bool(o: Json, key: string, path: string) {
    const v = o[key]
    if (v === undefined) return undefined
    if (typeof v !== 'boolean') {
      this.err(join(path, key), 'must be true or false')
      return undefined
    }
    return v
  }
  oneOf<T extends string>(o: Json, key: string, path: string, values: readonly T[], required = true): T | undefined {
    const v = o[key]
    const p = join(path, key)
    if (v === undefined) {
      if (required) this.err(p, 'is required')
      return undefined
    }
    if (!values.includes(v as T)) {
      this.err(p, `must be one of ${values.join(', ')}`)
      return undefined
    }
    return v as T
  }
  arr(o: Json, key: string, path: string, opts: { required?: boolean; max?: number } = {}): unknown[] | undefined {
    const v = o[key]
    const p = join(path, key)
    if (v === undefined) {
      if (opts.required) this.err(p, 'is required')
      return undefined
    }
    if (!Array.isArray(v)) {
      this.err(p, 'must be a list')
      return undefined
    }
    if (v.length > (opts.max ?? MAX.list)) this.err(p, `has more than ${opts.max ?? MAX.list} entries`)
    return v
  }
  tags(o: Json, key: string, path: string, required: boolean): string[] | undefined {
    const list = this.arr(o, key, path, { required })
    if (!list) return required ? [] : undefined
    const out: string[] = []
    list.forEach((t, i) => {
      const p = `${join(path, key)}[${i}]`
      if (typeof t !== 'string' || !TAG_PATTERN.test(t)) this.err(p, 'must be a tag in lower case (letters, digits, _ and -)')
      else out.push(t)
    })
    return [...new Set(out)]
  }
  abilityMap(o: Json, key: string, path: string, min: number, max: number): Partial<Record<OverlayAbility, number>> | undefined {
    return this.refMap(o, key, path, min, max, false) as Partial<Record<OverlayAbility, number>> | undefined
  }
  /** An ability map whose keys may also be the ability choice's references (`CHOICE_*`). */
  refMap(o: Json, key: string, path: string, min: number, max: number, refs = true): Partial<Record<AbilityRef, number>> | undefined {
    const v = o[key]
    if (v === undefined) return undefined
    const m = this.obj(v, join(path, key))
    if (!m) return undefined
    const allowed: readonly string[] = refs ? ABILITY_REFS : OVERLAY_ABILITIES
    const out: Partial<Record<AbilityRef, number>> = {}
    for (const k of Object.keys(m)) {
      if (!allowed.includes(k)) {
        this.err(join(join(path, key), k), `is not an ability (${allowed.join(', ')})`)
        continue
      }
      const n = this.num(m, k, join(path, key), { int: true, min, max })
      if (n !== undefined) out[k as AbilityRef] = n
    }
    return out
  }
  /** An ability, or a reference to the ability choice. */
  abilityRef(o: Json, key: string, path: string, required = true): AbilityRef | undefined {
    return this.oneOf(o, key, path, ABILITY_REFS, required)
  }
  /** An object keyed by levels "1"–"20" (the highest key at or below a level counts). */
  levelMap<T>(o: Json, key: string, path: string, read: (m: Json, k: string, p: string) => T | undefined): Record<number, T> | undefined {
    if (o[key] === undefined) return undefined
    const p = join(path, key)
    const m = this.obj(o[key], p)
    if (!m) return undefined
    const out: Record<number, T> = {}
    for (const k of Object.keys(m)) {
      if (!LEVEL_KEY.test(k)) {
        this.err(join(p, k), 'keys must be levels 1–20')
        continue
      }
      const v = read(m, k, p)
      if (v !== undefined) out[Number(k)] = v
    }
    return out
  }
}

const LEVEL_KEY = /^(?:[1-9]|1[0-9]|20)$/

/** "warm_hands_2" → "Warm hands 2": the name of a feature given by its id alone. */
export function humanizeId(id: string): string {
  const t = id.replace(/[_-]+/g, ' ').trim()
  return t ? t[0]!.toUpperCase() + t.slice(1) : id
}

const join = (path: string, key: string) => (path ? `${path}.${key}` : key)

const DEF_KEYS = [
  'schema',
  'id',
  'version',
  'name',
  'category',
  'loreSummary',
  'labels',
  'languagesAdded',
  'abilityChoice',
  'breeds',
  'archetypes',
  'scalingDice',
  'saveDcFormula',
  'abilityRules',
  'resourcePool',
  'exhaustionClock',
  'weaknesses',
  'baseProgression',
  'forkLevel',
  'variants'
] as const

function checkModifier(c: Checker, raw: unknown, path: string): OverlayModifier | null {
  const o = c.obj(raw, path)
  if (!o) return null
  const type = c.oneOf(o, 'type', path, MODIFIER_TYPES)
  if (!type) return null
  const n = (key: string, opts: { required?: boolean; int?: boolean; min?: number; max?: number } = {}) =>
    c.num(o, key, path, { required: true, int: true, min: -100, max: 1000, ...opts })
  const s = (key: string, max = MAX.short) => c.str(o, key, path, { required: true, min: 1, max })
  const keys = (...k: string[]) => c.known(o, path, ['type', ...k])
  switch (type) {
    case 'ability': {
      keys('ability', 'value', 'max')
      const ability = c.oneOf(o, 'ability', path, OVERLAY_ABILITIES)
      const value = n('value', { min: -30, max: 30 })
      const max = c.num(o, 'max', path, { int: true, min: 1, max: 50 })
      if (!ability || value === undefined) return null
      return max === undefined ? { type, ability, value } : { type, ability, value, max }
    }
    case 'ac':
    case 'attack':
    case 'save_dc': {
      keys('value')
      const value = n('value', { min: -20, max: 20 })
      return value === undefined ? null : { type, value }
    }
    case 'speed': {
      keys('value', 'mode')
      const value = n('value', { min: -120, max: 500 })
      const mode = c.oneOf(o, 'mode', path, SPEED_MODES, false)
      if (value === undefined) return null
      return mode ? { type, value, mode } : { type, value }
    }
    case 'save': {
      keys('ability', 'value')
      const ability = c.oneOf(o, 'ability', path, [...OVERLAY_ABILITIES, 'all'] as const)
      const value = n('value', { min: -20, max: 20 })
      return ability && value !== undefined ? { type, ability, value } : null
    }
    case 'damage': {
      keys('formula', 'damageType')
      const formula = c.str(o, 'formula', path, { required: true, min: 1, max: 40, pattern: DICE_FORMULA, what: 'dice such as 1d6+2 or a number' })
      const damageType = c.str(o, 'damageType', path, { max: 40 })
      if (formula === undefined) return null
      return damageType ? { type, formula, damageType } : { type, formula }
    }
    case 'resistance':
    case 'immunity':
    case 'vulnerability': {
      keys('damageType')
      const damageType = s('damageType', 40)
      return damageType === undefined ? null : { type, damageType }
    }
    case 'condition_immunity': {
      keys('condition')
      const condition = s('condition', 40)
      return condition === undefined ? null : { type, condition }
    }
    case 'sense': {
      keys('sense', 'range')
      const sense = s('sense', 40)
      const range = n('range', { min: 0, max: 5280 })
      return sense !== undefined && range !== undefined ? { type, sense, range } : null
    }
    case 'skill': {
      keys('skill', 'value')
      const skill = s('skill', 60)
      const value = n('value', { min: -20, max: 20 })
      return skill !== undefined && value !== undefined ? { type, skill, value } : null
    }
    case 'advantage':
    case 'disadvantage': {
      keys('on')
      const on = s('on', MAX.medium)
      return on === undefined ? null : { type, on }
    }
    case 'hp_max': {
      keys('value', 'perLevel')
      const value = n('value', { min: -100, max: 500 })
      const perLevel = c.bool(o, 'perLevel', path)
      if (value === undefined) return null
      return perLevel ? { type, value, perLevel } : { type, value }
    }
    case 'note': {
      keys('text')
      const text = s('text', MAX.long)
      return text === undefined ? null : { type, text }
    }
  }
}

function checkModifiers(c: Checker, o: Json, key: string, path: string, required: boolean): OverlayModifier[] | undefined {
  const list = c.arr(o, key, path, { required, max: 40 })
  if (!list) return required ? [] : undefined
  return list.map((m, i) => checkModifier(c, m, `${join(path, key)}[${i}]`)).filter((m): m is OverlayModifier => !!m)
}

function checkByArchetype(c: Checker, o: Json, path: string): ByArchetype | undefined {
  if (o.byArchetype === undefined) return undefined
  const p = join(path, 'byArchetype')
  const m = c.obj(o.byArchetype, p)
  if (!m) return undefined
  const keys = Object.keys(m)
  if (keys.length > 20) c.err(p, 'has more than 20 archetypes')
  const out: ByArchetype = {}
  for (const k of keys) {
    const kp = join(p, k)
    if (!ID_PATTERN.test(k)) {
      c.err(kp, 'keys must be archetype ids (lower case letters, digits, _ and -)')
      continue
    }
    const v = c.obj(m[k], kp)
    if (!v) continue
    c.known(v, kp, ['description', 'modifiers'])
    const description = c.str(v, 'description', kp, { max: MAX.long })
    const modifiers = checkModifiers(c, v, 'modifiers', kp, false)
    const entry: ByArchetype[string] = {}
    if (description) entry.description = description
    if (modifiers?.length) entry.modifiers = modifiers
    out[k] = entry
  }
  return keys.length ? out : undefined
}

function checkFeature(c: Checker, raw: unknown, path: string): OverlayFeature | null {
  const o = c.obj(raw, path)
  if (!o) return null
  c.known(o, path, ['id', 'name', 'description', 'tags', 'activation', 'cost', 'uses', 'save', 'damage', 'range', 'modifiers', 'replaces', 'byArchetype'])
  const id = c.str(o, 'id', path, { required: true, min: 1, max: MAX.short })
  const name = c.str(o, 'name', path, { required: true, min: 1, max: MAX.short })
  const description = c.str(o, 'description', path, { required: true, max: MAX.long })
  if (id === undefined || name === undefined || description === undefined) return null
  const f: OverlayFeature = { id, name, description }
  const tags = c.tags(o, 'tags', path, false)
  if (tags?.length) f.tags = tags
  const activation = c.oneOf(o, 'activation', path, FEATURE_ACTIVATIONS, false)
  if (activation) f.activation = activation
  const cost = c.num(o, 'cost', path, { int: true, min: 0, max: 1000 })
  if (cost !== undefined) f.cost = cost
  if (o.uses !== undefined) {
    const p = join(path, 'uses')
    const u = c.obj(o.uses, p)
    if (u) {
      c.known(u, p, ['count', 'per'])
      const per = c.oneOf(u, 'per', p, USE_PERIODS)
      let count: number | 'proficiency' | OverlayAbility | undefined
      if (typeof u.count === 'number') count = c.num(u, 'count', p, { int: true, min: 1, max: 100 })
      else if (u.count === 'proficiency' || (OVERLAY_ABILITIES as readonly unknown[]).includes(u.count)) count = u.count as 'proficiency' | OverlayAbility
      else c.err(join(p, 'count'), 'must be a number, "proficiency" or an ability (STR … CHA)')
      if (per && count !== undefined) f.uses = { count, per }
    }
  }
  if (o.save !== undefined) {
    const p = join(path, 'save')
    const s = c.obj(o.save, p)
    if (s) {
      c.known(s, p, ['ability', 'onSuccess'])
      const ability = c.oneOf(s, 'ability', p, OVERLAY_ABILITIES)
      const onSuccess = c.str(s, 'onSuccess', p, { max: MAX.medium })
      if (ability) f.save = onSuccess ? { ability, onSuccess } : { ability }
    }
  }
  if (o.damage !== undefined) {
    const p = join(path, 'damage')
    const d = c.obj(o.damage, p)
    if (d) {
      c.known(d, p, ['formula', 'damageType'])
      const formula = c.str(d, 'formula', p, { required: true, min: 1, max: 40, pattern: DICE_FORMULA, what: 'dice such as 2d6+3 or a number' })
      const damageType = c.str(d, 'damageType', p, { required: true, max: 40 })
      if (formula !== undefined && damageType !== undefined) f.damage = { formula, damageType }
    }
  }
  const range = c.str(o, 'range', path, { max: MAX.short })
  if (range) f.range = range
  const modifiers = checkModifiers(c, o, 'modifiers', path, false)
  if (modifiers?.length) f.modifiers = modifiers
  const replaces = c.str(o, 'replaces', path, { max: MAX.short })
  if (replaces) f.replaces = replaces
  const byArchetype = checkByArchetype(c, o, path)
  if (byArchetype) f.byArchetype = byArchetype
  return f
}

function checkFeatures(c: Checker, o: Json, path: string): OverlayFeature[] {
  const list = c.arr(o, 'features', path, { required: true, max: 40 }) ?? []
  return list
    .map((f, i) => {
      const p = `${join(path, 'features')}[${i}]`
      // Shorthand: a feature id alone (named after it, no description).
      if (typeof f === 'string') {
        if (!ID_PATTERN.test(f)) {
          c.err(p, `“${f.slice(0, 40)}” is not a feature id (lower case letters, digits, _ and -) or a feature object`)
          return null
        }
        return { id: f, name: humanizeId(f), description: '' }
      }
      return checkFeature(c, f, p)
    })
    .filter((f): f is OverlayFeature => !!f)
}

/** A progression step; a breed's steps may leave out the spike type. */
function checkStep(c: Checker, raw: unknown, path: string, breed = false): BreedStep | null {
  const o = c.obj(raw, path)
  if (!o) return null
  c.known(o, path, ['level', 'spikeType', 'title', 'abilityBonuses', 'naturalArmorBase', 'dr', 'fastHealingOrRegen', 'features'])
  const level = c.num(o, 'level', path, { required: true, int: true, min: 1, max: 20 })
  const spikeType = c.oneOf(o, 'spikeType', path, SPIKE_TYPES, !breed)
  const features = checkFeatures(c, o, path)
  if (level === undefined || (!breed && !spikeType)) return null
  const step: BreedStep = spikeType ? { level, spikeType, features } : { level, features }
  const title = c.str(o, 'title', path, { max: MAX.short })
  if (title) step.title = title
  const bonuses = c.refMap(o, 'abilityBonuses', path, -10, 10)
  if (bonuses && Object.keys(bonuses).length) step.abilityBonuses = bonuses
  const na = c.num(o, 'naturalArmorBase', path, { int: true, min: 0, max: 30 })
  if (na !== undefined) step.naturalArmorBase = na
  if (o.dr !== undefined) {
    const p = join(path, 'dr')
    const d = c.obj(o.dr, p)
    if (d) {
      c.known(d, p, ['value', 'bypass', 'apexBonus'])
      const value = c.num(d, 'value', p, { required: true, int: true, min: 0, max: 50 })
      const bypass = c.str(d, 'bypass', p, { required: true, max: MAX.short })
      const apexBonus = c.num(d, 'apexBonus', p, { int: true, min: 0, max: 50 })
      if (value !== undefined && bypass !== undefined) step.dr = apexBonus === undefined ? { value, bypass } : { value, bypass, apexBonus }
    }
  }
  if (o.fastHealingOrRegen !== undefined) {
    const p = join(path, 'fastHealingOrRegen')
    const h = c.obj(o.fastHealingOrRegen, p)
    if (h) {
      c.known(h, p, ['value', 'tag'])
      const value = c.str(h, 'value', p, { required: true, min: 1, max: 40 })
      const tag = c.oneOf(h, 'tag', p, HEALING_TAGS)
      if (value !== undefined && tag) step.fastHealingOrRegen = { value, tag }
    }
  }
  return step
}

function checkBreed(c: Checker, raw: unknown, path: string): OverlayBreed | null {
  const o = c.obj(raw, path)
  if (!o) return null
  c.known(o, path, ['id', 'name', 'description', 'progression'])
  const id = c.str(o, 'id', path, { required: true, pattern: ID_PATTERN, what: 'an id (lower case letters, digits, _ and -)' })
  const name = c.str(o, 'name', path, { required: true, min: 1, max: MAX.short })
  const description = c.str(o, 'description', path, { max: MAX.long })
  const progression = (c.arr(o, 'progression', path, { required: true, max: 40 }) ?? [])
    .map((st, i) => checkStep(c, st, `${join(path, 'progression')}[${i}]`, true))
    .filter((st): st is BreedStep => !!st)
    .sort((a, b) => a.level - b.level)
  if (id === undefined || name === undefined) return null
  const b: OverlayBreed = { id, name, progression }
  if (description) b.description = description
  return b
}

function checkArchetype(c: Checker, raw: unknown, path: string): OverlayArchetype | null {
  const o = c.obj(raw, path)
  if (!o) return null
  c.known(o, path, ['id', 'name', 'description', 'classes'])
  const id = c.str(o, 'id', path, { required: true, pattern: ID_PATTERN, what: 'an id (lower case letters, digits, _ and -)' })
  const name = c.str(o, 'name', path, { required: true, min: 1, max: MAX.short })
  const description = c.str(o, 'description', path, { max: MAX.long })
  const list = c.arr(o, 'classes', path, { max: 40 })
  const classes: string[] = []
  list?.forEach((x, i) => {
    if (typeof x !== 'string' || !/\S/.test(x) || x.length > 60) c.err(`${join(path, 'classes')}[${i}]`, 'must be a class name')
    else classes.push(x.trim())
  })
  if (id === undefined || name === undefined) return null
  const a: OverlayArchetype = { id, name }
  if (description) a.description = description
  if (classes.length) a.classes = classes
  return a
}

function checkAbilityChoice(c: Checker, raw: unknown, path: string): AbilityChoiceRule | null {
  const a = c.obj(raw, path)
  if (!a) return null
  c.known(a, path, ['name', 'description', 'single', 'split', 'levelBonus'])
  const name = c.str(a, 'name', path, { min: 1, max: MAX.short })
  const description = c.str(a, 'description', path, { max: MAX.long })
  const single = c.num(a, 'single', path, { int: true, min: 0, max: 10 })
  let split: [number, number] | undefined
  if (a.split !== undefined) {
    const sl = a.split
    const ok = Array.isArray(sl) && sl.length === 2 && sl.every((n) => typeof n === 'number' && Number.isInteger(n) && n >= 0 && n <= 10)
    if (ok) split = [sl[0] as number, sl[1] as number]
    else c.err(join(path, 'split'), 'must be two whole numbers from 0 to 10')
  }
  let levelBonus: AbilityChoiceRule['levelBonus']
  if (a.levelBonus !== undefined) {
    const p = join(path, 'levelBonus')
    const lb = c.obj(a.levelBonus, p)
    if (lb) {
      c.known(lb, p, ['level', 'value'])
      const level = c.num(lb, 'level', p, { required: true, int: true, min: 1, max: 20 })
      const value = c.num(lb, 'value', p, { required: true, int: true, min: 1, max: 10 })
      if (level !== undefined && value !== undefined) levelBonus = { level, value }
    }
  }
  const out: AbilityChoiceRule = { name: name ?? 'Ability choice', single: single ?? 2, split: split ?? [1, 1] }
  if (description) out.description = description
  if (levelBonus) out.levelBonus = levelBonus
  return out
}

function checkVariant(c: Checker, raw: unknown, path: string, forkLevel: number | undefined): OverlayVariant | null {
  const o = c.obj(raw, path)
  if (!o) return null
  c.known(o, path, ['id', 'name', 'role', 'resourceCapBonusPerLevelAbove8', 'resourceCapMax', 'milestones'])
  const id = c.str(o, 'id', path, { required: true, pattern: ID_PATTERN, what: 'an id (lower case letters, digits, _ and -)' })
  const name = c.str(o, 'name', path, { required: true, min: 1, max: MAX.short })
  const role = c.str(o, 'role', path, { required: true, max: MAX.medium })
  const bonus = c.num(o, 'resourceCapBonusPerLevelAbove8', path, { int: true, min: 0, max: 100 })
  const capMax = c.num(o, 'resourceCapMax', path, { int: true, min: 0, max: 10000 })
  const list = c.arr(o, 'milestones', path, { required: true, max: 20 }) ?? []
  const milestones: OverlayVariant['milestones'] = []
  list.forEach((m, i) => {
    const p = `${join(path, 'milestones')}[${i}]`
    const mo = c.obj(m, p)
    if (!mo) return
    c.known(mo, p, ['level', 'title', 'features'])
    const level = c.num(mo, 'level', p, { required: true, int: true, min: 1, max: 20 })
    const title = c.str(mo, 'title', p, { required: true, min: 1, max: MAX.short })
    const features = checkFeatures(c, mo, p)
    if (level !== undefined && title !== undefined) {
      if (forkLevel !== undefined && level < forkLevel) c.warn(join(p, 'level'), `comes before the fork at level ${forkLevel}; it applies once the variant is chosen`)
      milestones.push({ level, title, features })
    }
  })
  if (id === undefined || name === undefined || role === undefined) return null
  const v: OverlayVariant = { id, name, role, milestones: milestones.sort((a, b) => a.level - b.level) }
  if (bonus !== undefined) v.resourceCapBonusPerLevelAbove8 = bonus
  if (capMax !== undefined) v.resourceCapMax = capMax
  return v
}

function checkClock(c: Checker, raw: unknown, path: string): ExhaustionClock | null {
  const o = c.obj(raw, path)
  if (!o) return null
  c.known(o, path, [
    'id',
    'name',
    'initialGraceHours',
    'stepHours',
    'clearedByLongRest',
    'clearRule',
    'maxLevelBeforeStasis',
    'thresholdEffects',
    'frenzyRule',
    'maxLevelOutcome'
  ])
  const id = c.str(o, 'id', path, { required: true, pattern: ID_PATTERN, what: 'an id (lower case letters, digits, _ and -)' })
  const name = c.str(o, 'name', path, { required: true, min: 1, max: MAX.short })
  const grace = c.num(o, 'initialGraceHours', path, { required: true, min: 0, max: 100000 })
  const step = c.num(o, 'stepHours', path, { required: true, min: 0, max: 100000 })
  if (o.clearedByLongRest !== false) c.err(join(path, 'clearedByLongRest'), 'must be false (the clock is not cleared by a long rest)')
  const clearRule = c.str(o, 'clearRule', path, { required: true, max: MAX.long })
  const max = c.num(o, 'maxLevelBeforeStasis', path, { required: true, int: true, min: 1, max: 10 })
  const list = c.arr(o, 'thresholdEffects', path, { required: true, max: 20 }) ?? []
  const thresholdEffects: OverlayThresholdEffect[] = []
  list.forEach((t, i) => {
    const p = `${join(path, 'thresholdEffects')}[${i}]`
    const to = c.obj(t, p)
    if (!to) return
    c.known(to, p, ['minExhaustionLevel', 'suppressesTags', 'description', 'byArchetype'])
    const min = c.num(to, 'minExhaustionLevel', p, { required: true, int: true, min: 1, max: 10 })
    const tags = c.tags(to, 'suppressesTags', p, true) ?? []
    const description = c.str(to, 'description', p, { required: true, max: MAX.long })
    const byArchetype = checkByArchetype(c, to, p)
    if (min !== undefined && description !== undefined) {
      const effect: OverlayThresholdEffect = { minExhaustionLevel: min, suppressesTags: tags, description }
      if (byArchetype) effect.byArchetype = byArchetype
      thresholdEffects.push(effect)
    }
  })
  let frenzyRule: ExhaustionClock['frenzyRule']
  if (o.frenzyRule !== undefined) {
    const p = join(path, 'frenzyRule')
    const f = c.obj(o.frenzyRule, p)
    if (f) {
      c.known(f, p, ['triggerSummary', 'restraintRoll', 'failEffect'])
      const triggerSummary = c.str(f, 'triggerSummary', p, { required: true, max: MAX.long })
      const failEffect = c.str(f, 'failEffect', p, { required: true, max: MAX.long })
      const rp = join(p, 'restraintRoll')
      const r = f.restraintRoll === undefined ? (c.err(rp, 'is required'), null) : c.obj(f.restraintRoll, rp)
      if (r) {
        c.known(r, rp, ['die', 'failMax', 'passMin'])
        if (r.die !== '1d20') c.err(join(rp, 'die'), 'must be "1d20"')
        const failMax = c.num(r, 'failMax', rp, { required: true, int: true, min: 0, max: 20 })
        const passMin = c.num(r, 'passMin', rp, { required: true, int: true, min: 1, max: 21 })
        if (failMax !== undefined && passMin !== undefined && passMin <= failMax) c.warn(rp, 'passMin should be above failMax')
        if (triggerSummary !== undefined && failEffect !== undefined && failMax !== undefined && passMin !== undefined && r.die === '1d20') {
          frenzyRule = { triggerSummary, restraintRoll: { die: '1d20', failMax, passMin }, failEffect }
        }
      }
    }
  }
  let maxLevelOutcome: MaxLevelOutcome | undefined
  if (o.maxLevelOutcome !== undefined) {
    const p = join(path, 'maxLevelOutcome')
    const m = c.obj(o.maxLevelOutcome, p)
    if (m) {
      c.known(m, p, ['type', 'graceHoursBeforeFatal', 'recoveryRequirement', 'fatalNote'])
      const type = c.oneOf(m, 'type', p, MAX_LEVEL_OUTCOMES)
      const graceFatal = c.num(m, 'graceHoursBeforeFatal', p, { min: 0, max: 100000 })
      const recovery = c.str(m, 'recoveryRequirement', p, { max: MAX.long })
      const fatalNote = c.str(m, 'fatalNote', p, { max: MAX.long })
      if (type === 'torpor' && (graceFatal !== undefined || fatalNote !== undefined)) c.warn(p, 'torpor is never fatal: graceHoursBeforeFatal and fatalNote are only shown')
      if (type) {
        maxLevelOutcome = { type }
        if (graceFatal !== undefined) maxLevelOutcome.graceHoursBeforeFatal = graceFatal
        if (recovery) maxLevelOutcome.recoveryRequirement = recovery
        if (fatalNote) maxLevelOutcome.fatalNote = fatalNote
      }
    }
  }
  if (id === undefined || name === undefined || grace === undefined || step === undefined || clearRule === undefined || max === undefined) return null
  for (const t of thresholdEffects) if (t.minExhaustionLevel > max) c.warn(join(path, 'thresholdEffects'), `level ${t.minExhaustionLevel} is above the clock's last level (${max})`)
  const clock: ExhaustionClock = {
    id,
    name,
    initialGraceHours: grace,
    stepHours: step,
    clearedByLongRest: false,
    clearRule,
    maxLevelBeforeStasis: max,
    thresholdEffects: thresholdEffects.sort((a, b) => a.minExhaustionLevel - b.minExhaustionLevel)
  }
  if (frenzyRule) clock.frenzyRule = frenzyRule
  if (maxLevelOutcome) clock.maxLevelOutcome = maxLevelOutcome
  return clock
}

function checkWeakness(c: Checker, raw: unknown, path: string): OverlayWeakness | null {
  const o = c.obj(raw, path)
  if (!o) return null
  c.known(o, path, ['id', 'name', 'triggerTag', 'suppressesTags', 'duration', 'damageByLevel', 'planeExceptions', 'description'])
  const id = c.str(o, 'id', path, { required: true, pattern: ID_PATTERN, what: 'an id (lower case letters, digits, _ and -)' })
  const name = c.str(o, 'name', path, { required: true, min: 1, max: MAX.short })
  const triggerTag = c.str(o, 'triggerTag', path, { required: true, pattern: TAG_PATTERN, what: 'a tag in lower case (letters, digits, _ and -)' })
  const suppressesTags = c.tags(o, 'suppressesTags', path, true) ?? []
  const duration = c.oneOf(o, 'duration', path, WEAKNESS_DURATIONS)
  const description = c.str(o, 'description', path, { required: true, max: MAX.long })
  const w: Partial<OverlayWeakness> = {}
  const dList = c.arr(o, 'damageByLevel', path, { max: 20 })
  if (dList) {
    w.damageByLevel = []
    dList.forEach((d, i) => {
      const p = `${join(path, 'damageByLevel')}[${i}]`
      const dO = c.obj(d, p)
      if (!dO) return
      c.known(dO, p, ['minLevel', 'maxLevel', 'formula', 'damageType'])
      const minLevel = c.num(dO, 'minLevel', p, { required: true, int: true, min: 1, max: 20 })
      const maxLevel = c.num(dO, 'maxLevel', p, { required: true, int: true, min: 1, max: 20 })
      const formula = c.str(dO, 'formula', p, { required: true, min: 1, max: 40, pattern: DICE_FORMULA, what: 'dice such as 2d6 or a number' })
      const damageType = c.str(dO, 'damageType', p, { required: true, max: 40 })
      if (minLevel !== undefined && maxLevel !== undefined && maxLevel < minLevel) c.warn(p, 'maxLevel is below minLevel')
      if (minLevel !== undefined && maxLevel !== undefined && formula !== undefined && damageType !== undefined) w.damageByLevel!.push({ minLevel, maxLevel, formula, damageType })
    })
  }
  const pList = c.arr(o, 'planeExceptions', path, { max: 20 })
  if (pList) {
    w.planeExceptions = []
    pList.forEach((x, i) => {
      const p = `${join(path, 'planeExceptions')}[${i}]`
      const xo = c.obj(x, p)
      if (!xo) return
      c.known(xo, p, ['planeTag', 'note'])
      const planeTag = c.str(xo, 'planeTag', p, { required: true, pattern: TAG_PATTERN, what: 'a tag in lower case (letters, digits, _ and -)' })
      const note = c.str(xo, 'note', p, { required: true, max: MAX.long })
      if (planeTag !== undefined && note !== undefined) w.planeExceptions!.push({ planeTag, note })
    })
  }
  if (id === undefined || name === undefined || triggerTag === undefined || !duration || description === undefined) return null
  const out: OverlayWeakness = { id, name, triggerTag, suppressesTags, duration, description }
  if (w.damageByLevel) out.damageByLevel = w.damageByLevel
  if (w.planeExceptions) out.planeExceptions = w.planeExceptions
  return out
}

const KEY_ERR = 'an id (lower case letters, digits, _ and -)'

function checkTier(c: Checker, raw: unknown, tp: string): OverlayTier | null {
  const to = c.obj(raw, tp)
  if (!to) return null
  c.known(to, tp, ['id', 'name', 'minPoints', 'minFraction', 'maxPoints', 'unlockAtLevel', 'modifiers', 'description'])
  const tid = c.str(to, 'id', tp, { required: true, pattern: ID_PATTERN, what: KEY_ERR })
  const tname = c.str(to, 'name', tp, { required: true, min: 1, max: MAX.short })
  const minPoints = c.num(to, 'minPoints', tp, { int: true, min: 0, max: 10000 })
  const minFraction = c.num(to, 'minFraction', tp, { min: 0, max: 1 })
  if (to.minPoints === undefined && to.minFraction === undefined) c.err(join(tp, 'minPoints'), 'is required (or minFraction, a share of the cap)')
  if (minPoints !== undefined && minFraction !== undefined) c.warn(tp, 'has minPoints and minFraction: minPoints counts')
  const maxPoints = c.num(to, 'maxPoints', tp, { int: true, min: 0, max: 10000 })
  const unlockAtLevel = c.num(to, 'unlockAtLevel', tp, { int: true, min: 1, max: 20 })
  const modifiers = checkModifiers(c, to, 'modifiers', tp, false) ?? []
  const description = c.str(to, 'description', tp, { required: true, max: MAX.long })
  if (minPoints !== undefined && maxPoints !== undefined && maxPoints < minPoints) c.warn(tp, 'maxPoints is below minPoints')
  if (tid === undefined || tname === undefined || (minPoints === undefined && minFraction === undefined) || description === undefined) return null
  const tier: OverlayTier = { id: tid, name: tname, unlockAtLevel: unlockAtLevel ?? 1, modifiers, description }
  if (minPoints !== undefined) tier.minPoints = minPoints
  else if (minFraction !== undefined) tier.minFraction = minFraction
  if (maxPoints !== undefined) tier.maxPoints = maxPoints
  return tier
}

function checkPool(c: Checker, raw: unknown, p: string): OverlayResourcePool | null {
  const r = c.obj(raw, p)
  if (!r) return null
  c.known(r, p, ['id', 'name', 'decayRule', 'baseCapsByLevel', 'capacity', 'gain', 'overflow', 'tiers'])
  const rid = c.str(r, 'id', p, { required: true, pattern: ID_PATTERN, what: KEY_ERR })
  const rname = c.str(r, 'name', p, { required: true, min: 1, max: MAX.short })
  const decayRule = c.str(r, 'decayRule', p, { max: MAX.long })
  const caps = c.levelMap(r, 'baseCapsByLevel', p, (m, k, mp) => c.num(m, k, mp, { int: true, min: 0, max: 10000 }))

  let capacity: PoolCapacity | undefined
  if (r.capacity !== undefined) {
    const cp = join(p, 'capacity')
    const x = c.obj(r.capacity, cp)
    if (x) {
      c.known(x, cp, ['base', 'abilities', 'pick', 'proficiency', 'perLevel', 'min', 'max'])
      capacity = {}
      const base = c.num(x, 'base', cp, { int: true, min: -100, max: 10000 })
      if (base !== undefined) capacity.base = base
      const list = c.arr(x, 'abilities', cp, { max: 6 })
      if (list) {
        const abilities: AbilityRef[] = []
        list.forEach((a, i) => {
          if (!(ABILITY_REFS as readonly unknown[]).includes(a)) c.err(`${join(cp, 'abilities')}[${i}]`, `must be one of ${ABILITY_REFS.join(', ')}`)
          else if (!abilities.includes(a as AbilityRef)) abilities.push(a as AbilityRef)
        })
        if (abilities.length) capacity.abilities = abilities
      }
      const pick = c.oneOf(x, 'pick', cp, CAPACITY_PICKS, false)
      if (pick) capacity.pick = pick
      const prof = c.bool(x, 'proficiency', cp)
      if (prof !== undefined) capacity.proficiency = prof
      const perLevel = c.num(x, 'perLevel', cp, { min: 0, max: 100 })
      if (perLevel !== undefined) capacity.perLevel = perLevel
      const min = c.num(x, 'min', cp, { int: true, min: 0, max: 10000 })
      if (min !== undefined) capacity.min = min
      const max = c.num(x, 'max', cp, { int: true, min: 0, max: 10000 })
      if (max !== undefined) capacity.max = max
      if (min !== undefined && max !== undefined && max < min) c.warn(cp, 'max is below min')
      if (pick === 'chosen' && (capacity.abilities?.length ?? 0) < 2) c.warn(cp, 'pick "chosen" needs two or more abilities to choose from')
    }
  }

  let gain: PoolGain | undefined
  if (r.gain !== undefined) {
    const gp = join(p, 'gain')
    const g = c.obj(r.gain, gp)
    if (g) {
      c.known(g, gp, ['perTurn', 'everyHours', 'amount', 'description'])
      gain = {}
      const perTurn = c.num(g, 'perTurn', gp, { int: true, min: 0, max: 100 })
      if (perTurn !== undefined) gain.perTurn = perTurn
      const everyHours = c.num(g, 'everyHours', gp, { min: 0.1, max: 100000 })
      if (everyHours !== undefined) gain.everyHours = everyHours
      const amount = c.num(g, 'amount', gp, { int: true, min: 1, max: 100 })
      if (amount !== undefined) gain.amount = amount
      const description = c.str(g, 'description', gp, { max: MAX.long })
      if (description) gain.description = description
      if (amount !== undefined && everyHours === undefined) c.warn(gp, 'amount needs everyHours')
    }
  }

  let overflow: PoolOverflow | undefined
  if (r.overflow !== undefined) {
    const op = join(p, 'overflow')
    const x = c.obj(r.overflow, op)
    if (x) {
      c.known(x, op, ['name', 'description', 'resetTo', 'diePerPoint', 'damageType', 'selfDamage', 'selfSave'])
      const oname = c.str(x, 'name', op, { required: true, min: 1, max: MAX.short })
      const description = c.str(x, 'description', op, { required: true, max: MAX.long })
      const resetTo = c.num(x, 'resetTo', op, { int: true, min: 0, max: 10000 })
      const die = c.str(x, 'diePerPoint', op, { pattern: ID_PATTERN, what: 'the id of one of the scaling dice' })
      const damageType = c.str(x, 'damageType', op, { min: 1, max: 40 })
      const selfDamage = c.oneOf(x, 'selfDamage', op, SELF_DAMAGE, false)
      let selfSave: PoolOverflow['selfSave']
      if (x.selfSave !== undefined) {
        const sp = join(op, 'selfSave')
        const sv = c.obj(x.selfSave, sp)
        if (sv) {
          c.known(sv, sp, ['ability', 'base', 'perPoint'])
          const ability = c.oneOf(sv, 'ability', sp, OVERLAY_ABILITIES)
          const base = c.num(sv, 'base', sp, { required: true, int: true, min: 0, max: 40 })
          const perPoint = c.num(sv, 'perPoint', sp, { int: true, min: 0, max: 10 })
          if (ability && base !== undefined) selfSave = { ability, base, perPoint: perPoint ?? 0 }
        }
      }
      if (oname !== undefined && description !== undefined) {
        overflow = { name: oname, description }
        if (resetTo !== undefined) overflow.resetTo = resetTo
        if (die) overflow.diePerPoint = die
        if (damageType) overflow.damageType = damageType
        if (selfDamage) overflow.selfDamage = selfDamage
        if (selfSave) overflow.selfSave = selfSave
      }
    }
  }

  const tList = c.arr(r, 'tiers', p, { max: 20 })
  const tiers = (tList ?? []).map((t, i) => checkTier(c, t, `${join(p, 'tiers')}[${i}]`)).filter((t): t is OverlayTier => !!t)
  if (rid === undefined || rname === undefined) return null
  const pool: OverlayResourcePool = { id: rid, name: rname }
  if (decayRule !== undefined) pool.decayRule = decayRule
  if (caps) pool.baseCapsByLevel = caps
  if (capacity) pool.capacity = capacity
  if (gain && Object.keys(gain).length) pool.gain = gain
  if (overflow) pool.overflow = overflow
  if (tList) pool.tiers = tiers.sort((a, b) => (a.minPoints ?? (a.minFraction ?? 0) * 1e6) - (b.minPoints ?? (b.minFraction ?? 0) * 1e6))
  if (capacity && caps && Object.keys(caps).length) c.warn(p, 'has capacity and baseCapsByLevel: capacity counts')
  if (!capacity && caps && !Object.keys(caps).length) c.warn(join(p, 'baseCapsByLevel'), 'has no levels: the pool has no cap')
  const hasCap = !!capacity || Object.keys(caps ?? {}).length > 0
  if (!hasCap && tiers.some((t) => t.minFraction !== undefined)) c.warn(join(p, 'tiers'), 'minFraction needs a cap (capacity or baseCapsByLevel)')
  if (!hasCap && overflow) c.warn(join(p, 'overflow'), 'needs a cap (capacity or baseCapsByLevel)')
  return pool
}

function checkScalingDie(c: Checker, raw: unknown, path: string): ScalingDie | null {
  const o = c.obj(raw, path)
  if (!o) return null
  c.known(o, path, ['id', 'name', 'byLevel'])
  const id = c.str(o, 'id', path, { required: true, pattern: ID_PATTERN, what: KEY_ERR })
  const name = c.str(o, 'name', path, { required: true, min: 1, max: MAX.short })
  if (o.byLevel === undefined) c.err(join(path, 'byLevel'), 'is required')
  const byLevel = c.levelMap(o, 'byLevel', path, (m, k, mp) => c.str(m, k, mp, { min: 1, max: 40, pattern: DICE_FORMULA, what: 'dice such as 1d6 or a number' }))
  if (id === undefined || name === undefined || !byLevel) return null
  if (!Object.keys(byLevel).length) c.warn(join(path, 'byLevel'), 'has no levels')
  return { id, name, byLevel }
}

/**
 * Checks an overlay definition against `realmforge.species_overlay/1`. Anything the JSON Schema
 * rejects is an error (and `overlay` is null); fields the format doesn't have, duplicate ids and
 * other oddities are warnings, and unknown fields are dropped.
 */
export function validateOverlay(raw: unknown): OverlayValidation {
  const c = new Checker()
  const o = c.obj(raw, '')
  if (!o) return { overlay: null, errors: c.errors, warnings: c.warnings }
  c.known(o, '', DEF_KEYS)
  if (o.schema !== OVERLAY_SCHEMA) c.err('schema', `must be "${OVERLAY_SCHEMA}"`)
  const id = c.str(o, 'id', '', { required: true, pattern: ID_PATTERN, what: 'an id (lower case letters, digits, _ and -)' })
  const version = c.num(o, 'version', '', { int: true, min: 1, max: 1000000 })
  const name = c.str(o, 'name', '', { required: true, min: 1, max: MAX.short })
  const category = c.oneOf(o, 'category', '', OVERLAY_CATEGORIES)
  const loreSummary = c.str(o, 'loreSummary', '', { required: true, max: MAX.long })

  let labels: OverlayLabels | undefined
  if (o.labels !== undefined) {
    const l = c.obj(o.labels, 'labels')
    if (l) {
      c.known(l, 'labels', ['variant', 'breed', 'archetype'])
      labels = {}
      for (const k of ['variant', 'breed', 'archetype'] as const) {
        const v = c.str(l, k, 'labels', { min: 1, max: MAX.short })
        if (v) labels[k] = v
      }
    }
  }
  const abilityChoice = o.abilityChoice === undefined ? undefined : checkAbilityChoice(c, o.abilityChoice, 'abilityChoice')
  const breeds =
    o.breeds === undefined
      ? undefined
      : (c.arr(o, 'breeds', '', { max: 20 }) ?? []).map((b, i) => checkBreed(c, b, `breeds[${i}]`)).filter((b): b is OverlayBreed => !!b)
  const archetypes =
    o.archetypes === undefined
      ? undefined
      : (c.arr(o, 'archetypes', '', { max: 20 }) ?? []).map((a, i) => checkArchetype(c, a, `archetypes[${i}]`)).filter((a): a is OverlayArchetype => !!a)
  const scalingDice =
    o.scalingDice === undefined
      ? undefined
      : (c.arr(o, 'scalingDice', '', { max: 10 }) ?? []).map((d, i) => checkScalingDie(c, d, `scalingDice[${i}]`)).filter((d): d is ScalingDie => !!d)

  let languagesAdded: string[] | undefined
  const langs = c.arr(o, 'languagesAdded', '', { max: 20 })
  if (langs) {
    languagesAdded = []
    langs.forEach((l, i) => {
      if (typeof l !== 'string' || !/\S/.test(l) || l.length > 60) c.err(`languagesAdded[${i}]`, 'must be a language name')
      else languagesAdded!.push(l.trim())
    })
  }

  let saveDcFormula: SpeciesOverlayDefinition['saveDcFormula'] | undefined
  if (o.saveDcFormula === undefined) c.err('saveDcFormula', 'is required')
  else {
    const s = c.obj(o.saveDcFormula, 'saveDcFormula')
    if (s) {
      c.known(s, 'saveDcFormula', ['base', 'levelScaling', 'ability', 'fallbackAbility'])
      const base = c.num(s, 'base', 'saveDcFormula', { required: true, int: true, min: 0, max: 40 })
      const levelScaling = c.oneOf(s, 'levelScaling', 'saveDcFormula', LEVEL_SCALINGS)
      const ability = c.abilityRef(s, 'ability', 'saveDcFormula')
      const fallback = c.oneOf(s, 'fallbackAbility', 'saveDcFormula', OVERLAY_ABILITIES, false)
      if (base !== undefined && levelScaling && ability) saveDcFormula = fallback ? { base, levelScaling, ability, fallbackAbility: fallback } : { base, levelScaling, ability }
    }
  }

  let abilityRules: SpeciesOverlayDefinition['abilityRules']
  if (o.abilityRules !== undefined) {
    const a = c.obj(o.abilityRules, 'abilityRules')
    if (a) {
      c.known(a, 'abilityRules', ['locks', 'substitutions'])
      abilityRules = {}
      const locks = c.abilityMap(a, 'locks', 'abilityRules', 1, 30)
      if (locks) abilityRules.locks = locks
      if (a.substitutions !== undefined) {
        const p = 'abilityRules.substitutions'
        const s = c.obj(a.substitutions, p)
        if (s) {
          c.known(s, p, ['hpPerLevelAbility', 'concentrationAbility', 'conSaveAbility', 'unlockAtLevel', 'removesConScore'])
          const unlockAtLevel = c.num(s, 'unlockAtLevel', p, { required: true, int: true, min: 1, max: 20 })
          const hp = c.oneOf(s, 'hpPerLevelAbility', p, SUBSTITUTE_ABILITIES, false)
          const conc = c.oneOf(s, 'concentrationAbility', p, SUBSTITUTE_ABILITIES, false)
          const save = c.oneOf(s, 'conSaveAbility', p, SUBSTITUTE_ABILITIES, false)
          const removes = c.bool(s, 'removesConScore', p)
          if (unlockAtLevel !== undefined) {
            const sub: NonNullable<NonNullable<SpeciesOverlayDefinition['abilityRules']>['substitutions']> = { unlockAtLevel }
            if (hp) sub.hpPerLevelAbility = hp
            if (conc) sub.concentrationAbility = conc
            if (save) sub.conSaveAbility = save
            if (removes !== undefined) sub.removesConScore = removes
            abilityRules.substitutions = sub
          }
        }
      }
    }
  }

  const resourcePool = o.resourcePool === undefined ? undefined : (checkPool(c, o.resourcePool, 'resourcePool') ?? undefined)

  const exhaustionClock = o.exhaustionClock === undefined ? undefined : checkClock(c, o.exhaustionClock, 'exhaustionClock')

  const weaknesses = (c.arr(o, 'weaknesses', '', { required: true, max: 40 }) ?? [])
    .map((w, i) => checkWeakness(c, w, `weaknesses[${i}]`))
    .filter((w): w is OverlayWeakness => !!w)

  const forkLevel = c.num(o, 'forkLevel', '', { required: true, int: true, min: 1, max: 20 })
  const baseProgression = (c.arr(o, 'baseProgression', '', { required: true, max: 40 }) ?? [])
    .map((s, i) => checkStep(c, s, `baseProgression[${i}]`))
    .filter((s): s is ProgressionStep => !!s?.spikeType)
    .sort((a, b) => a.level - b.level)
  const variants = (c.arr(o, 'variants', '', { required: true, max: 12 }) ?? [])
    .map((v, i) => checkVariant(c, v, `variants[${i}]`, forkLevel))
    .filter((v): v is OverlayVariant => !!v)

  // Things the schema can't check.
  const levels = new Set<number>()
  for (const s of baseProgression) {
    if (levels.has(s.level)) c.warn('baseProgression', `level ${s.level} appears more than once (both entries apply)`)
    levels.add(s.level)
    if (s.spikeType === 'fork' && forkLevel !== undefined && s.level !== forkLevel) c.warn('baseProgression', `level ${s.level} is a fork, but forkLevel is ${forkLevel}`)
  }
  const dupes = (ids: string[], what: string) => {
    const seen = new Set<string>()
    for (const x of ids) {
      if (seen.has(x)) c.warn('', `${what} “${x}” is used more than once`)
      seen.add(x)
    }
  }
  dupes(variants.map((v) => v.id), 'variant id')
  dupes(weaknesses.map((w) => w.id), 'weakness id')
  const shared = [...baseProgression.flatMap((s) => s.features), ...variants.flatMap((v) => v.milestones.flatMap((m) => m.features))]
  dupes(shared.map((f) => f.id), 'feature id')
  // Only one breed applies, so breeds may reuse ids among themselves, not with shared features.
  for (const b of breeds ?? []) {
    const own = b.progression.flatMap((st) => st.features).map((f) => f.id)
    dupes(own, `breed “${b.id}” feature id`)
    for (const fid of new Set(own)) if (shared.some((f) => f.id === fid)) c.warn('', `breed “${b.id}” feature id “${fid}” is also a base or variant feature id`)
  }
  dupes((breeds ?? []).map((b) => b.id), 'breed id')
  dupes((archetypes ?? []).map((a) => a.id), 'archetype id')
  const archetypeIds = new Set((archetypes ?? []).map((a) => a.id))
  const usedArchetypes = new Set(
    [
      ...shared,
      ...(breeds ?? []).flatMap((b) => b.progression.flatMap((st) => st.features)),
      ...(exhaustionClock?.thresholdEffects ?? [])
    ].flatMap((x) => Object.keys(x.byArchetype ?? {}))
  )
  for (const k of usedArchetypes) if (!archetypeIds.has(k)) c.warn('archetypes', `byArchetype uses “${k}”, which isn’t one of the overlay’s archetypes`)
  if (resourcePool) dupes((resourcePool.tiers ?? []).map((t) => t.id), 'tier id')
  dupes((scalingDice ?? []).map((d) => d.id), 'scaling die id')
  const die = resourcePool?.overflow?.diePerPoint
  if (die && !(scalingDice ?? []).some((d) => d.id === die)) c.warn('resourcePool.overflow.diePerPoint', `“${die}” isn’t one of the overlay’s scaling dice`)
  // References to the ability choice need one.
  const refs = [
    ...[...baseProgression, ...(breeds ?? []).flatMap((b) => b.progression)].flatMap((st) => Object.keys(st.abilityBonuses ?? {})),
    ...(saveDcFormula ? [saveDcFormula.ability] : []),
    ...(resourcePool?.capacity?.abilities ?? [])
  ].filter(isChoiceRef)
  if (refs.length && !abilityChoice) c.warn('abilityChoice', `${[...new Set(refs)].join(', ')} need an abilityChoice so characters can choose`)
  if (forkLevel !== undefined && variants.length === 0) c.warn('variants', 'no variants: nothing is chosen at the fork')

  if (c.errors.length || id === undefined || name === undefined || !category || loreSummary === undefined || !saveDcFormula || forkLevel === undefined) {
    return { overlay: null, errors: c.errors.length ? c.errors : ['overlay: is incomplete'], warnings: c.warnings }
  }
  const overlay: SpeciesOverlayDefinition = {
    schema: OVERLAY_SCHEMA,
    id,
    name,
    category,
    loreSummary,
    saveDcFormula,
    weaknesses,
    baseProgression,
    forkLevel,
    variants
  }
  if (labels && Object.keys(labels).length) overlay.labels = labels
  if (languagesAdded?.length) overlay.languagesAdded = languagesAdded
  if (version !== undefined) overlay.version = version
  if (abilityChoice) overlay.abilityChoice = abilityChoice
  if (breeds?.length) overlay.breeds = breeds
  if (scalingDice?.length) overlay.scalingDice = scalingDice
  if (archetypes?.length) overlay.archetypes = archetypes
  if (abilityRules && (abilityRules.locks || abilityRules.substitutions)) overlay.abilityRules = abilityRules
  if (resourcePool) overlay.resourcePool = resourcePool
  if (exhaustionClock) overlay.exhaustionClock = exhaustionClock
  return { overlay, errors: [], warnings: c.warnings }
}

/** Looks like an overlay (or a pack of them) rather than another kind of JSON file. */
export function isOverlayPack(raw: unknown): boolean {
  if (Array.isArray(raw)) return raw.length > 0 && raw.every((x) => isObj(x) && x.schema === OVERLAY_SCHEMA)
  if (!isObj(raw)) return false
  if (raw.schema === OVERLAY_SCHEMA) return true
  return Array.isArray(raw.overlays) && raw.overlays.length > 0 && raw.overlays.every((x) => isObj(x) && x.schema === OVERLAY_SCHEMA)
}

export interface OverlayPackResult {
  overlays: SpeciesOverlayDefinition[]
  /** One message per problem, prefixed with the overlay's name or position. */
  errors: string[]
  warnings: string[]
}

/** Reads a `.overlay.json` file: one definition, a list of them or `{ "overlays": [...] }`. */
export function readOverlayPack(raw: unknown): OverlayPackResult {
  const list = Array.isArray(raw) ? raw : isObj(raw) && Array.isArray(raw.overlays) ? raw.overlays : [raw]
  const out: OverlayPackResult = { overlays: [], errors: [], warnings: [] }
  list.slice(0, 50).forEach((item, i) => {
    const r = validateOverlay(item)
    const label = isObj(item) && typeof item.name === 'string' && item.name ? item.name : list.length > 1 ? `Overlay ${i + 1}` : 'Overlay'
    out.errors.push(...r.errors.map((e) => `${label} › ${e}`))
    out.warnings.push(...r.warnings.map((w) => `${label} › ${w}`))
    if (r.overlay) out.overlays.push(r.overlay)
  })
  if (list.length > 50) out.warnings.push(`Only the first 50 of ${list.length} overlays were read`)
  return out
}

/* ------------------------------ character state ------------------------------ */

const clampNum = (v: unknown, d: number, min: number, max: number) => {
  const n = typeof v === 'string' && v.trim() !== '' ? Number(v) : v
  return typeof n === 'number' && Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : d
}
const roundHours = (h: number) => Math.round(h * 60) / 60

/** A tag typed by the DM, in the form packs use ("Direct sunlight" → "direct_sunlight"). */
export function slugTag(text: string): string {
  return text
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9_-]+/g, '_')
    .replace(/^[_-]+|[_-]+$/g, '')
    .slice(0, 64)
}

export function newOverlayState(def: Pick<SpeciesOverlayDefinition, 'id'>, level?: number): CharacterOverlayState {
  const s: CharacterOverlayState = {
    overlayId: def.id,
    selectedVariantId: null,
    currentResourcePoints: 0,
    hoursSinceLastFed: 0,
    overlayExhaustionLevel: 0,
    activeEnvironmentalTags: [],
    activeRoundSuppressions: []
  }
  if (level !== undefined) s.level = level
  return s
}

const ABILITY_WORDS: Record<string, OverlayAbility> = {
  strength: 'STR',
  dexterity: 'DEX',
  constitution: 'CON',
  intelligence: 'INT',
  wisdom: 'WIS',
  charisma: 'CHA'
}

/** "STR", "str" or "Strength" → "STR"; undefined for anything else. */
export function overlayAbility(v: unknown): OverlayAbility | undefined {
  if (typeof v !== 'string') return undefined
  const t = v.trim()
  const up = t.toUpperCase()
  if ((OVERLAY_ABILITIES as readonly string[]).includes(up)) return up as OverlayAbility
  return ABILITY_WORDS[t.toLowerCase()]
}

/** A character's ability choice from stored or imported data (short names `primary`, `secondary`, `levelBonus` too). */
export function normalizeAbilityChoice(raw: unknown): AbilityChoiceState | undefined {
  if (!isObj(raw)) return undefined
  const primaryAbility = overlayAbility(raw.primaryAbility ?? raw.primary)
  if (!primaryAbility) return undefined
  const mode: AbilityChoiceMode = raw.mode === 'split' ? 'split' : 'single'
  const out: AbilityChoiceState = { mode, primaryAbility }
  const secondary = overlayAbility(raw.secondaryAbility ?? raw.secondary)
  if (mode === 'split' && secondary && secondary !== primaryAbility) out.secondaryAbility = secondary
  const bonus = overlayAbility(raw.levelBonusAbility ?? raw.levelBonus ?? raw.level4BonusAbility)
  if (bonus) out.levelBonusAbility = bonus
  return out
}

/** Cleans an overlay state read from the database, a snapshot, a bundle or the renderer; null = none. */
export function normalizeOverlayState(raw: unknown): CharacterOverlayState | null {
  if (!isObj(raw)) return null
  const overlayId = typeof raw.overlayId === 'string' ? raw.overlayId.trim().slice(0, 64) : ''
  if (!overlayId) return null
  const tags = (v: unknown) =>
    Array.isArray(v) ? [...new Set(v.filter((t): t is string => typeof t === 'string').map(slugTag).filter(Boolean))].slice(0, 40) : []
  const s: CharacterOverlayState = {
    overlayId,
    selectedVariantId: typeof raw.selectedVariantId === 'string' && raw.selectedVariantId ? raw.selectedVariantId.slice(0, 64) : null,
    currentResourcePoints: Math.round(clampNum(raw.currentResourcePoints, 0, 0, 10000)),
    hoursSinceLastFed: roundHours(clampNum(raw.hoursSinceLastFed, 0, 0, 1000000)),
    overlayExhaustionLevel: Math.round(clampNum(raw.overlayExhaustionLevel, 0, 0, 10)),
    activeEnvironmentalTags: tags(raw.activeEnvironmentalTags),
    activeRoundSuppressions: Array.isArray(raw.activeRoundSuppressions)
      ? raw.activeRoundSuppressions
          .filter(isObj)
          .map((x) => ({
            tag: typeof x.tag === 'string' ? slugTag(x.tag) : '',
            expiresAtTurnStartOfCombatantId: typeof x.expiresAtTurnStartOfCombatantId === 'string' ? x.expiresAtTurnStartOfCombatantId.slice(0, 64) : ''
          }))
          .filter((x) => x.tag)
          .slice(0, 40)
      : []
  }
  if (Array.isArray(raw.sanctuaryLocations)) {
    const list = raw.sanctuaryLocations
      .filter(isObj)
      .map((x) => ({
        name: typeof x.name === 'string' ? x.name.trim().slice(0, 120) : '',
        plane: (SANCTUARY_PLANES as readonly unknown[]).includes(x.plane) ? (x.plane as SanctuaryPlane) : ('material' as const)
      }))
      .filter((x) => x.name)
      .slice(0, 20)
    if (list.length) s.sanctuaryLocations = list
  }
  if (typeof raw.customNotes === 'string' && raw.customNotes.trim()) s.customNotes = raw.customNotes.slice(0, 4000)
  const atMax = clampNum(raw.hoursAtMaxLevel, 0, 0, 1000000)
  if (atMax > 0) s.hoursAtMaxLevel = roundHours(atMax)
  if (raw.level !== undefined && raw.level !== null && raw.level !== '') s.level = Math.round(clampNum(raw.level, 1, 1, 20))
  const choice = normalizeAbilityChoice(raw.abilityChoice)
  if (choice) s.abilityChoice = choice
  const id = (v: unknown) => (typeof v === 'string' && v.trim() ? v.trim().slice(0, 64) : null)
  if (raw.selectedBreedId !== undefined) s.selectedBreedId = id(raw.selectedBreedId)
  if (raw.classArchetype !== undefined) s.classArchetype = id(raw.classArchetype)
  const poolHours = clampNum(raw.resourceHours, 0, 0, 1000000)
  if (poolHours > 0) s.resourceHours = roundHours(poolHours)
  const poolAbility = overlayAbility(raw.resourceAbility)
  if (poolAbility) s.resourceAbility = poolAbility
  return s
}

/* ------------------------------ the resource pool ------------------------------ */

/**
 * Adds (or takes away) pool points. Without a cap the pool just grows; with a cap and no
 * overflow rule it stops at the cap; with an overflow rule every point past the cap releases
 * the pool (`overflows` lists how many points each release held) and it drops to `resetTo`.
 */
export function addPoolPoints(points: number, amount: number, cap: number | null, overflow?: Pick<PoolOverflow, 'resetTo'>): { points: number; overflows: number[] } {
  const start = Math.max(0, Math.round(points))
  const add = Math.round(amount)
  if (add <= 0) return { points: Math.max(0, start + add), overflows: [] }
  if (cap === null) return { points: start + add, overflows: [] }
  if (!overflow) return { points: Math.max(start, Math.min(cap, start + add)), overflows: [] }
  const reset = Math.max(0, Math.min(cap, overflow.resetTo ?? 0))
  const overflows: number[] = []
  let p = start
  // Already past the cap (set by hand, an older cap): that is a release too.
  if (p > cap) {
    overflows.push(p)
    p = reset
  }
  for (let i = 0; i < Math.min(add, 1_000_000); i++) {
    p += 1
    if (p > cap) {
      overflows.push(p)
      p = reset
    }
  }
  return { points: p, overflows }
}

/**
 * Runs the pool's timed gain for `minutes` of game time: every `everyHours` hours it gains
 * `amount` points (hours in between carry over in `resourceHours`).
 */
export function stepPoolTime(
  pool: OverlayResourcePool | undefined,
  state: CharacterOverlayState,
  minutes: number,
  cap: number | null
): { state: CharacterOverlayState; gained: number; overflows: number[] } {
  const every = pool?.gain?.everyHours
  if (!pool || !every || !(minutes > 0)) return { state, gained: 0, overflows: [] }
  const hours = (state.resourceHours ?? 0) + minutes / 60
  const times = Math.floor(hours / every + 1e-9)
  const rest = roundHours(Math.max(0, hours - times * every))
  const gained = times * (pool.gain?.amount ?? 1)
  const r = addPoolPoints(state.currentResourcePoints, gained, cap, pool.overflow)
  const next: CharacterOverlayState = { ...state, currentResourcePoints: r.points }
  if (rest > 0) next.resourceHours = rest
  else delete next.resourceHours
  return { state: next, gained, overflows: r.overflows }
}

/* ---------------------------- the exhaustion clock ---------------------------- */

export type ClockStage = 'none' | 'exhausted' | 'stasis' | 'dying' | 'fatal'

export interface ClockStatus {
  level: number
  max: number
  stage: ClockStage
  /** Hours without feeding until the next level; null at the last level. */
  hoursToNextLevel: number | null
  /** Soul consumption at the last level: hours left before it is fatal. */
  hoursToFatal: number | null
  /** Tags the threshold effects switch off at this level. */
  suppressedTags: string[]
  /** Threshold effects in force. */
  effects: OverlayThresholdEffect[]
  outcome: MaxLevelOutcome
}

/** Levels the clock has added after `hours` without feeding (without the cap). */
function levelsAt(clock: ExhaustionClock, hours: number): number {
  if (hours < clock.initialGraceHours) return 0
  if (!(clock.stepHours > 0)) return 1
  return 1 + Math.floor((hours - clock.initialGraceHours) / clock.stepHours + 1e-9)
}

/** When the n-th level (counted from 1) is reached, in hours without feeding. */
function thresholdHours(clock: ExhaustionClock, n: number): number {
  if (n <= 1 || !(clock.stepHours > 0)) return clock.initialGraceHours
  return clock.initialGraceHours + (n - 1) * clock.stepHours
}

export function outcomeOf(clock: ExhaustionClock): MaxLevelOutcome {
  return clock.maxLevelOutcome ?? { type: 'torpor' }
}

export function clockStatus(clock: ExhaustionClock, state: Pick<CharacterOverlayState, 'hoursSinceLastFed' | 'overlayExhaustionLevel' | 'hoursAtMaxLevel'>): ClockStatus {
  const max = clock.maxLevelBeforeStasis
  const level = Math.min(max, Math.max(0, state.overlayExhaustionLevel))
  const outcome = outcomeOf(clock)
  const effects = clock.thresholdEffects.filter((t) => t.minExhaustionLevel <= level)
  const suppressedTags = [...new Set(effects.flatMap((t) => t.suppressesTags))]
  let hoursToNextLevel: number | null = null
  if (level < max) {
    const n = levelsAt(clock, state.hoursSinceLastFed) + 1
    hoursToNextLevel = clock.stepHours > 0 || n === 1 ? roundHours(Math.max(0, thresholdHours(clock, n) - state.hoursSinceLastFed)) : null
  }
  let stage: ClockStage = level === 0 ? 'none' : 'exhausted'
  let hoursToFatal: number | null = null
  if (level === max) {
    if (outcome.type === 'soul_consumption') {
      hoursToFatal = roundHours(Math.max(0, (outcome.graceHoursBeforeFatal ?? 0) - (state.hoursAtMaxLevel ?? 0)))
      stage = hoursToFatal > 0 ? 'dying' : 'fatal'
    } else stage = 'stasis'
  }
  return { level, max, stage, hoursToNextLevel, hoursToFatal, suppressedTags, effects, outcome }
}

export type OverlayClockEvent =
  | { kind: 'level'; from: number; to: number }
  | { kind: 'stasis' }
  | { kind: 'dying'; hoursToFatal: number }
  | { kind: 'fatal' }

/**
 * Runs the clock for `minutes` of game time: hours since feeding grow, every threshold crossed
 * adds a level (up to the last), and time at the last level counts towards a fatal outcome.
 * Feeding (hours back to 0) doesn't remove levels: the pack's clear rule says what does.
 */
export function stepOverlayClock(
  clock: ExhaustionClock | undefined,
  state: CharacterOverlayState,
  minutes: number
): { state: CharacterOverlayState; events: OverlayClockEvent[] } {
  if (!(minutes > 0)) return { state, events: [] }
  const h0 = state.hoursSinceLastFed
  const h1 = roundHours(h0 + minutes / 60)
  if (!clock) return { state: { ...state, hoursSinceLastFed: h1 }, events: [] }
  const max = clock.maxLevelBeforeStasis
  const before = clockStatus(clock, state)
  const level0 = before.level
  const crossed = Math.max(0, levelsAt(clock, h1) - levelsAt(clock, h0))
  const level1 = Math.min(max, level0 + crossed)
  let atMax = state.hoursAtMaxLevel ?? 0
  if (level0 === max) atMax += h1 - h0
  else if (level1 === max) {
    // The (max - level0)-th threshold crossed in this interval is when the last level was reached.
    const reachedAt = thresholdHours(clock, levelsAt(clock, h0) + (max - level0))
    atMax = h1 - Math.max(h0, reachedAt)
  }
  const next: CharacterOverlayState = { ...state, hoursSinceLastFed: h1, overlayExhaustionLevel: level1 }
  if (level1 === max && atMax > 0) next.hoursAtMaxLevel = roundHours(atMax)
  else delete next.hoursAtMaxLevel
  const after = clockStatus(clock, next)
  const events: OverlayClockEvent[] = []
  if (level1 > level0) events.push({ kind: 'level', from: level0, to: level1 })
  if (after.stage !== before.stage) {
    if (after.stage === 'stasis') events.push({ kind: 'stasis' })
    if (after.stage === 'dying') events.push({ kind: 'dying', hoursToFatal: after.hoursToFatal ?? 0 })
    if (after.stage === 'fatal') events.push({ kind: 'fatal' })
  }
  return { state: next, events }
}

/** The character fed: hours since feeding start again (levels stay; see the clear rule). */
export function fedState(state: CharacterOverlayState): CharacterOverlayState {
  const next = { ...state, hoursSinceLastFed: 0 }
  return next
}

/** Sets the clock's level by hand (feeding cleared a level, a recovery, a DM ruling). */
export function withExhaustionLevel(clock: ExhaustionClock | undefined, state: CharacterOverlayState, level: number): CharacterOverlayState {
  const max = clock?.maxLevelBeforeStasis ?? 10
  const lv = Math.max(0, Math.min(max, Math.round(level)))
  const next: CharacterOverlayState = { ...state, overlayExhaustionLevel: lv }
  if (lv < max) delete next.hoursAtMaxLevel
  return next
}

/** Words for a clock event, e.g. "Wilting reaches level 2". */
export function clockEventText(clockName: string, e: OverlayClockEvent, clock?: ExhaustionClock): string {
  switch (e.kind) {
    case 'level':
      return `${clockName} reaches level ${e.to}`
    case 'stasis':
      return `${clockName}: last level reached — stasis`
    case 'dying': {
      const h = e.hoursToFatal
      const req = clock?.maxLevelOutcome?.recoveryRequirement
      return `${clockName}: last level reached — fatal in ${hoursText(h)}${req ? ` unless: ${req}` : ''}`
    }
    case 'fatal':
      return `${clockName}: the outcome is fatal${clock?.maxLevelOutcome?.fatalNote ? ` — ${clock.maxLevelOutcome.fatalNote}` : ''}`
  }
}

export function hoursText(h: number): string {
  if (h <= 0) return 'no time'
  if (h < 1) return `${Math.max(1, Math.round(h * 60))} min`
  if (h < 48) return `${Math.round(h * 10) / 10} h`
  const d = Math.floor(h / 24)
  const rest = Math.round(h - d * 24)
  return rest ? `${d} d ${rest} h` : `${d} d`
}
