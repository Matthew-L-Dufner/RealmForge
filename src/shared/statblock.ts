/**
 * 5e stat block shape shared by the NPC/monster builder, the bundled SRD compendium and
 * (later) the initiative tracker. Free-text fields keep the builder simple and match how
 * stat blocks are printed.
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
