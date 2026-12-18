/**
 * House rules that run: the catalogue of rule kinds the app knows how to apply, their editable
 * settings (params) with defaults, validation, and `activeRules()`, which works out which rules
 * apply to a campaign. Pure: used by Main (repo, bundle import) and the renderer.
 */
import type { GameRules } from './domain'

export const HOUSE_RULE_KINDS = [
  'traitSaveDc',
  'naturalArmor',
  'scaling',
  'dimLight',
  'terms',
  'languages',
  'travelScale',
  'renown',
  'twoActions',
  'opportunityAttacks',
  'charging',
  'downed',
  'delay',
  'freeSpeech',
  'tempHp',
  'enchantments',
  'materials',
  'reference'
] as const
export type HouseRuleKind = (typeof HOUSE_RULE_KINDS)[number]

export const HOUSE_RULE_AREAS = ['Characters', 'Combat', 'Items', 'World', 'Reference'] as const
export type HouseRuleArea = (typeof HOUSE_RULE_AREAS)[number]

/* --------------------------------- params -------------------------------- */

export interface TraitSaveDcParams {
  /** DC = base + (level) + ability modifier (+ proficiency). */
  base: number
  addLevel: boolean
  addProficiency: boolean
}

export interface NaturalArmorParams {
  /** Highest DEX bonus natural armor can add; null = uncapped. */
  maxDex: number | null
}

export interface ScalingParams {
  /** Levels at which scaling combat dice and riders improve. */
  combatLevels: number[]
  /** Levels at which every-3-levels magic progressions gain one. */
  magicLevels: number[]
  /** What a magic progression starts at, at 1st level. */
  magicBase: number
  /** 3.5e campaigns: the unified schedule, or every 3 levels for everything. */
  legacy35: 'unified' | 'every3'
}

export interface DimLightParams {
  /** The trait's name, e.g. "Low-Light Vision". */
  name: string
  /** The legacy trait it replaces (renamed on display). */
  replaces: string
  /** Passive Perception penalty for sight in dim light without the trait (or darkvision). */
  penalty: number
}

export interface TermPair {
  from: string
  to: string
  /** Only replace when the case matches exactly (e.g. "Weave", not "weave a spell"). */
  matchCase: boolean
}

export interface TermsParams {
  pairs: TermPair[]
}

export interface LanguageEntry {
  name: string
  family: string
  /** Legacy language names this one replaces (renamed on display, suggested on characters). */
  replaces: string[]
  /** Who speaks it. */
  notes: string
}

export interface LanguagesParams {
  languages: LanguageEntry[]
}

export interface TravelScaleParams {
  milesPerHex: number
}

export interface RenownParams {
  /** Renown needed in a faction before taking levels in its subclass. */
  threshold: number
}

export interface TwoActionsParams {
  /** Character level that grants the extra action. */
  level: number
  /** Actions per turn from that level. */
  actions: number
  /** NPCs and monsters of this CR or higher get them too. */
  creatureCr: number
}

export interface OpportunityAttackParams {
  /** Ending a move longer than this (feet) in an enemy's reach provokes. */
  minMove: number
}

export interface ChargingParams {
  /** Only creatures with this feat get an attack of opportunity against a charge. */
  feat: string
}

export interface DownedParams {
  /** The option is open while the character has at most this many failed death saves. */
  maxFailed: number
  stabilize: boolean
  inspire: boolean
  /** Once each time the character drops to 0 HP. */
  oncePerDowned: boolean
}

export interface TempHpParams {
  /** Temporary hit points stack up to this many (a single larger grant still applies). */
  cap: number
}

export const ENCHANTMENT_EFFECTS = ['keen', 'bleed', 'concussive', 'sharpness', 'note'] as const
export type EnchantmentEffect = (typeof ENCHANTMENT_EFFECTS)[number]

export interface Enchantment {
  id: string
  name: string
  effect: EnchantmentEffect
  /** keen: how many times it doubles the threat range. */
  keenSteps: number
  /** bleed / concussive: damage dice. */
  dice: string
  /** bleed: rounds it lasts. */
  rounds: number
  /** concussive: also triggers on a miss within this many of the target's AC. */
  within: number
  /** sharpness: extra damage on a critical hit. */
  bonus: number
  /** Damage types the weapon must deal; empty = any weapon. */
  damageTypes: string[]
  costGp: number
  text: string
}

