/**
 * Spellcasting on player characters: spell slots (from the class string, 2014 or 2024 rules),
 * warlock pact magic, known / prepared spells and concentration. Pure; used by Main (new
 * characters, imports, past-view snapshots) and the renderer (party cards, the character editor).
 */

import type { WikiPageRecord } from './domain'
import { homebrewSpell, mentionsName, parseHomebrewSpellRef, type CasterProgression, type HomebrewCaster } from './homebrew'

/** One spell on a character's list. */
export interface CharacterSpell {
  /** Compendium id ("spell:5.2:fireball"), "wiki:<page id>" for a homebrew library spell, or null for one typed by name. */
  ref: string | null
  name: string
  /** 0 = cantrip. */
  level: number
  prepared: boolean
  /** Needs concentration (copied from the compendium; can be set for homebrew spells). */
  concentration: boolean
}

export interface Concentration {
  /** Spell name ('' = concentrating, unnamed). */
  name: string
  ref: string | null
  /** In-game minute it started (null when unknown). */
  since: number | null
}

export interface Spellcasting {
  /** Slots follow the class string and level (recomputed when they change). */
  autoSlots: boolean
  /** Maximum slots for spell levels 1–9. */
  slots: number[]
  /** Spent slots for spell levels 1–9. */
  used: number[]
  /** Warlock Pact Magic: slot level and count; null = no pact slots. */
  pact: { level: number; max: number; used: number } | null
  spells: CharacterSpell[]
  concentration: Concentration | null
}

/** Slot rules: 2014 or 2024 class tables; 3.5e spells per day are set by hand (automatic slots do nothing). */
export type SpellRules = '2014' | '2024' | '3.5e'

export const SPELL_LEVELS = [1, 2, 3, 4, 5, 6, 7, 8, 9] as const

export function emptySpellcasting(): Spellcasting {
  return { autoSlots: true, slots: Array(9).fill(0), used: Array(9).fill(0), pact: null, spells: [], concentration: null }
}

const int = (v: unknown, min: number, max: number, fallback: number) => {
  const n = typeof v === 'number' ? Math.round(v) : typeof v === 'string' && v.trim() ? Math.round(Number(v)) : NaN
  return Number.isFinite(n) ? Math.max(min, Math.min(max, n)) : fallback
}
const nine = (v: unknown, max: number) => Array.from({ length: 9 }, (_, i) => int(Array.isArray(v) ? v[i] : 0, 0, max, 0))

/** Cleans stored or imported spellcasting data (missing, older or hand-written shapes). */
export function normalizeSpellcasting(raw: unknown): Spellcasting {
  if (!raw || typeof raw !== 'object') return emptySpellcasting()
  const r = raw as Record<string, unknown>
  const slots = nine(r.slots, 9)
  const used = nine(r.used, 9).map((u, i) => Math.min(u, slots[i]!))
  const p = r.pact && typeof r.pact === 'object' ? (r.pact as Record<string, unknown>) : null
  const pactMax = p ? int(p.max, 0, 9, 0) : 0
  const spells = (Array.isArray(r.spells) ? r.spells : [])
    .filter((s): s is Record<string, unknown> => !!s && typeof s === 'object' && typeof (s as Record<string, unknown>).name === 'string')
    .map((s) => ({
      ref: typeof s.ref === 'string' && s.ref ? s.ref.slice(0, 200) : null,
      name: String(s.name).trim().slice(0, 200),
      level: int(s.level, 0, 9, 0),
      prepared: s.prepared === true,
      concentration: s.concentration === true
    }))
    .filter((s) => s.name)
    .slice(0, 500)
  const c = r.concentration && typeof r.concentration === 'object' ? (r.concentration as Record<string, unknown>) : null
  return {
    autoSlots: r.autoSlots !== false,
    slots,
    used,
    pact: p && pactMax > 0 ? { level: int(p.level, 1, 9, 1), max: pactMax, used: Math.min(int(p.used, 0, 9, 0), pactMax) } : null,
    spells,
    concentration: c
      ? {
          name: typeof c.name === 'string' ? c.name.slice(0, 200) : '',
          ref: typeof c.ref === 'string' && c.ref ? c.ref : null,
          since: typeof c.since === 'number' && Number.isFinite(c.since) ? c.since : null
        }
      : null
  }
}

