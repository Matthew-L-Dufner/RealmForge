/**
 * The parts of a player character the house rules work with (Phase 15): languages, saves,
 * armor, attacks, trait save ability, scaling features, faction renown and death saves, and the
 * character's professions (Phase 18).
 * Stored as JSON in `characters.sheet`; `normalizeSheet` cleans anything read or written.
 */
import type { AbilityKey } from './statblock'
import { normalizeCharacterProfessions, type CharacterProfession } from './professions'

const ABILITY_KEYS: AbilityKey[] = ['str', 'dex', 'con', 'int', 'wis', 'cha']

export const ARMOR_KINDS = ['none', 'light', 'medium', 'heavy', 'natural'] as const
export type ArmorKind = (typeof ARMOR_KINDS)[number]

export const MATERIALS = ['', 'masterwork', 'lightMetal', 'adamantine'] as const
export type Material = (typeof MATERIALS)[number]

export interface PcArmor {
  /** Work Armor Class out from the armor instead of typing it. */
  auto: boolean
  kind: ArmorKind
  name: string
  /** 5e: the armor's base AC (14 for scale mail; natural: 13 for "13 + DEX"). 3.5e: its armor bonus. */
  base: number
  /** Worn armor's max DEX bonus; null = no cap. */
  maxDex: number | null
  material: Material
  /** Shield bonus (+2 for a shield). */
  shield: number
  /** 3.5e natural armor bonus (stacks with worn armor). */
  natural: number
  /** Magic and other bonuses to AC. */
  bonus: number
}

export interface PcAttack {
  id: string
  name: string
  ability: AbilityKey
  proficient: boolean
  /** Magic bonus to attack and damage rolls. */
  bonus: number
  /** Other attack bonus (3.5e base attack bonus, fighting styles…). */
  toHit: number
  damage: string
  damageType: string
  /** Lowest natural roll that threatens a critical hit (20 = only a 20). */
  critRange: number
  /** 3.5e critical multiplier. */
  critMult: number
  material: Material
  /** Enchantment ids from the Weapon enchantments house rule. */
  enchantments: string[]
}

export interface ScalingFeature {
  id: string
  name: string
  /** Combat features follow the unified schedule, magic ones the every-3-levels one. */
  schedule: 'combat' | 'magic'
  /** At 1st level: dice ("1d6") or a number ("2"). */
  base: string
  /** Added at each step: dice or a number. */
  step: string
}

export interface RenownEntry {
  /** Faction wiki page; null = a faction by name only. */
  factionId: string | null
  name: string
  score: number
}

export interface DeathSaves {
  success: number
  fail: number
  stable: boolean
  /** The downed option (stabilize or inspire) was used since the character last dropped. */
  optionUsed: boolean
}

export interface PcSheet {
  languages: string[]
  /** 5e saving throw proficiencies. */
  saveProf: AbilityKey[]
  /** 3.5e base saves. */
  baseSaves: { fort: number; ref: number; will: number }
  armor: PcArmor
  attacks: PcAttack[]
  /** Ability used for the trait save DC shown on the party card. */
  traitAbility: AbilityKey | null
  features: ScalingFeature[]
  renown: RenownEntry[]
  deathSaves: DeathSaves
  /** Pounds of gear not tracked as loot (encumbrance rule). */
  otherGearLb: number
  /**
   * Lowest natural d20 roll that's a critical for this character's healing (critical healing
   * rule): features, feats and items that expand the critical range.
   */
  critRange: number
  /** The character's temp HP came from a grant that doesn't stack (temp HP stacking rule). */
  tempHpLock: boolean
  /** Professions with mastery XP, gear and book learning (professions rule). */
  professions: CharacterProfession[]
}

export function emptyDeathSaves(): DeathSaves {
  return { success: 0, fail: 0, stable: false, optionUsed: false }
}

export function emptySheet(): PcSheet {
  return {
    languages: [],
    saveProf: [],
    baseSaves: { fort: 0, ref: 0, will: 0 },
    armor: { auto: false, kind: 'none', name: '', base: 10, maxDex: null, material: '', shield: 0, natural: 0, bonus: 0 },
    attacks: [],
    traitAbility: null,
    features: [],
    renown: [],
    deathSaves: emptyDeathSaves(),
    otherGearLb: 0,
    critRange: 20,
    tempHpLock: false,
    professions: []
  }
}

const obj = (v: unknown): Record<string, unknown> => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : {})
const int = (v: unknown, d: number, min: number, max: number) => {
  const n = typeof v === 'string' && v.trim() !== '' ? Number(v) : v
  return typeof n === 'number' && Number.isFinite(n) ? Math.round(Math.min(max, Math.max(min, n))) : d
}
const str = (v: unknown, max = 120) => (typeof v === 'string' ? v.trim().slice(0, max) : '')
const ability = (v: unknown): AbilityKey | null => (ABILITY_KEYS.includes(v as AbilityKey) ? (v as AbilityKey) : null)
const material = (v: unknown): Material => ((MATERIALS as readonly string[]).includes(v as string) ? (v as Material) : '')
const newId = () => Math.random().toString(36).slice(2, 10)

const DICE_OR_NUMBER = /^(\d{1,3}d\d{1,4}|\d{1,4})$/i