export interface EnchantmentsParams {
  items: Enchantment[]
  /** Keen can't widen a threat range beyond this natural roll (13 = 13–20). */
  keenFloor: number
}

export interface MaterialsParams {
  masterworkAttack: number
  masterworkSaves: number
  masterworkCostGp: number
  /** Adamantine weapons: hits on constructs are critical hits (constructs count as objects). */
  adamantineConstructs: boolean
  /** Name of the light armor metal (replaces mithral). */
  lightMetal: string
  /** Armor categories it moves down (heavy → medium → light → unarmored). */
  lightMetalSteps: number
  /** Added to the armor's max DEX bonus. */
  lightMetalMaxDex: number
}

export interface ReferenceParams {
  /** Not finalized yet: listed as pending in the quick reference. */
  pending: boolean
}

export type EmptyParams = Record<string, never>

export interface HouseRuleParamsMap {
  traitSaveDc: TraitSaveDcParams
  naturalArmor: NaturalArmorParams
  scaling: ScalingParams
  dimLight: DimLightParams
  terms: TermsParams
  languages: LanguagesParams
  travelScale: TravelScaleParams
  renown: RenownParams
  twoActions: TwoActionsParams
  opportunityAttacks: OpportunityAttackParams
  charging: ChargingParams
  downed: DownedParams
  delay: EmptyParams
  freeSpeech: EmptyParams
  tempHp: TempHpParams
  enchantments: EnchantmentsParams
  materials: MaterialsParams
  reference: ReferenceParams
}

export type HouseRuleParams = HouseRuleParamsMap[HouseRuleKind]

/** World content: a house rule of the setting. Campaigns can switch single rules off. */
export interface HouseRuleRecord {
  id: string
  worldId: string
  kind: HouseRuleKind
  title: string
  /** The rule in the DM's words (plain text; `|` tables and `-` lists are shown as such). */
  text: string
  params: HouseRuleParams
  /** Game rules it applies to; empty = every campaign. */
  editions: GameRules[]
  enabled: boolean
  sortOrder: number
  createdAt: number
  updatedAt: number
}

export type HouseRuleCreate = Pick<HouseRuleRecord, 'kind'> & Partial<Pick<HouseRuleRecord, 'title' | 'text' | 'params' | 'editions' | 'enabled'>>
export type HouseRulePatch = Partial<Pick<HouseRuleRecord, 'title' | 'text' | 'params' | 'editions' | 'enabled' | 'sortOrder'>>

/* -------------------------------- defaults -------------------------------- */

/** One example of each effect; a DM's own table comes from the House Rules page or an import. */
const ENCHANTMENT_DEFAULTS: Omit<Enchantment, 'id'>[] = [
  { name: 'Keen', effect: 'keen', keenSteps: 1, dice: '', rounds: 0, within: 0, bonus: 0, damageTypes: [], costGp: 0, text: 'Doubles the threat range (20 → 19–20, 19–20 → 17–20).' },
  { name: 'Bleeding', effect: 'bleed', keenSteps: 0, dice: '1d4', rounds: 10, within: 0, bonus: 0, damageTypes: ['piercing', 'slashing'], costGp: 0, text: 'On a critical hit the target bleeds 1d4 at the start of each of its turns for 10 rounds.' },
  { name: 'Concussive', effect: 'concussive', keenSteps: 0, dice: '1d6', rounds: 0, within: 2, bonus: 0, damageTypes: ['bludgeoning'], costGp: 0, text: '1d6 extra on a hit, or on a miss within 2 of the AC.' },
  { name: 'Sharpness', effect: 'sharpness', keenSteps: 0, dice: '', rounds: 0, within: 0, bonus: 5, damageTypes: ['piercing', 'slashing'], costGp: 0, text: '+5 damage on a critical hit.' }
]

