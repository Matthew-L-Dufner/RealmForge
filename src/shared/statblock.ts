/**
 * Stat block shape shared by the NPC/monster builder, the bundled SRD compendium and the
 * initiative tracker. Free-text fields keep the builder simple and match how stat blocks are
 * printed. A 5e block uses the top-level fields; a 3.5e block (SRD 3.5 layout) also carries
 * `d35` with the 3.5e lines, while size, type, AC, HP, speed, abilities, skills, CR and the
 * special abilities (`traits`) stay in the shared fields.
 */
export const ABILITIES = ['str', 'dex', 'con', 'int', 'wis', 'cha'] as const
export type AbilityKey = (typeof ABILITIES)[number]

export const ABILITY_NAMES: Record<AbilityKey, string> = {
  str: 'Strength',
  dex: 'Dexterity',
  con: 'Constitution',
  int: 'Intelligence',
  wis: 'Wisdom',
  cha: 'Charisma'
}

export const CREATURE_SIZES = ['Tiny', 'Small', 'Medium', 'Large', 'Huge', 'Gargantuan'] as const

export interface StatEntry {
  name: string
  desc: string
}

export interface StatBlock {
  size: string
  /** e.g. "humanoid (goblinoid)" */
  type: string
  alignment: string
  ac: number
  /** e.g. "natural armor", "chain mail, shield" */
  acNote: string
  hp: number
  /** e.g. "18d10 + 36" */
  hpFormula: string
  /** e.g. "30 ft., fly 60 ft." */
  speed: string
  abilities: Record<AbilityKey, number>
  /** Saving throw bonuses for proficient saves only. */
  saves: Partial<Record<AbilityKey, number>>
  /** e.g. "Perception +5, Stealth +6" */
  skills: string
  vulnerabilities: string
  resistances: string
  immunities: string
  conditionImmunities: string
  senses: string
  languages: string
  /** Challenge rating as printed: "0", "1/8", "1/4", "1/2", "1" … "30". */
  cr: string
  traits: StatEntry[]
  actions: StatEntry[]
  bonusActions: StatEntry[]
  reactions: StatEntry[]
  legendaryActions: StatEntry[]
  /** Legendary actions per round (usually 3). */
  legendaryCount: number
  /** Present on 3.5e stat blocks only. */
  d35?: StatBlock35
}

/** The 3.5e lines of a stat block (SRD 3.5 order). Attack lines and saves are printed text / bonuses. */
export interface StatBlock35 {
  /** As printed, e.g. "4d8+19 (37 hp)". `hp` / `hpFormula` hold the numbers. */
  hitDice: string
  /** Initiative modifier. */
  init: number
  touch: number
  flatFooted: number
  /** "+4" */
  baseAttack: string
  /** "+6" ("—" for incorporeal creatures) */
  grapple: string
  /** "Claw +6 melee (1d4+2)" */
  attack: string
  fullAttack: string
  /** "5 ft." */
  space: string
  reach: string
  specialAttacks: string
  specialQualities: string
  /** Save bonuses; null = no save ("—"). */
  fort: number | null
  ref: number | null
  will: number | null
  feats: string
  environment: string
  organization: string
  treasure: string
  advancement: string
  /** "+5", "—" */
  levelAdjustment: string
  /** Abilities the creature lacks ("Con —"); their score is stored as 0. */
  nonabilities: AbilityKey[]
  /** Description and tactics (paragraphs; `#####` headings and `| a | b |` tables may appear). */
  description: string
}

/** 3.5e sizes (Fine … Colossal). */
export const CREATURE_SIZES_35 = ['Fine', 'Diminutive', 'Tiny', 'Small', 'Medium', 'Large', 'Huge', 'Gargantuan', 'Colossal'] as const

export function isStatBlock35(s: StatBlock | null | undefined): s is StatBlock & { d35: StatBlock35 } {
  return !!s?.d35
}

export function emptyStatBlock35Lines(): StatBlock35 {
  return {
    hitDice: '1d8 (4 hp)',
    init: 0,
    touch: 10,
    flatFooted: 10,
    baseAttack: '+0',
    grapple: '+0',
    attack: '',
    fullAttack: '',
    space: '5 ft.',
    reach: '5 ft.',
    specialAttacks: '',
    specialQualities: '',
    fort: 0,
    ref: 0,
    will: 0,
    feats: '',
    environment: '',
    organization: '',
    treasure: '',
    advancement: '',
    levelAdjustment: '—',
    nonabilities: [],
    description: ''
  }
}

/** A blank 3.5e stat block (a 1 HD Medium creature). */
export function emptyStatBlock35(): StatBlock {
  return {
    ...emptyStatBlock(),
    type: 'Humanoid',
    alignment: 'Usually neutral',
    senses: '',
    languages: '',
    cr: '1',
    legendaryCount: 0,
    d35: emptyStatBlock35Lines()
  }
}

export function emptyStatBlock(): StatBlock {
  return {
    size: 'Medium',
    type: 'humanoid',
    alignment: 'neutral',
    ac: 10,
    acNote: '',
    hp: 4,
    hpFormula: '1d8',
    speed: '30 ft.',
    abilities: { str: 10, dex: 10, con: 10, int: 10, wis: 10, cha: 10 },
    saves: {},
    skills: '',
    vulnerabilities: '',
    resistances: '',
    immunities: '',
    conditionImmunities: '',
    senses: 'passive Perception 10',
    languages: 'Common',
    cr: '0',
    traits: [],
    actions: [],
    bonusActions: [],
    reactions: [],
    legendaryActions: [],
    legendaryCount: 3
  }
}

/** A read-only entry of the bundled SRD compendium. */
export interface SrdMonster {
  /** Stable slug, e.g. "aboleth". */
  slug: string
  name: string
  stats: StatBlock
}