function normalizeArmor(raw: unknown): PcArmor {
  const r = obj(raw)
  const d = emptySheet().armor
  return {
    auto: r.auto === true,
    kind: (ARMOR_KINDS as readonly string[]).includes(r.kind as string) ? (r.kind as ArmorKind) : 'none',
    name: str(r.name, 80),
    base: int(r.base, d.base, 0, 40),
    maxDex: r.maxDex === null || r.maxDex === undefined || r.maxDex === '' ? null : int(r.maxDex, 0, 0, 20),
    material: material(r.material),
    shield: int(r.shield, 0, 0, 20),
    natural: int(r.natural, 0, 0, 40),
    bonus: int(r.bonus, 0, -20, 20)
  }
}

function normalizeAttack(raw: unknown, taken: Set<string>): PcAttack | null {
  const r = obj(raw)
  const name = str(r.name, 80)
  if (!name) return null
  let id = str(r.id, 40)
  if (!id || taken.has(id)) id = newId()
  taken.add(id)
  const dmg = str(r.damage, 40).replace(/\s+/g, '').toLowerCase()
  return {
    id,
    name,
    ability: ability(r.ability) ?? 'str',
    proficient: r.proficient !== false,
    bonus: int(r.bonus, 0, -10, 20),
    toHit: int(r.toHit, 0, -20, 40),
    damage: /^\d{0,3}d\d{1,4}([+-]\d{1,4})?$|^\d{1,4}$/.test(dmg) ? dmg : '1d6',
    damageType: str(r.damageType, 30).toLowerCase(),
    critRange: int(r.critRange, 20, 2, 20),
    critMult: int(r.critMult, 2, 2, 6),
    material: material(r.material),
    enchantments: Array.isArray(r.enchantments) ? [...new Set(r.enchantments.map((e) => str(e, 80)).filter(Boolean))].slice(0, 12) : []
  }
}

function normalizeFeature(raw: unknown, taken: Set<string>): ScalingFeature | null {
  const r = obj(raw)
  const name = str(r.name, 80)
  if (!name) return null
  let id = str(r.id, 40)
  if (!id || taken.has(id)) id = newId()
  taken.add(id)
  const part = (v: unknown, d: string) => {
    const s = str(v, 20).replace(/\s+/g, '').toLowerCase()
    return DICE_OR_NUMBER.test(s) ? s : d
  }
  const schedule = r.schedule === 'magic' ? 'magic' : 'combat'
  return { id, name, schedule, base: part(r.base, schedule === 'magic' ? '2' : '1d6'), step: part(r.step, schedule === 'magic' ? '1' : '1d6') }
}

function normalizeRenown(raw: unknown): RenownEntry | null {
  const r = obj(raw)
  const name = str(r.name, 120)
  const factionId = str(r.factionId, 80) || null
  if (!name && !factionId) return null
  return { factionId, name, score: int(r.score, 0, -100, 1000) }
}

/** Cleans a sheet read from the database, a snapshot, a bundle or the renderer. */
export function normalizeSheet(raw: unknown): PcSheet {
  const r = obj(raw)
  const d = emptySheet()
  const ds = obj(r.deathSaves)
  const saves = obj(r.baseSaves)
  const attackIds = new Set<string>()
  const featureIds = new Set<string>()
  const languages = Array.isArray(r.languages) ? r.languages : typeof r.languages === 'string' ? r.languages.split(/[,;\n]/) : []
  return {
    languages: [...new Set(languages.map((l) => str(l, 80)).filter(Boolean))].slice(0, 40),
    saveProf: Array.isArray(r.saveProf) ? ABILITY_KEYS.filter((k) => (r.saveProf as unknown[]).includes(k)) : [],
    baseSaves: { fort: int(saves.fort, 0, -10, 60), ref: int(saves.ref, 0, -10, 60), will: int(saves.will, 0, -10, 60) },
    armor: r.armor === undefined ? d.armor : normalizeArmor(r.armor),
    attacks: Array.isArray(r.attacks) ? r.attacks.map((a) => normalizeAttack(a, attackIds)).filter((a): a is PcAttack => !!a).slice(0, 40) : [],
    traitAbility: ability(r.traitAbility),
    features: Array.isArray(r.features) ? r.features.map((f) => normalizeFeature(f, featureIds)).filter((f): f is ScalingFeature => !!f).slice(0, 40) : [],
    renown: Array.isArray(r.renown) ? r.renown.map(normalizeRenown).filter((x): x is RenownEntry => !!x).slice(0, 40) : [],
    deathSaves: {
      success: int(ds.success, 0, 0, 3),
      fail: int(ds.fail, 0, 0, 3),
      stable: ds.stable === true,
      optionUsed: ds.optionUsed === true
    },
    otherGearLb: Math.max(0, Math.min(100000, Number.isFinite(Number(r.otherGearLb)) ? Math.round(Number(r.otherGearLb) * 100) / 100 : 0)),
    critRange: int(r.critRange, 20, 2, 20),
    tempHpLock: r.tempHpLock === true,
    professions: normalizeCharacterProfessions(r.professions)
  }
}

/** Drops faction links to wiki pages the world no longer has (the faction's name stays). */
export function sheetWithoutMissingFactions(sheet: PcSheet, wikiIds: ReadonlySet<string>): PcSheet {
  if (!sheet.renown.some((r) => r.factionId && !wikiIds.has(r.factionId))) return sheet
  return { ...sheet, renown: sheet.renown.map((r) => (r.factionId && !wikiIds.has(r.factionId) ? { ...r, factionId: null } : r)) }
}

export const EMPTY_SHEET_JSON = JSON.stringify(emptySheet())