/** Slug-like id for list entries (stable across edits of other fields). */
export function entryId(name: string, taken: Iterable<string> = []): string {
  const base =
    name
      .toLowerCase()
      .normalize('NFKD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '') || 'entry'
  const used = new Set(taken)
  if (!used.has(base)) return base
  for (let n = 2; ; n++) if (!used.has(`${base}-${n}`)) return `${base}-${n}`
}

export function defaultEnchantments(): Enchantment[] {
  const ids: string[] = []
  return ENCHANTMENT_DEFAULTS.map((e) => {
    const id = entryId(e.name, ids)
    ids.push(id)
    return { ...e, id, damageTypes: [...e.damageTypes] }
  })
}

const lang = (name: string, family: string, replaces: string[] = [], notes = ''): LanguageEntry => ({ name, family, replaces, notes })

/** The standard and exotic languages of the SRD; a setting renames them or adds its own. */
export function defaultLanguages(): LanguageEntry[] {
  return [
    lang('Common', 'Standard', [], 'Humans'),
    lang('Dwarvish', 'Standard', [], 'Dwarves'),
    lang('Elvish', 'Standard', [], 'Elves'),
    lang('Giant', 'Standard', [], 'Ogres, giants'),
    lang('Gnomish', 'Standard', [], 'Gnomes'),
    lang('Goblin', 'Standard', [], 'Goblinoids'),
    lang('Halfling', 'Standard', [], 'Halflings'),
    lang('Orc', 'Standard', [], 'Orcs'),
    lang('Abyssal', 'Exotic', [], 'Demons'),
    lang('Celestial', 'Exotic', [], 'Celestials'),
    lang('Draconic', 'Exotic', [], 'Dragons, dragonborn'),
    lang('Deep Speech', 'Exotic', [], 'Aboleths, cloakers'),
    lang('Infernal', 'Exotic', [], 'Devils'),
    lang('Primordial', 'Exotic', [], 'Elementals'),
    lang('Sylvan', 'Exotic', [], 'Fey creatures'),
    lang('Undercommon', 'Exotic', [], 'Underground traders')
  ]
}

/** No renames until the DM adds the setting's names. */
export function defaultTerms(): TermPair[] {
  return []
}

export function defaultParams<K extends HouseRuleKind>(kind: K): HouseRuleParamsMap[K] {
  const d: { [P in HouseRuleKind]: () => HouseRuleParamsMap[P] } = {
    traitSaveDc: () => ({ base: 8, addLevel: false, addProficiency: true }),
    naturalArmor: () => ({ maxDex: null }),
    scaling: () => ({ combatLevels: [4, 8, 12, 16, 20], magicLevels: [3, 6, 9, 12, 15, 18], magicBase: 2, legacy35: 'unified' }),
    dimLight: () => ({ name: 'Low-Light Vision', replaces: '', penalty: 5 }),
    terms: () => ({ pairs: defaultTerms() }),
    languages: () => ({ languages: defaultLanguages() }),
    travelScale: () => ({ milesPerHex: 6 }),
    renown: () => ({ threshold: 5 }),
    twoActions: () => ({ level: 5, actions: 2, creatureCr: 5 }),
    opportunityAttacks: () => ({ minMove: 5 }),
    charging: () => ({ feat: 'Combat Reflexes' }),
    downed: () => ({ maxFailed: 0, stabilize: true, inspire: true, oncePerDowned: true }),
    delay: () => ({}),
    freeSpeech: () => ({}),
    tempHp: () => ({ cap: 10 }),
    enchantments: () => ({ items: defaultEnchantments(), keenFloor: 13 }),
    materials: () => ({
      masterworkAttack: 1,
      masterworkSaves: 0,
      masterworkCostGp: 300,
      adamantineConstructs: false,
      lightMetal: 'Mithral',
      lightMetalSteps: 1,
      lightMetalMaxDex: 2
    }),
    reference: () => ({ pending: false })
  }
  return d[kind]()
}

/* ------------------------------- catalogue ------------------------------- */

export interface HouseRuleKindMeta {
  label: string
  area: HouseRuleArea
  /** Where the app applies it. */
  where: string
  /** Default title and text for a new rule of this kind. */
  title: string
  text: string
  /** Editions it applies to by default (empty = all). */
  editions: GameRules[]
}

export const HOUSE_RULE_META: Record<HouseRuleKind, HouseRuleKindMeta> = {
  traitSaveDc: {
    label: 'Trait save DC',
    area: 'Characters',
    where: 'Character editor and party cards: save DCs for species traits and innate abilities.',
    title: 'Trait save DC',
    text: 'Saving throws against species traits and innate abilities use DC = 8 + proficiency bonus + the relevant ability modifier.',
    editions: []
  },
  naturalArmor: {
    label: 'Uncapped natural armor',
    area: 'Characters',
    where: 'Armor Class from natural armor (character editor). Without the rule the app caps DEX at +2, like medium armor.',
    title: 'Uncapped natural armor',
    text: 'Natural armor that adds Dexterity has no cap on the Dexterity bonus.',
    editions: []
  },
  scaling: {
    label: 'Scaling schedule',
    area: 'Characters',
    where: 'Scaling features on characters (current dice and next step), level-up notices.',
    title: 'Scaling schedule',
    text: 'Scaling combat dice and riders improve at 4th, 8th, 12th, 16th and 20th level; progressions that grow every few levels gain one at 3rd, 6th, 9th, 12th, 15th and 18th.',
    editions: []
  },
  dimLight: {
    label: 'Dim-light trait',
    area: 'Characters',
    where: 'Party page light setting (passive Perception in dim light), renamed in senses and stat blocks.',
    title: 'Dim-light vision',
    text: 'With Low-Light Vision, dim light within its range counts as bright light for sight-based Perception.',
    editions: ['5.5e']
  },
  terms: {
    label: 'Setting terms',
    area: 'World',
    where: 'Stat blocks, the compendium and SRD creatures added to the world show the setting’s names.',
    title: 'Setting terminology',
    text: 'Use the setting’s names for planes, places and materials.',
    editions: []
  },
  languages: {
    label: 'Languages',
    area: 'World',
    where: 'Language suggestions on characters, renamed languages in stat blocks and imports.',
    title: 'Languages',
    text: 'The languages spoken in the setting, and the standard languages each one replaces.',
    editions: []
  },
  travelScale: {
    label: 'Travel scale',
    area: 'World',
    where: 'Map grid panel: a hex scale preset; the ruler shows miles and travel days.',
    title: 'Travel scale',
    text: 'Regional maps use 6 miles per hex.',
    editions: []
  },
  renown: {
    label: 'Faction renown',
    area: 'Characters',
    where: 'Renown on characters and faction pages; a warning when a character below the threshold has levels in the faction’s subclass.',
    title: 'Faction renown',
    text: 'Taking levels in a faction’s subclass needs at least this much renown with that faction.',
    editions: []
  },
  twoActions: {
    label: 'Two actions',
    area: 'Combat',
    where: 'Combat tracker: action pips per combatant, reset at the start of each turn.',
    title: 'Two actions per turn',
    text: 'From 5th level, combatants take two actions each turn; NPCs and monsters get them from CR 5.',
    editions: []
  },
  opportunityAttacks: {
    label: 'Opportunity attacks',
    area: 'Combat',
    where: 'Combat tracker: turn reminder.',
    title: 'Opportunity attacks',
    text: 'Ending a move of more than 5 feet within an enemy’s reach also provokes an opportunity attack.',
    editions: []
  },
  charging: {
    label: 'Charging',
    area: 'Combat',
    where: 'Combat tracker: turn reminder naming the combatants with the feat.',
    title: 'Charging',
    text: 'A charge provokes opportunity attacks only from creatures with the Combat Reflexes feat.',
    editions: []
  },
  downed: {
    label: 'Downed option',
    area: 'Combat',
    where: 'Death saves on the combat tracker and party cards: stabilize or give an ally Heroic Inspiration.',
    title: 'Downed option',
    text: 'At 0 hit points with no failed death saves, a character can stabilize or give an ally Heroic Inspiration instead of rolling a death save.',
    editions: ['5e', '5.5e']
  },
  delay: {
    label: 'Delay',
    area: 'Combat',
    where: 'Combat tracker: Delay and Act now; the initiative order stays the same next round.',
    title: 'Delay',
    text: 'A combatant can delay its turn and act later in the round; its place in the initiative order stays the same.',
    editions: []
  },
  freeSpeech: {
    label: 'Free speech',
    area: 'Combat',
    where: 'Combat tracker: turn reminder.',
    title: 'Speech is a free action',
    text: 'Speaking is a free action anyone can take at any point, on anyone’s turn.',
    editions: []
  },
  tempHp: {
    label: 'Temp HP stacking',
    area: 'Combat',
    where: 'Every HP box (party cards, combat tracker): temporary hit points add up to the cap.',
    title: 'Temporary hit points stack',
    text: 'Temporary hit points from different sources add up, to a maximum of 10.',
    editions: []
  },
  enchantments: {
    label: 'Weapon enchantments',
    area: 'Items',
    where: 'Attacks on characters and the attack roller in combat: threat range, crit damage, bleeding, extra damage.',
    title: 'Weapon enchantments',
    text: 'Enchantments that change how weapons hit: keen threat ranges, bleeding, concussive and sharpness damage.',
    editions: []
  },
  materials: {
    label: 'Materials',
    area: 'Items',
    where: 'Armor Class and saves on characters, attack bonus and crits in the attack roller.',
    title: 'Materials',
    text: 'Masterwork weapons add 1 to attack rolls. Mithral armor counts as one category lighter and adds 2 to its max DEX bonus.',
    editions: []
  },
  reference: {
    label: 'Reference',
    area: 'Reference',
    where: 'Quick reference › House rules (not applied by the app).',
    title: 'House rule',
    text: '',
    editions: []
  }
}

/** One-line summary of what the rule's settings do. */
export function describeParams(kind: HouseRuleKind, raw: unknown): string {
  const p = normalizeParams(kind, raw) as never
  switch (kind) {
    case 'traitSaveDc': {
      const x = p as TraitSaveDcParams
      return `DC ${x.base}${x.addLevel ? ' + level' : ''} + ability modifier${x.addProficiency ? ' + proficiency' : ''}`
    }
    case 'naturalArmor': {
      const x = p as NaturalArmorParams
      return x.maxDex === null ? 'Natural armor adds the full DEX modifier' : `Natural armor adds DEX up to +${x.maxDex}`
    }
    case 'scaling': {
      const x = p as ScalingParams
      return `Combat at ${x.combatLevels.join(', ')}; magic ${x.magicBase} at 1st, +1 at ${x.magicLevels.join(', ')}`
    }
    case 'dimLight': {
      const x = p as DimLightParams
      return `${x.name} replaces ${x.replaces || 'nothing'}; dim light −${x.penalty} without it`
    }
    case 'terms':
      return (p as TermsParams).pairs.map((t) => `${t.from} → ${t.to}`).join(', ') || 'No renames'
    case 'languages': {
      const x = p as LanguagesParams
      const renames = x.languages.flatMap((l) => l.replaces.map((r) => `${r} → ${l.name}`))
      return `${x.languages.length} languages${renames.length ? `; ${renames.join(', ')}` : ''}`
    }
    case 'travelScale':
      return `${(p as TravelScaleParams).milesPerHex} miles per hex`
    case 'renown':
      return `Renown ${(p as RenownParams).threshold}+ for a faction subclass`
    case 'twoActions': {
      const x = p as TwoActionsParams
      return `${x.actions} actions from level ${x.level} (creatures from CR ${x.creatureCr})`
    }
    case 'opportunityAttacks':
      return `Ending a move of more than ${(p as OpportunityAttackParams).minMove} ft in reach provokes`
    case 'charging':
      return `A charge provokes only from ${(p as ChargingParams).feat || 'nobody'}`
    case 'downed': {
      const x = p as DownedParams
      const opts = [x.stabilize && 'stabilize', x.inspire && 'inspire an ally'].filter(Boolean).join(' or ') || 'nothing'
      const failed = x.maxFailed === 0 ? 'no failed death saves' : `≤ ${x.maxFailed} failed death save${x.maxFailed === 1 ? '' : 's'}`
      return `${opts} with ${failed}${x.oncePerDowned ? ', once each time downed' : ''}`
    }
    case 'delay':
      return 'Delay and act later in the round; order unchanged'
    case 'freeSpeech':
      return 'Speech is a free action on any turn'
    case 'tempHp':
      return `Temp HP stack up to ${(p as TempHpParams).cap}`
    case 'enchantments': {
      const x = p as EnchantmentsParams
      return `${x.items.length} enchantment${x.items.length === 1 ? '' : 's'}; keen up to ${x.keenFloor}–20`
    }
    case 'materials': {
      const x = p as MaterialsParams
      return `Masterwork +${x.masterworkAttack} attack / +${x.masterworkSaves} saves; ${x.lightMetal} armor ${x.lightMetalSteps} lighter, +${x.lightMetalMaxDex} max DEX${x.adamantineConstructs ? '; adamantine crits constructs' : ''}`
    }
    case 'reference':
      return (p as ReferenceParams).pending ? 'Pending: not finalized' : 'Reference only'
  }
}

/* -------------------------------- normalize ------------------------------ */

const obj = (v: unknown): Record<string, unknown> => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : {})
const num = (v: unknown, d: number, min = -1000, max = 100000): number => {
  const n = typeof v === 'string' && v.trim() !== '' ? Number(v) : v
  return typeof n === 'number' && Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : d
}
const int = (v: unknown, d: number, min = -1000, max = 100000) => Math.round(num(v, d, min, max))
const bool = (v: unknown, d: boolean) => (typeof v === 'boolean' ? v : d)
const str = (v: unknown, d = '', max = 200) => (typeof v === 'string' ? v.trim().slice(0, max) : d)
const levels = (v: unknown, d: number[]) => {
  if (!Array.isArray(v)) return d
  return [...new Set(v.map((x) => num(x, 0, -1, 1000)).filter((x) => Number.isInteger(x) && x >= 1 && x <= 30))].sort((a, b) => a - b)
}
const strings = (v: unknown, max = 40): string[] =>
  Array.isArray(v) ? [...new Set(v.map((x) => str(x, '', 80)).filter(Boolean))].slice(0, max) : typeof v === 'string' ? strings(v.split(/[,/;]/), max) : []