/* --------------------------------- slots --------------------------------- */

/** Spell slots per spell level for a full caster of levels 1–20 (same in 2014 and 2024). */
const FULL_CASTER: number[][] = [
  [],
  [2],
  [3],
  [4, 2],
  [4, 3],
  [4, 3, 2],
  [4, 3, 3],
  [4, 3, 3, 1],
  [4, 3, 3, 2],
  [4, 3, 3, 3, 1],
  [4, 3, 3, 3, 2],
  [4, 3, 3, 3, 2, 1],
  [4, 3, 3, 3, 2, 1],
  [4, 3, 3, 3, 2, 1, 1],
  [4, 3, 3, 3, 2, 1, 1],
  [4, 3, 3, 3, 2, 1, 1, 1],
  [4, 3, 3, 3, 2, 1, 1, 1],
  [4, 3, 3, 3, 2, 1, 1, 1, 1],
  [4, 3, 3, 3, 3, 1, 1, 1, 1],
  [4, 3, 3, 3, 3, 2, 1, 1, 1],
  [4, 3, 3, 3, 3, 2, 2, 1, 1]
]

type Progression = CasterProgression

const CLASS_PROGRESSION: Record<string, Progression> = {
  bard: 'full',
  cleric: 'full',
  druid: 'full',
  sorcerer: 'full',
  wizard: 'full',
  paladin: 'half',
  ranger: 'half',
  artificer: 'halfUp',
  warlock: 'pact',
  barbarian: 'none',
  fighter: 'none',
  monk: 'none',
  rogue: 'none'
}

/** Subclasses that cast a third as well as a full caster. */
const THIRD_CASTERS = /eldritch\s+knight|arcane\s+trickster/i

export interface ClassLevel {
  name: string
  level: number
  progression: Progression
}

const named = mentionsName

/**
 * "Wizard 5 / Fighter (Eldritch Knight) 3" → classes with levels and spellcasting progression.
 * `homebrew` adds the world's classes (matched first, so a homebrew class may replace an SRD one)
 * and subclasses that cast (a homebrew subclass named in the part sets the progression).
 */
export function parseClasses(classes: string, totalLevel: number, homebrew: HomebrewCaster[] = []): ClassLevel[] {
  const parts = classes
    .split(/[/,;+&]|\band\b/i)
    .map((p) => p.trim())
    .filter(Boolean)
  const hbClasses = homebrew.filter((h) => h.kind === 'class').sort((a, b) => b.name.length - a.name.length)
  const hbSubclasses = homebrew.filter((h) => h.kind === 'subclass').sort((a, b) => b.name.length - a.name.length)
  const out: ClassLevel[] = []
  for (const part of parts) {
    const hb = hbClasses.find((h) => named(h.name, part))
    const key = hb ? hb.name.toLowerCase() : Object.keys(CLASS_PROGRESSION).find((k) => new RegExp(`\\b${k}\\b`, 'i').test(part))
    if (!key) continue
    const lvl = /\b(\d{1,2})\b/.exec(part)
    let progression = hb ? hb.progression : CLASS_PROGRESSION[key]!
    if (!hb && (key === 'fighter' || key === 'rogue') && THIRD_CASTERS.test(part)) progression = 'third'
    const sub = hbSubclasses.find((h) => h.progression !== 'none' && named(h.name, part) && (!h.className || named(h.className, part)))
    if (sub && progression === 'none') progression = sub.progression
    out.push({ name: key, level: lvl ? Number(lvl[1]) : 0, progression })
  }
  // "Wizard" with no level: the character's level.
  if (out.length === 1 && out[0]!.level === 0) out[0]!.level = Math.max(1, Math.min(20, totalLevel))
  return out.filter((c) => c.level > 0)
}