const DICE_RE = /^\d{1,3}d\d{1,4}(\s*[+-]\s*\d{1,4})?$/i
const dice = (v: unknown, d: string) => {
  const s = str(v, d, 40).replace(/\s+/g, '').toLowerCase()
  return DICE_RE.test(s) ? s : d
}

function normalizeEnchantment(raw: unknown, taken: string[]): Enchantment | null {
  const r = obj(raw)
  const name = str(r.name, '', 80)
  if (!name) return null
  const effect = (ENCHANTMENT_EFFECTS as readonly string[]).includes(r.effect as string) ? (r.effect as EnchantmentEffect) : 'note'
  const idIn = str(r.id, '', 80)
  const id = idIn && /^[a-z0-9-]+$/.test(idIn) && !taken.includes(idIn) ? idIn : entryId(name, taken)
  return {
    id,
    name,
    effect,
    keenSteps: int(r.keenSteps, effect === 'keen' ? 1 : 0, 0, 4),
    dice: dice(r.dice, effect === 'bleed' ? '1d4' : effect === 'concussive' ? '2d6' : ''),
    rounds: int(r.rounds, effect === 'bleed' ? 10 : 0, 0, 1000),
    within: int(r.within, effect === 'concussive' ? 3 : 0, 0, 20),
    bonus: int(r.bonus, 0, -100, 1000),
    damageTypes: strings(r.damageTypes, 12).map((t) => t.toLowerCase()),
    costGp: num(r.costGp, 0, 0, 100000000),
    text: str(r.text, '', 400)
  }
}

function normalizeLanguage(raw: unknown): LanguageEntry | null {
  const r = obj(raw)
  const name = str(r.name, '', 80)
  if (!name) return null
  return { name, family: str(r.family, '', 80), replaces: strings(r.replaces, 12), notes: str(r.notes, '', 300) }
}

function normalizeTerm(raw: unknown): TermPair | null {
  const r = obj(raw)
  const from = str(r.from, '', 80)
  const to = str(r.to, '', 80)
  return from && to && from !== to ? { from, to, matchCase: bool(r.matchCase, false) } : null
}

/** Validates a rule's settings, filling in defaults for anything missing or out of range. */
export function normalizeParams<K extends HouseRuleKind>(kind: K, raw: unknown): HouseRuleParamsMap[K] {
  const d = defaultParams(kind)
  const r = obj(raw)
  const out = ((): HouseRuleParams => {
    switch (kind) {
      case 'traitSaveDc': {
        const x = d as TraitSaveDcParams
        return { base: int(r.base, x.base, 0, 40), addLevel: bool(r.addLevel, x.addLevel), addProficiency: bool(r.addProficiency, x.addProficiency) }
      }
      case 'naturalArmor':
        return { maxDex: r.maxDex === null || r.maxDex === undefined || r.maxDex === '' ? null : int(r.maxDex, 0, 0, 20) }
      case 'scaling': {
        const x = d as ScalingParams
        return {
          combatLevels: levels(r.combatLevels, x.combatLevels),
          magicLevels: levels(r.magicLevels, x.magicLevels),
          magicBase: int(r.magicBase, x.magicBase, 0, 100),
          legacy35: r.legacy35 === 'every3' ? 'every3' : 'unified'
        }
      }
      case 'dimLight': {
        const x = d as DimLightParams
        return { name: str(r.name, '', 80) || x.name, replaces: typeof r.replaces === 'string' ? str(r.replaces, '', 80) : x.replaces, penalty: int(r.penalty, x.penalty, 0, 20) }
      }
      case 'terms':
        return { pairs: Array.isArray(r.pairs) ? r.pairs.map(normalizeTerm).filter((t): t is TermPair => !!t).slice(0, 200) : (d as TermsParams).pairs }
      case 'languages':
        return {
          languages: Array.isArray(r.languages) ? r.languages.map(normalizeLanguage).filter((l): l is LanguageEntry => !!l).slice(0, 300) : (d as LanguagesParams).languages
        }
      case 'travelScale':
        return { milesPerHex: num(r.milesPerHex, (d as TravelScaleParams).milesPerHex, 0.01, 10000) }
      case 'renown':
        return { threshold: int(r.threshold, (d as RenownParams).threshold, 0, 1000) }
      case 'twoActions': {
        const x = d as TwoActionsParams
        return { level: int(r.level, x.level, 1, 30), actions: int(r.actions, x.actions, 1, 5), creatureCr: num(r.creatureCr, x.creatureCr, 0, 40) }
      }
      case 'opportunityAttacks':
        return { minMove: int(r.minMove, (d as OpportunityAttackParams).minMove, 0, 1000) }
      case 'charging':
        return { feat: typeof r.feat === 'string' ? str(r.feat, '', 80) : (d as ChargingParams).feat }
      case 'downed': {
        const x = d as DownedParams
        return {
          maxFailed: int(r.maxFailed, x.maxFailed, 0, 2),
          stabilize: bool(r.stabilize, x.stabilize),
          inspire: bool(r.inspire, x.inspire),
          oncePerDowned: bool(r.oncePerDowned, x.oncePerDowned)
        }
      }
      case 'delay':
      case 'freeSpeech':
        return {}
      case 'tempHp':
        return { cap: int(r.cap, (d as TempHpParams).cap, 0, 10000) }
      case 'enchantments': {
        const x = d as EnchantmentsParams
        let items = x.items
        if (Array.isArray(r.items)) {
          const taken: string[] = []
          items = []
          for (const e of r.items.slice(0, 200)) {
            const n = normalizeEnchantment(e, taken)
            if (n) {
              taken.push(n.id)
              items.push(n)
            }
          }
        }
        return { items, keenFloor: int(r.keenFloor, x.keenFloor, 2, 20) }
      }
      case 'materials': {
        const x = d as MaterialsParams
        return {
          masterworkAttack: int(r.masterworkAttack, x.masterworkAttack, -10, 10),
          masterworkSaves: int(r.masterworkSaves, x.masterworkSaves, -10, 10),
          masterworkCostGp: num(r.masterworkCostGp, x.masterworkCostGp, 0, 1000000),
          adamantineConstructs: bool(r.adamantineConstructs, x.adamantineConstructs),
          lightMetal: str(r.lightMetal, '', 60) || x.lightMetal,
          lightMetalSteps: int(r.lightMetalSteps, x.lightMetalSteps, 0, 3),
          lightMetalMaxDex: int(r.lightMetalMaxDex, x.lightMetalMaxDex, 0, 10)
        }
      }
      case 'reference':
        return { pending: bool(r.pending, false) }
    }
  })()
  return out as HouseRuleParamsMap[K]
}