/** Warlock Pact Magic slots for a warlock level. */
export function pactSlots(warlockLevel: number): { level: number; max: number } | null {
  if (warlockLevel < 1) return null
  const max = warlockLevel >= 17 ? 4 : warlockLevel >= 11 ? 3 : warlockLevel >= 2 ? 2 : 1
  const level = Math.min(5, Math.ceil(warlockLevel / 2))
  return { level, max }
}

/** Caster level of one class when it is the character's only spellcasting class. */
function singleClassCasterLevel(c: ClassLevel, rules: SpellRules): number {
  switch (c.progression) {
    case 'full':
      return c.level
    case 'half':
      // 2014 paladins and rangers get slots from level 2; 2024 ones from level 1.
      return rules === '2014' && c.level < 2 ? 0 : Math.ceil(c.level / 2)
    case 'halfUp':
      return Math.ceil(c.level / 2)
    case 'third':
      return c.level < 3 ? 0 : Math.ceil(c.level / 3)
    default:
      return 0
  }
}

/** A class's share of a multiclass caster level. */
function multiclassShare(c: ClassLevel, rules: SpellRules): number {
  switch (c.progression) {
    case 'full':
      return c.level
    case 'half':
      return rules === '2024' ? Math.ceil(c.level / 2) : Math.floor(c.level / 2)
    case 'halfUp':
      return Math.ceil(c.level / 2)
    case 'third':
      return Math.floor(c.level / 3)
    default:
      return 0
  }
}

/** Spell slots (levels 1–9) and pact slots for a class string such as "Cleric 3 / Paladin 4". */
export function slotsForClasses(
  classes: string,
  totalLevel: number,
  rules: SpellRules,
  homebrew: HomebrewCaster[] = []
): { slots: number[]; pact: { level: number; max: number } | null } {
  if (rules === '3.5e') return { slots: Array(9).fill(0), pact: null }
  const parsed = parseClasses(classes, totalLevel, homebrew)
  const casters = parsed.filter((c) => c.progression !== 'none' && c.progression !== 'pact')
  const casterLevel =
    casters.length === 1 ? singleClassCasterLevel(casters[0]!, rules) : casters.reduce((sum, c) => sum + multiclassShare(c, rules), 0)
  const row = FULL_CASTER[Math.max(0, Math.min(20, casterLevel))] ?? []
  const slots = Array.from({ length: 9 }, (_, i) => row[i] ?? 0)
  const warlock = parsed.filter((c) => c.progression === 'pact').reduce((s, c) => s + c.level, 0)
  return { slots, pact: pactSlots(warlock) }
}

/** Applies the class-based slots when `autoSlots` is on, keeping spent slots within the new maximums. */
export function withAutoSlots(sc: Spellcasting, classes: string, level: number, rules: SpellRules, homebrew: HomebrewCaster[] = []): Spellcasting {
  // 3.5e spells per day depend on bonus spells and separate class pools: the DM sets them by hand.
  if (!sc.autoSlots || rules === '3.5e') return sc
  const { slots, pact } = slotsForClasses(classes, level, rules, homebrew)
  const same = slots.every((n, i) => n === sc.slots[i]) && (pact?.max ?? 0) === (sc.pact?.max ?? 0) && (pact?.level ?? 0) === (sc.pact?.level ?? 0)
  if (same) return sc
  return {
    ...sc,
    slots,
    used: sc.used.map((u, i) => Math.min(u, slots[i]!)),
    pact: pact ? { ...pact, used: Math.min(sc.pact?.used ?? 0, pact.max) } : null
  }
}

/**
 * Keeps a character's homebrew library spells ("wiki:<id>" refs) in step with their pages: name,
 * level and concentration as the page has them now. Spells whose page is gone stay as they are.
 */