export function isHouseRuleKind(v: unknown): v is HouseRuleKind {
  return typeof v === 'string' && (HOUSE_RULE_KINDS as readonly string[]).includes(v)
}

export function normalizeEditions(v: unknown): GameRules[] {
  if (!Array.isArray(v)) return []
  const all: GameRules[] = ['3.5e', '5e', '5.5e']
  return all.filter((e) => v.includes(e))
}

/* ------------------------------ active rules ----------------------------- */

export interface ActiveRules {
  edition: GameRules
  traitSaveDc: TraitSaveDcParams | null
  naturalArmor: NaturalArmorParams | null
  scaling: ScalingParams | null
  dimLight: DimLightParams | null
  /** Every rename that applies: setting terms, renamed languages and the dim-light trait. */
  terms: TermPair[]
  languages: LanguageEntry[]
  travelScale: TravelScaleParams | null
  renown: RenownParams | null
  twoActions: TwoActionsParams | null
  opportunityAttacks: OpportunityAttackParams | null
  charging: ChargingParams | null
  downed: DownedParams | null
  delay: boolean
  freeSpeech: boolean
  tempHp: TempHpParams | null
  enchantments: Enchantment[]
  keenFloor: number
  materials: MaterialsParams | null
  /** Ids of the rules in effect. */
  ids: string[]
}

export function noRules(edition: GameRules = '5.5e'): ActiveRules {
  return {
    edition,
    traitSaveDc: null,
    naturalArmor: null,
    scaling: null,
    dimLight: null,
    terms: [],
    languages: [],
    travelScale: null,
    renown: null,
    twoActions: null,
    opportunityAttacks: null,
    charging: null,
    downed: null,
    delay: false,
    freeSpeech: false,
    tempHp: null,
    enchantments: [],
    keenFloor: 13,
    materials: null,
    ids: []
  }
}

/** Does the rule apply to a campaign with these game rules and switched-off rules? */
export function ruleApplies(rule: Pick<HouseRuleRecord, 'id' | 'enabled' | 'editions'>, edition: GameRules, off: readonly string[] = []): boolean {
  return rule.enabled && !off.includes(rule.id) && (rule.editions.length === 0 || rule.editions.includes(edition))
}

/**
 * The house rules in effect for a campaign. Single-valued rules use the first one in the list
 * order; list rules (terms, languages, enchantments) are merged.
 */
export function activeRules(rules: readonly HouseRuleRecord[], edition: GameRules, off: readonly string[] = []): ActiveRules {
  const out = noRules(edition)
  const sorted = [...rules].sort((a, b) => a.sortOrder - b.sortOrder || a.createdAt - b.createdAt)
  const seenTerms = new Set<string>()
  const addTerm = (t: TermPair) => {
    const key = t.from.toLowerCase()
    if (seenTerms.has(key) || !t.from || !t.to || t.from === t.to) return
    seenTerms.add(key)
    out.terms.push(t)
  }
  const seenEnchant = new Set<string>()
  let keenSet = false
  for (const rule of sorted) {
    if (!ruleApplies(rule, edition, off)) continue
    out.ids.push(rule.id)
    const p = normalizeParams(rule.kind, rule.params) as never
    switch (rule.kind) {
      case 'terms':
        for (const t of (p as TermsParams).pairs) addTerm(t)
        break
      case 'languages':
        for (const l of (p as LanguagesParams).languages) {
          if (!out.languages.some((x) => x.name.toLowerCase() === l.name.toLowerCase())) out.languages.push(l)
          for (const r of l.replaces) addTerm({ from: r, to: l.name, matchCase: false })
        }
        break
      case 'enchantments': {
        const x = p as EnchantmentsParams
        for (const e of x.items) {
          if (seenEnchant.has(e.id)) continue
          seenEnchant.add(e.id)
          out.enchantments.push(e)
        }
        if (!keenSet) {
          out.keenFloor = x.keenFloor
          keenSet = true
        }
        break
      }
      case 'dimLight':
        if (!out.dimLight) {
          out.dimLight = p
          const d = p as DimLightParams
          if (d.replaces) addTerm({ from: d.replaces, to: d.name, matchCase: false })
        }
        break
      case 'delay':
        out.delay = true
        break
      case 'freeSpeech':
        out.freeSpeech = true
        break
      case 'reference':
        break
      default: {
        const key = rule.kind as Exclude<HouseRuleKind, 'terms' | 'languages' | 'enchantments' | 'dimLight' | 'delay' | 'freeSpeech' | 'reference'>
        if (out[key] === null) (out as unknown as Record<string, unknown>)[key] = p
      }
    }
  }
  return out
}

/** Rules that change what the app does (everything but reference notes). */
export function isAutomated(kind: HouseRuleKind): boolean {
  return kind !== 'reference'
}