export function withHomebrewSpells(sc: Spellcasting, pages: Pick<WikiPageRecord, 'id' | 'type' | 'title' | 'data'>[]): Spellcasting {
  let changed = false
  const spells = sc.spells.map((s) => {
    const id = parseHomebrewSpellRef(s.ref)
    const page = id ? pages.find((p) => p.id === id && p.type === 'spell') : undefined
    if (!page) return s
    const hb = homebrewSpell(page)
    if (hb.name === s.name && hb.level === s.level && hb.concentration === s.concentration) return s
    changed = true
    return { ...s, name: hb.name, level: hb.level, concentration: hb.concentration }
  })
  const c = sc.concentration
  const cid = c ? parseHomebrewSpellRef(c.ref) : null
  const cpage = cid ? pages.find((p) => p.id === cid && p.type === 'spell') : undefined
  const concentration = c && cpage && cpage.title.trim() && cpage.title.trim() !== c.name ? { ...c, name: cpage.title.trim() } : c
  if (!changed && concentration === c) return sc
  return { ...sc, spells: changed ? spells.sort((a, b) => a.level - b.level || a.name.localeCompare(b.name)) : sc.spells, concentration }
}

/* -------------------------------- casting -------------------------------- */

/** Slot levels a spell of `spellLevel` can be cast with right now (unspent regular or pact slots). */
export function castableLevels(sc: Spellcasting, spellLevel: number): { level: number; pact: boolean }[] {
  if (spellLevel === 0) return []
  const out: { level: number; pact: boolean }[] = []
  for (let lvl = Math.max(1, spellLevel); lvl <= 9; lvl++) if (sc.slots[lvl - 1]! - sc.used[lvl - 1]! > 0) out.push({ level: lvl, pact: false })
  if (sc.pact && sc.pact.level >= spellLevel && sc.pact.used < sc.pact.max) out.push({ level: sc.pact.level, pact: true })
  return out
}

export interface CastResult {
  spellcasting: Spellcasting
  /** Concentration spell this cast ended, if any. */
  endedConcentration: string | null
}

/**
 * Casts a spell: spends a slot (unless it's a cantrip or `slot` is null, e.g. a ritual) and, for
 * concentration spells, starts concentrating on it (ending the previous one).
 */
export function castSpell(sc: Spellcasting, spell: Pick<CharacterSpell, 'name' | 'ref' | 'concentration'>, slot: { level: number; pact: boolean } | null, now: number | null): CastResult {
  let next = { ...sc, used: [...sc.used], pact: sc.pact ? { ...sc.pact } : null }
  if (slot) {
    if (slot.pact) {
      if (!next.pact || next.pact.used >= next.pact.max) throw new Error('No pact slot left.')
      next.pact.used++
    } else {
      const i = slot.level - 1
      if (next.used[i]! >= next.slots[i]!) throw new Error(`No level ${slot.level} slot left.`)
      next.used[i]!++
    }
  }
  let ended: string | null = null
  if (spell.concentration) {
    if (sc.concentration && (sc.concentration.name !== spell.name || sc.concentration.ref !== spell.ref)) ended = sc.concentration.name || 'a spell'
    next = { ...next, concentration: { name: spell.name, ref: spell.ref, since: now } }
  }
  return { spellcasting: next, endedConcentration: ended }
}

/** Long rest: every slot and pact slot back, concentration ends. Short rest: pact slots back. */
export function restSpellcasting(sc: Spellcasting, rest: 'short' | 'long'): Spellcasting {
  const pact = sc.pact ? { ...sc.pact, used: 0 } : null
  if (rest === 'short') return { ...sc, pact }
  return { ...sc, used: Array(9).fill(0), pact, concentration: null }
}

/** "1st", "2nd", "3rd", "4th"… */
export function ordinal(n: number): string {
  const s = n % 100 >= 11 && n % 100 <= 13 ? 'th' : n % 10 === 1 ? 'st' : n % 10 === 2 ? 'nd' : n % 10 === 3 ? 'rd' : 'th'
  return `${n}${s}`
}

/** Whether a character has anything spell-related to show. */
export function hasSpellcasting(sc: Spellcasting): boolean {
  return sc.slots.some((n) => n > 0) || !!sc.pact || sc.spells.length > 0 || !!sc.concentration
}

/** Spell slot rules for a campaign's game rules (5.5e → 2024, 5e → 2014, 3.5e → by hand). */
export const spellRulesFor = (rules: string | null | undefined): SpellRules => (rules === '3.5e' ? '3.5e' : rules === '5e' ? '2014' : '2024')
