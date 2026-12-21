/**
 * Offline recognizer for house rules documents. A rules document (a title or headings about rules,
 * or several rules it can read) becomes house rules whose settings are read from the text, so they
 * run in play right after import; anything it can't read is kept as a reference rule with its text.
 * Works on the same DocBlocks as the document analyzer (DOCX, PDF, text and markdown).
 */
import type { GameRules } from '@shared/domain'
import {
  defaultParams,
  describeParams,
  entryId,
  HOUSE_RULE_META,
  normalizeParams,
  REST_PRESET_MINUTES,
  type Enchantment,
  type HouseRuleKind,
  type HouseRuleParamsMap,
  type LanguageEntry,
  type TermPair
} from '@shared/houseRules'
import type { BundleHouseRule, BundleWikiPage, DocBlock } from '@shared/importBundle'
import type { ProfessionsParams } from '@shared/professions'
import { professionOfHeading, professionTablePatches, professionTextPatches, recipeColumns, recipesFromTable, splitRecipes, type ProfessionPatch } from './craftingImport'

/* --------------------------------- items --------------------------------- */

interface Table {
  header: string[]
  rows: string[][]
}

/** One rule-sized piece of the document: a list item, a paragraph or a table. */
interface Item {
  /** "Two Actions at Level 5" (the text before the first colon), or '' for a plain paragraph. */
  label: string
  body: string
  /** Lines under a list item that ends with a colon ("must use these terms:"). */
  sub: string[]
  /** The level-1 heading it sits under, without numbering. */
  section: string
  /** The nearest lower heading, if any. */
  subsection: string
  table?: Table
  /** Under a "Pending" / "Planned" heading. */
  pending: boolean
}

const LIST = /^\s*(?:[-*•–]|\d+[.)])\s+/
const TABLE_SEPARATOR = /^\s*\|?\s*:?-{2,}:?\s*(\|\s*:?-{2,}:?\s*)*\|?\s*$/
const PENDING = /\b(pending|planned|future|upcoming|draft|work in progress|wip|to ?do|tbd|not final)/i

/** Plain text: markdown emphasis and simple LaTeX ($$\text{Save DC} = 10 + …$$) removed. */
export function cleanRuleText(s: string): string {
  return s
    .replace(/\$\$?([^$]*)\$\$?/g, '$1')
    .replace(/\\(?:text|mathrm|textbf|mathbf)\{([^}]*)\}/g, '$1')
    .replace(/\\times/g, '×')
    .replace(/\\cdot/g, '·')
    .replace(/\\geq?/g, '≥')
    .replace(/\\leq?/g, '≤')
    .replace(/\\,|\\;|\\!/g, ' ')
    .replace(/\*\*|__|`/g, '')
    .replace(/[ \t]+/g, ' ')
    .trim()
}

const stripNumbering = (s: string) => cleanRuleText(s).replace(/^(?:\d+(?:\.\d+)*[.):]?|[IVX]+\.)\s+/, '').trim()

function splitLabel(text: string): { label: string; body: string } {
  const m = /^([^:\n]{2,90}?):\s*([\s\S]*)$/.exec(text)
  if (m && m[1]!.split(/\s+/).length <= 12 && !/[.!?]$/.test(m[1]!.trim())) return { label: m[1]!.trim(), body: m[2]!.trim() }
  return { label: '', body: text.trim() }
}

function tableCells(line: string): string[] {
  return line
    .trim()
    .replace(/^\|/, '')
    .replace(/\|$/, '')
    .split('|')
    .map((c) => cleanRuleText(c))
}

/** Splits the blocks into items under their headings. The first heading is the document's title. */
function itemsOf(blocks: DocBlock[]): { title: string; items: Item[] } {
  const items: Item[] = []
  let title = ''
  let section = ''
  let subsection = ''
  let current: Item | null = null
  let absorbing = false
  let table: Table | null = null
  let tableItem: Item | null = null
  const pending = () => PENDING.test(section) || PENDING.test(subsection)
  const endTable = () => {
    table = null
    tableItem = null
  }
  const push = (label: string, body: string): Item => {
    const it: Item = { label, body, sub: [], section, subsection, pending: pending() }
    items.push(it)
    return it
  }

  blocks.forEach((b, index) => {
    if (b.level > 0) {
      const text = stripNumbering(b.text)
      if (index === 0) title = text
      else if (b.level === 1) {
        section = text
        subsection = ''
      } else subsection = text
      current = null
      absorbing = false
      endTable()
      return
    }
    // Lines keep their indentation: an indented list item belongs to the item above it.
    const lines = b.text.split('\n').map((l) => l.replace(/\s+$/, '')).filter((l) => l.trim())
    lines.forEach((raw, j) => {
      if (TABLE_SEPARATOR.test(raw)) return
      const cells = raw.includes('|') ? tableCells(raw).filter((c) => c !== '') : []
      if (cells.length >= 2) {
        if (!table) {
          table = { header: cells, rows: [] }
          tableItem = push('', '')
          tableItem.table = table
        } else table.rows.push(cells)
        current = null
        absorbing = false
        return
      }
      endTable()
      const text = cleanRuleText(raw)
      if (LIST.test(raw)) {
        const body = cleanRuleText(raw.replace(LIST, ''))
        // An indented item under one that ends with a colon belongs to it.
        if (absorbing && current && /^\s/.test(raw)) {
          current.sub.push(body)
          return
        }
        const { label, body: rest } = splitLabel(body)
        current = push(label, rest)
        absorbing = /:$/.test(body)
        return
      }
      if (j > 0 && current) {
        // A further line of the same list item or paragraph.
        current.body = `${current.body}\n${text}`.trim()
        return
      }
      if (absorbing && current) {
        current.sub.push(text)
        return
      }
      // The document's introduction, and lead-ins such as "The following rules apply:".
      if ((title && !section && !subsection && items.length === 0 && index <= 2) || /:$/.test(text)) {
        current = null
        return
      }
      const { label, body } = splitLabel(text)
      current = push(label, body)
      absorbing = false
    })
  })
  return { title, items: items.filter((it) => it.table || it.label || it.body) }
}

/* ------------------------------ reading values ----------------------------- */

const WORD_NUMBERS: Record<string, number> = { one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10 }
const num = (s: string | undefined): number | null => {
  if (!s) return null
  const w = WORD_NUMBERS[s.toLowerCase()]
  if (w !== undefined) return w
  const n = Number(s.replace(/,/g, ''))
  return Number.isFinite(n) ? n : null
}
const ordinals = (s: string) => [...s.matchAll(/\b(\d{1,2})(?:st|nd|rd|th)\b/gi)].map((m) => Number(m[1])).filter((n) => n >= 1 && n <= 30)
const gp = (s: string) => {
  const m = /([\d,]+(?:\.\d+)?)\s*gp\b/i.exec(s)
  return m ? (num(m[1]) ?? 0) : 0
}
const DAMAGE_WORDS = /\b(piercing|slashing|bludgeoning)\b/gi
const ROMAN: Record<string, number> = { i: 1, ii: 2, iii: 3, iv: 4, v: 5 }

/** Legacy names a setting term usually stands in for, from the words of its description. */
const LEGACY_TERMS: [RegExp, string, boolean][] = [
  [/\bunderdark\b/i, 'Underdark', false],
  [/\bweave\b/i, 'Weave', true],
  [/\bfey(wild)?\b|\bfaerie\b/i, 'Feywild', false],
  [/\bshadowfell\b/i, 'Shadowfell', false],
  [/\bmithral\b|\bmithril\b|\balloy\b|\b(?:arcane|arcano|magic(?:al)?)[- ]?metal|light (armor )?metal/i, 'Mithral', false],
  [/\bastral plane\b/i, 'Astral Plane', false],
  [/\bethereal plane\b/i, 'Ethereal Plane', false]
]

/** "The Sunless Reach (Underdark equivalent)" → Underdark → Sunless Reach. */
function termFrom(name: string, description: string): TermPair | null {
  const to = cleanRuleText(name).replace(/^the\s+/i, '').trim()
  if (!to || /lingual|language|tongue|\bcant\b|-cant\b/i.test(`${name} ${description}`)) return null
  const explicit = /(?:replaces?|replacing|instead of|formerly|renames?|renaming)\s+(?:the\s+|standard\s+|generic\s+)*([A-Z][\w'-]*(?:\s[A-Z][\w'-]*)*)/.exec(description) ?? /([A-Z][\w'-]*)\s+equivalent/.exec(description)
  const hit = LEGACY_TERMS.find(([re]) => re.test(description))
  if (hit) return { from: hit[1], to, matchCase: hit[2] }
  if (explicit && explicit[1]!.toLowerCase() !== to.toLowerCase()) return { from: explicit[1]!, to, matchCase: false }
  return null
}

/* ------------------------------- languages ------------------------------- */

/** Splits on separators outside parentheses. */
function splitOutside(s: string, seps: RegExp): string[] {
  const out: string[] = []
  let depth = 0
  let cur = ''
  for (const ch of s) {
    if (ch === '(') depth++
    if (ch === ')') depth = Math.max(0, depth - 1)
    if (depth === 0 && seps.test(ch)) {
      out.push(cur)
      cur = ''
    } else cur += ch
  }
  out.push(cur)
  return out.map((x) => x.trim()).filter(Boolean)
}

const listNames = (s: string) =>
  s
    .replace(/\.$/, '')
    .split(/,|;|\band\b/)
    .map((x) => x.replace(/^\s*(?:and|&)\s+/i, '').replace(/[.]$/, '').trim())
    .filter((x) => x && x.length <= 40)

/** "Brine = Aquan, Cinder = Ignan" or "Stonejaw ≈ Giant". */
const pairsIn = (s: string) =>
  [...s.matchAll(/([^,;=≈()]+?)\s*(?:=|≈|~|→|->)\s*([^,;=≈()]+)/g)].map((m) => ({ left: m[1]!.trim(), right: m[2]!.trim() })).filter((p) => p.left && p.right)

function column(header: string[], re: RegExp, skip: number[] = []): number {
  return header.findIndex((h, i) => !skip.includes(i) && re.test(h))
}

/** A row with fewer cells than the header lost its leading (merged) cells: fill them from the row above. */
function alignRows(t: Table): string[][] {
  const width = t.header.length
  let prev: string[] = []
  return t.rows.map((r) => {
    const row = r.length < width ? [...prev.slice(0, width - r.length), ...r] : r.slice(0, width)
    prev = row
    return row
  })
}

function languagesFrom(t: Table): LanguageEntry[] {
  const family = column(t.header, /family|group|categor/i)
  const name = column(t.header, /language|dialect|tongue|name/i, [family])
  const replaces = column(t.header, /replace|rename|legacy|formerly|was/i, [family, name])
  const notes = column(t.header, /speak|usage|note|context|spoken|description/i, [family, name, replaces])
  const out: LanguageEntry[] = []
  const add = (e: LanguageEntry) => {
    if (!e.name || out.some((x) => x.name.toLowerCase() === e.name.toLowerCase())) return
    out.push(e)
  }
  for (const row of alignRows(t)) {
    const cell = (i: number) => (i >= 0 ? (row[i] ?? '') : '')
    const fam = cell(family)
    const nm = cell(name)
    const rep = cell(replaces)
    const note = cell(notes)
    const paren = /\(([^)]*)\)/.exec(rep)?.[1] ?? ''
    // Group rows: "Unchanged (Celestial, Infernal, Abyssal)" or "New … Tongues (Stonejaw ≈ Giant)" with the names listed.
    if (/^unchanged\b/i.test(rep) || /\b(tongues|languages)\b/i.test(rep.replace(/\(.*\)/, ''))) {
      const mapped = new Map(pairsIn(paren).map((p) => [p.left.toLowerCase(), p.right]))
      const names = /^unchanged\b/i.test(rep) && paren && !pairsIn(paren).length ? listNames(paren) : listNames(note)
      for (const n of names) add({ name: n, family: fam, replaces: mapped.has(n.toLowerCase()) ? [mapped.get(n.toLowerCase())!] : [], notes: '' })
      continue
    }
    const entry: LanguageEntry = { name: nm, family: fam, replaces: [], notes: note.replace(/\.$/, '') }
    const dialects: LanguageEntry[] = []
    for (const part of splitOutside(rep, /[/,;]/)) {
      const m = /^(.*?)\s*\((.*)\)\s*$/.exec(part)
      const base = (m ? m[1]! : part).trim()
      const inner = m?.[2] ?? ''
      if (!base || /^(new|none|unchanged|n\/a|—|-)\b/i.test(base)) continue
      // "Deep Speech (Void aspect)": part of a legacy language, not a rename of it.
      if (/\b(aspect|partial|part of|some|portion)\b/i.test(inner)) continue
      entry.replaces.push(base)
      for (const p of pairsIn(inner)) dialects.push({ name: `${nm} (${p.left})`, family: fam, replaces: [p.right], notes: '' })
    }
    add(entry)
    dialects.forEach(add)
  }
  return out
}

/* ------------------------------ enchantments ------------------------------ */

function enchantmentsFrom(t: Table): { items: Enchantment[]; keenFloor: number | null } {
  const name = column(t.header, /enchant|name|property/i)
  const effect = column(t.header, /effect|description|benefit|text/i, [name])
  const cost = column(t.header, /cost|price|gp|value/i, [name, effect])
  const items: Enchantment[] = []
  let keenFloor: number | null = null
  for (const row of alignRows(t)) {
    const nm = row[name >= 0 ? name : 0] ?? ''
    if (!nm) continue
    const text = row[effect >= 0 ? effect : 1] ?? ''
    const all = `${nm} ${text}`
    const dice = /(\d+d\d+(?:\s*[+-]\s*\d+)?)/i.exec(text)?.[1]?.replace(/\s+/g, '') ?? ''
    const types = [...new Set([...text.matchAll(DAMAGE_WORDS)].map((m) => m[1]!.toLowerCase()))]
    const base: Omit<Enchantment, 'id' | 'effect'> = { name: nm, keenSteps: 0, dice: '', rounds: 0, within: 0, bonus: 0, damageTypes: types, costGp: gp(row[cost >= 0 ? cost : 2] ?? ''), text }
    let e: Omit<Enchantment, 'id'>
    if (/\bkeen\b/i.test(nm) || /threat range/i.test(text)) {
      const ref = /doubles the effect of ([\w' -]+?)\s+(I{1,3}|IV|V|\d)\b/i.exec(text)
      const refSteps = ref ? (items.find((x) => x.effect === 'keen' && x.name.toLowerCase() === `${ref[1]} ${ref[2]}`.toLowerCase())?.keenSteps ?? ROMAN[ref[2]!.toLowerCase()] ?? num(ref[2])) : null
      const floor = /beyond (\d{1,2})\s*[-–]\s*20/i.exec(text)
      if (floor) keenFloor = Number(floor[1])
      e = { ...base, effect: 'keen', keenSteps: refSteps ? refSteps + 1 : 1, damageTypes: [] }
    } else if (/\bbleed/i.test(all)) {
      e = { ...base, effect: 'bleed', dice, rounds: num(/(\d+)\s*rounds?/i.exec(text)?.[1]) ?? 10 }
    } else if (/concussive/i.test(nm) || /within \d+ of (?:the )?(?:target'?s )?ac/i.test(text)) {
      e = { ...base, effect: 'concussive', dice, within: num(/within (\d+) of/i.exec(text)?.[1]) ?? 0 }
    } else if (/sharp/i.test(nm) || /\+\s*\d+\s*damage on a crit/i.test(text)) {
      e = { ...base, effect: 'sharpness', bonus: num(/\+\s*(\d+)\s*damage/i.exec(text)?.[1]) ?? 0 }
    } else e = { ...base, effect: 'note' }
    items.push({ ...e, id: entryId(nm, items.map((x) => x.id)) })
  }
  return { items, keenFloor }
}

/* ------------------------------ matching items ----------------------------- */

interface Match {
  kind: HouseRuleKind
  /** Fills in the rule's settings from this item. */
  apply?: (p: never) => void
}

/**
 * The capitalized name right before a word: "Twilight Sight replaces …" → "Twilight Sight".
 * Linear on any input: no backtracking regex over the text, only a short window per match.
 */
function nameBefore(text: string, word: string): string | undefined {
  for (const hit of text.matchAll(new RegExp(`\\s${word}\\b`, 'g'))) {
    const words = text.slice(Math.max(0, hit.index - 80), hit.index).split(/\s+/)
    const name: string[] = []
    for (let i = words.length - 1; i >= 0 && /^[A-Z][\w'-]*$/.test(words[i]!); i--) name.unshift(words[i]!)
    if (name.length) return name.join(' ')
  }
  return undefined
}
const m = <K extends HouseRuleKind>(kind: K, apply?: (p: HouseRuleParamsMap[K]) => void): Match => ({ kind, apply: apply as Match['apply'] })

const UNIT_MINUTES: Record<string, number> = { minute: 1, hour: 60, day: 1440, night: 1440, week: 10080 }
/** "8 hours", "a week", "5 minutes" → minutes. */
function durationMinutes(text: string): number | null {
  const d = /(\d+|an?|one)\s*(minute|hour|day|night|week)s?\b/i.exec(text)
  if (!d) return null
  const n = /^\d+$/.test(d[1]!) ? Number(d[1]) : 1
  return n * (UNIT_MINUTES[d[2]!.toLowerCase()] ?? 0) || null
}
/** The duration written right after the words for a rest ("a short rest takes 8 hours"). */
function restDuration(text: string, kind: 'short' | 'long'): number | null {
  const at = new RegExp(`\\b${kind} rests?\\b`, 'i').exec(text)
  return at ? durationMinutes(text.slice(at.index, at.index + 60)) : null
}
const FRACTIONS: Record<string, number> = { half: 0.5, third: 1 / 3, quarter: 0.25, full: 1 }
const NO_STABILIZE = /(stabili[sz]|inspiration)/

/**
 * The popular optional rules: critical damage, initiative, monster hit points, death saves,
 * flanking, concentration, potions, rest length, levelling, encumbrance, exhaustion, hit points on
 * level-up and the selling rate. Each needs its topic and a wording that changes it.
 */
const TEMP_HP = /temp(?:orary)? (?:hit points|hp)/
const NO_CAP = /(no (?:upper |maximum |max )?(?:cap|limit|maximum)|uncapped|without (?:a |an |any )?(?:upper )?(?:cap|limit|maximum)|unlimited|no maximum cap)/i
const NEGATED = /\b(?:not|no|never|except|excluding|excludes?|doesn'?t|don'?t|isn'?t|aren'?t|cannot|can'?t|without)\b/

/** A critical heal: "critical healing", or a d20 rolled with healing that doubles it. */
function isCritHealing(t: string): boolean {
  if (/(critical(?:ly)? heal|crit(?:ical)?[ -]heal|heal(?:s|ing)? (?:can )?crit|heal\w* critically|crit(?:ical)? check (?:on|for) (?:every |each |a |the )?heal)/.test(t)) return true
  return /\bheal/.test(t) && /\bd20\b/.test(t) && /(\bcrit|double|twice|tripl)/.test(t)
}

/** "No maximum", "uncapped", "unlimited potential"… */
const NO_MAXIMUM = /(no (?:upper )?(?:maximum|max\b|cap\b|limit|ceiling)|uncapped|unlimited|limitless|infinite|without (?:a |any )?(?:cap|limit|maximum)|(?:isn'?t|is not|aren'?t|are not) (?:capped|limited))/

function matchVariant(all: string, t: string): Match | null {
  if (/abilit(?:y|ies) scores?|\bability (?:maximum|max|cap|limit)/.test(t) && !/(point.?buy|standard array|before (?:racial|species|any) )/.test(t) && (NO_MAXIMUM.test(t) || /(maximum|\bmax\b|\bcap\b|capped|limit|exceed|above \d|beyond \d|past \d|higher than \d|more than \d)/.test(t)))
    return m('abilityMax', (p) => {
      const lower = all.toLowerCase()
      if (NO_MAXIMUM.test(lower) || /\bcan (?:go|rise|climb|be raised) (?:above|beyond|past|over) \d+/.test(lower)) {
        p.pcMax = null
        p.absoluteMax = null
        return
      }
      const n = num(/(?:maximum|\bmax\b|\bcap\b|capped at|limit)\s*(?:of|at|is|=|:)?\s*(\d{2,3})\b/.exec(lower)?.[1] ?? /(?:exceed|above|beyond|past|higher than|more than|over)\s*(\d{2,3})\b/.exec(lower)?.[1])
      if (n === null) return
      p.pcMax = n
      if (p.absoluteMax !== null && n > p.absoluteMax) p.absoluteMax = n
    })
  if (TEMP_HP.test(t) && /(critical hits?|\bcrits?\b|critically hit|critical shatter)/.test(t) && !isCritHealing(t) && /(shatter|\blost\b|\blose|cleared|clears?\b|removed?|wiped|vanish|(?:drops?|reduced|set|falls?) to (?:0|zero))/.test(t))
    return m('critShatter')
  if (isCritHealing(t))
    return m('critHealing', (p) => {
      if (/(tripl|three times|[×x]\s*3\b)/i.test(all)) p.multiplier = 3
      else if (/(quadrupl|four times|[×x]\s*4\b)/i.test(all)) p.multiplier = 4
      else if (/(doubl|twice|[×x]\s*2\b)/i.test(all)) p.multiplier = 2
      const lower = all.toLowerCase()
      // Expanded threat ranges (Keen, Improved Critical) count; their example ranges aren't the threshold.
      if (/(threat range|critical range|crit range|improved critical|\bkeen\b|expand)/.test(lower)) {
        p.threatRanges = !/(threat|critical|crit) ranges? (?:don'?t|do not|never|doesn'?t|does not) (?:apply|count)/.test(lower)
      } else {
        const range = /\b(1\d|[2-9])\s*(?:[-–—]|or|to)\s*20\b/.exec(lower) ?? /\bnatural (1\d|[2-9])\b/.exec(lower)
        if (range) p.threshold = Number(range[1])
      }
      if (/\badvantage\b/.test(lower)) p.advantage = !/\b(no|without|never|not|can'?t|cannot|isn'?t)\s+(?:\w+\s+){0,3}advantage/.test(lower)
      if (/(regenerat|fast healing)/.test(lower) && NEGATED.test(lower)) p.regeneration = false
      if (/\bpotions?\b/.test(lower) && NEGATED.test(lower)) p.potions = false
    })
  if (/death sav/.test(t) && !NO_STABILIZE.test(t) && /(secret|hidden|behind the screen|private|\bdc \d+)/.test(t))
    return m('deathSaves', (p) => {
      p.dc = num(/\bdc\s*(?:of\s*)?(\d+)/i.exec(all)?.[1]) ?? p.dc
      p.hidden = /(secret|hidden|behind the screen|private)/i.test(all)
    })
  if (/\bconcentration\b/.test(t) && /(\bdc\b|sav)/.test(t) && /\bdamage\b/.test(t) && /(half|third|quarter|\+\s*(?:the\s+)?damage|equal to the damage|full damage)/.test(t))
    return m('concentration', (p) => {
      const frac = /\b(half|third|quarter)\b/i.exec(all)?.[1]
      p.fraction = frac ? FRACTIONS[frac.toLowerCase()]! : 1
      const flat = /(\d+)\s*\+\s*(?:the\s+)?(?:damage|half|a third|a quarter)/i.exec(all)
      p.flat = flat ? Number(flat[1]) : 0
      const min = /\bdc\s*(?:is|equals|=|of)?\s*(\d+)\s*or\b|\bminimum(?:\s+dc)?\s*(?:of\s*)?(\d+)/i.exec(all)
      p.minimum = min ? Number(min[1] ?? min[2]) : flat ? 0 : p.minimum
      if (/no (?:upper )?(?:cap|limit|maximum)/i.test(all)) p.max = null
      else p.max = num(/(?:maximum|capped at|cap of|up to|never (?:above|more than))\s*(?:a\s+)?(?:dc\s*)?(?:of\s*)?(\d+)/i.exec(all)?.[1]) ?? p.max
    })
  if (/(critical hits?|\bcrits?\b|critically)/.test(t) && /(maximi[sz]|max(?:imum)?\b|double[sd]? (?:the )?(?:total|damage|dice)|dice twice|twice the dice)/.test(t))
    return m('critDamage', (p) => {
      p.mode = /(maximi[sz]|max(?:imum)?)/i.test(all) ? 'maxPlusRoll' : /double[sd]? (?:the )?(?:total|damage)/i.test(all) ? 'doubleTotal' : 'doubleDice'
    })
  if (/\binitiative\b/.test(t) && !/\bdelay/.test(t) && /(group|side|same (?:kind|type|name)|identical|by type|each type|per type|re-?roll|roll(?:ed)? again|each round|every round)/.test(t))
    return m('initiative', (p) => {
      p.grouping = /(each side|per side|by side|one roll for each side|side initiative|one roll for the party)/i.test(all)
        ? 'side'
        : /(group|same (?:kind|type|name)|identical|by type|each type|per type)/i.test(all)
          ? 'byType'
          : 'individual'
      p.reroll = /(re-?roll|roll(?:ed)? again|roll(?:ed)? anew)/i.test(all) && /(each|every|new|start of (?:the|a|each)) round/i.test(all)
    })
  if (/\bflank/.test(t))
    return m('flanking', (p) => {
      const bonus = /\+\s*(\d+)\s*(?:bonus\s*)?(?:to|on)\s*(?:the\s+)?(?:attack|hit)/i.exec(all)
      p.mode = bonus && !/\badvantage\b/i.test(all) ? 'bonus' : 'advantage'
      if (bonus) p.bonus = Number(bonus[1])
    })
  if (/\bpotions?\b/.test(t) && /(bonus action|\baction\b)/.test(t) && /(heal|drink|quaff)/.test(t))
    return m('potions', (p) => {
      p.bonusAction = /bonus action/i.test(all) && !/(not|never|no longer) (?:as )?a bonus action/i.test(all)
      p.maxAsAction = /(maximum|max(?:imum)? (?:healing|hit points)|full (?:healing|amount)|without rolling)/i.test(all)
    })
  const pcHp = /(level(?:ing|ling)? up|gain(?:s|ing)? a (?:new )?level|each (?:new )?level|per level|on level-?up)/.test(t)
  if (/(hit points|\bhp\b)/.test(t) && pcHp && /(roll|average|fixed|maximum|\bmax\b|full hit die)/.test(t))
    return m('levelUpHp', (p) => {
      p.mode = /(maximum|\bmax\b|full hit die)/i.test(all) ? 'max' : /\broll/i.test(all) && !/instead of rolling|no(?:t| longer)? roll/i.test(all) ? 'rolled' : 'average'
      p.rerollOnes = /(re-?roll(?:s|ed)? (?:any |a )?(?:1s?|ones)|(?:1s?|ones) (?:are|is) re-?rolled)/i.test(all)
    })
  if (/(hit points|\bhp\b)/.test(t) && !TEMP_HP.test(t) && /\b(monsters?|creatures?|npcs?|enemies|foes)\b/.test(t) && !pcHp && /(roll|average|maximum|\bmax\b|full hit dice|fixed)/.test(t))
    return m('monsterHp', (p) => {
      p.mode = /(maximum|\bmax\b|full hit dice)/i.test(all) ? 'max' : /\broll/i.test(all) && !/instead of rolling|never roll|no(?:t| longer)? roll/i.test(all) ? 'rolled' : 'average'
    })
  if (/(gritty realism|epic heroism|\b(?:short|long) rests?\b)/.test(t) && /(minute|hour|day|night|week|gritty|epic)/.test(t))
    return m('resting', (p) => {
      const short = restDuration(all, 'short')
      const long = restDuration(all, 'long')
      const preset = /gritty realism/i.test(all) ? 'gritty' : /epic heroism/i.test(all) ? 'epic' : null
      const base = preset ? REST_PRESET_MINUTES[preset] : REST_PRESET_MINUTES.standard
      const s = short ?? base.short
      const l = long ?? base.long
      const same = (Object.entries(REST_PRESET_MINUTES) as [keyof typeof REST_PRESET_MINUTES, { short: number; long: number }][]).find(([, v]) => v.short === s && v.long === l)
      if (same) p.preset = same[0]
      else {
        p.preset = 'custom'
        p.shortMinutes = s
        p.longMinutes = l
      }
    })
  if (/\bmilestones?\b/.test(t) && /(level|advance)/.test(t)) return m('levelling', (p) => void (p.mode = 'milestone'))
  if (/(\bxp\b|experience points?)/.test(t) && /(split|divid|share|each (?:character|player|pc)|full (?:amount|xp|award))/.test(t))
    return m('levelling', (p) => {
      p.mode = 'xp'
      p.split = /(full (?:amount|xp|award)|whole (?:amount|award)|not (?:split|divided)|isn'?t (?:split|divided)|each (?:character|player|pc) (?:gets|receives|earns) (?:the )?(?:full|whole|same))/i.test(all) ? 'full' : 'even'
    })
  if (/(encumb|carrying capacity|carry(?:ing)? (?:limit|weight))/.test(t))
    return m('encumbrance', (p) => {
      const mults = [
        ...[...all.matchAll(/(\d+)\s*(?:[x×*]|times)\s*(?:(?:your|their|the|its|a character'?s)\s+)?(?:str\b|strength)/gi)].map((x) => Number(x[1])),
        ...[...all.matchAll(/\b(?:str|strength)(?:\s+score)?\s*(?:[x×*]|times)\s*(\d+)/gi)].map((x) => Number(x[1]))
      ].sort((a, b) => a - b)
      p.mode = /(heavily encumbered|encumbered at|speed (?:drops|is reduced|falls)|−\s*10|-\s*10 (?:feet|ft))/i.test(all) || mults.length >= 2 ? 'variant' : 'standard'
      if (mults.length >= 3) [p.encumbered, p.heavy, p.capacity] = [mults[0]!, mults[1]!, mults[2]!]
      else if (mults.length === 2) [p.encumbered, p.heavy] = [mults[0]!, mults[1]!]
      else if (mults.length === 1) p.capacity = mults[0]!
    })
  if (/\bexhaustion\b/.test(t) && /(2014|2024|d20 tests?|[−-]\s*2\b|minus 2|cumulative|disadvantage on ability checks|speed (?:is )?halved|six levels|older rules|newer rules|legacy)/.test(t))
    return m('exhaustion', (p) => {
      p.mode = /(2014|disadvantage on ability checks|speed (?:is )?halved|older rules|legacy)/i.test(all) && !/(2024|d20 tests?)/i.test(all) ? '2014' : '2024'
    })
  if (/\bsell/.test(t) && /(half|third|quarter|full|\d+\s*%|\d+ percent)/.test(t) && /(price|value|merchant|shop|cost|trader|vendor)/.test(t))
    return m('shopRates', (p) => {
      const pct = /(\d+)\s*(?:%|percent)/i.exec(all)
      const frac = /\b(half|third|quarter|full)\b/i.exec(all)?.[1]
      p.sellPct = pct ? Number(pct[1]) : frac ? Math.round(FRACTIONS[frac.toLowerCase()]! * 100) : p.sellPct
    })
  return null
}

/** What an item is, and the settings it gives. Order matters: the more specific rules come first. */
function matchItem(it: Item): Match {
  if (it.pending) return m('reference')
  const all = cleanRuleText([it.label, it.body, ...it.sub].join(' '))
  const t = all.toLowerCase()
  const label = it.label.toLowerCase()

  // Materials.
  if (/\bmasterwork\b/.test(t) && /\+\s*\d/.test(t))
    return m('materials', (p) => {
      p.masterworkAttack = num(/\+\s*(\d+)\s*(?:to|on)\s*attack/i.exec(all)?.[1]) ?? p.masterworkAttack
      p.masterworkSaves = num(/\+\s*(\d+)\s*(?:to|on)\s*(?:saves|saving throws)/i.exec(all)?.[1]) ?? p.masterworkSaves
      const cost = /\+\s*([\d,]+)\s*gp/i.exec(all)
      if (cost) p.masterworkCostGp = num(cost[1]) ?? p.masterworkCostGp
    })
  if (/\badamantine\b/.test(t) && /\bconstructs?\b/.test(t)) return m('materials', (p) => void (p.adamantineConstructs = true))
  const lighter = /\b(one|two|three|\d) (?:armou?r )?(?:types?|categor(?:y|ies)) lower\b/.exec(t)
  if (/\barmou?r\b/.test(t) && lighter)
    return m('materials', (p) => {
      const metal = /^(.+?)\s+armou?r\b/i.exec(it.label)?.[1]
      if (metal) p.lightMetal = metal.trim()
      p.lightMetalSteps = num(lighter[1]) ?? p.lightMetalSteps
      p.lightMetalMaxDex = num(/max(?:imum)? dex(?:terity)?(?: bonus)? (?:by|of) \+?(\d+)/i.exec(all)?.[1]) ?? p.lightMetalMaxDex
    })

  if (/\bdc\b/.test(t) && /ability mod/.test(t) && /(?:dc\s*(?:=|equals|is)\s*\d+|dc (?:of )?\d+\s*\+)/.test(t))
    return m('traitSaveDc', (p) => {
      p.base = num(/dc\s*(?:=|equals|is|of)?\s*(\d+)/i.exec(all)?.[1]) ?? p.base
      p.addLevel = /\+\s*(?:the\s+)?(?:character(?:'s)?\s+|total\s+)?level/i.test(all)
      p.addProficiency = /\+\s*(?:the\s+|your\s+)?proficiency/i.test(all)
    })
  if (/natural armou?r/.test(t) && /(uncapped|no (?:dex(?:terity)? )?cap|full dex|stack freely|max(?:imum)? dex)/.test(t))
    return m('naturalArmor', (p) => {
      const cap = /max(?:imum)? dex(?:terity)?(?: bonus)?(?: of)? \+?(\d+)/i.exec(all)
      p.maxDex = /uncapped|no (?:dex(?:terity)? )?cap|full dex/i.test(all) || !cap ? null : Number(cap[1])
    })
  if (/low[- ]light vision/.test(t) && /dim[- ]light/.test(t) && /(replac|instead)/.test(t))
    return m('dimLight', (p) => {
      const nm = it.label.replace(/\(.*\)/, '').trim() || nameBefore(all, 'replaces')
      if (nm) p.name = nm
      const legacy = /\((?:replaces\s+)?(?:legacy\s+)?([^)]+)\)/i.exec(it.label)?.[1] ?? /replaces (?:legacy )?(low[- ]light vision)/i.exec(all)?.[1]
      if (legacy) p.replaces = legacy.replace(/^replaces\s+/i, '').trim()
      const pen = /[−-]\s*(\d+)\s*(?:to|on)?\s*passive/i.exec(all)
      if (pen) p.penalty = Number(pen[1])
    })

  // Scaling: the magic exception ("2 at 1st level; +1 at 3rd, 6th…"), the combat schedule, the 3.5e choice.
  const at1 = /(\d+)\s*at\s*1st\s*level/i.exec(all)
  if (at1 && ordinals(all).length >= 2)
    return m('scaling', (p) => {
      p.magicBase = Number(at1[1])
      p.magicLevels = ordinals(all.slice(at1.index + at1[0].length))
    })
  if (/scal/.test(t) && ordinals(all).length >= 2) return m('scaling', (p) => void (p.combatLevels = ordinals(all)))
  if (/scal/.test(t) && /3\.5/.test(t)) return m('scaling', (p) => void (p.legacy35 = /(?:retain|keep|use)s?\s+(?:the\s+)?(?:traditional\s+)?every[- ]3/i.test(all) && !/\bor adopt\b/i.test(all) ? 'every3' : 'unified'))

  const actions = /\b(two|three|four|\d) actions\b/.exec(t)
  const actionsLevel = /\blevel (\d{1,2})\b|\b(\d{1,2})(?:st|nd|rd|th) level\b/.exec(t)
  if (actions && actionsLevel)
    return m('twoActions', (p) => {
      p.actions = num(actions[1]) ?? p.actions
      p.level = Number(actionsLevel[1] ?? actionsLevel[2])
      const cr = /\bcr (\d+)/i.exec(all)
      if (cr) p.creatureCr = Number(cr[1])
    })
  if (/\bcharg(?:e|es|ing)\b/.test(t) && /\bfeat\b/.test(t))
    return m('charging', (p) => {
      const feat = /(?:has|have|with) the ([A-Z][\w']*(?: [A-Z][\w']*)*) feat/.exec(all)?.[1] ?? /([A-Z][\w']*(?: [A-Z][\w']*)+) feat/.exec(all)?.[1]
      if (feat) p.feat = feat
    })
  if (/(attacks? of opportunity|opportunity attacks?)/.test(t) && /(end(?:ing|s)? (?:a|its|their|your|the) move|move of more than)/.test(t))
    return m('opportunityAttacks', (p) => void (p.minMove = num(/more than (\d+)\s*(?:feet|ft|')/i.exec(all)?.[1]) ?? p.minMove))
  const variant = matchVariant(all, t)
  if (variant) return variant
  if (/(downed|death sav|at 0 (?:hit points|hp)|drops? to 0)/.test(t) && /(stabili[sz]|inspiration)/.test(t))
    return m('downed', (p) => {
      const fewer = /(one|two|\d) or fewer failed/i.exec(all)
      p.maxFailed = /\bno failed\b/i.test(all) ? 0 : (num(fewer?.[1]) ?? p.maxFailed)
      p.stabilize = /stabili[sz]/i.test(all)
      p.inspire = /inspiration/i.test(all)
    })
  if (/\bdelay/.test(t) && /(turn|initiative)/.test(t)) return m('delay')
  if (/(speech|speaking|talking)/.test(t) && /free action/.test(t)) return m('freeSpeech')
  if (TEMP_HP.test(t) && (/\bstack/.test(t) || NO_CAP.test(t)))
    return m('tempHp', (p) => {
      if (NO_CAP.test(all)) p.cap = null
      else p.cap = num(/(?:beyond|up to|max(?:imum)? of|more than|exceed)\s*(\d+)/i.exec(all)?.[1]) ?? p.cap
      // "Temp HP that don't stack also block later temp HP from stacking on top of them."
      const lock = /(?:non-?stacking|(?:doesn'?t|does not|don'?t|do not) stack)[^.]*\b(?:blocks?|prevents?|stops?|keeps?)\b[^.]*\b(?:later|subsequent|further|other|more)\b[^.]*\bstack/i
      if (lock.test(all) && !/(lets the dm decide|default\W*false|optional)/i.test(all)) p.lockNonStacking = true
    })
  const travel = /(\d+(?:\.\d+)?)\s*(?:miles?|mi\.?)\s*(?:per|\/|a|each)\s*(?:hex|square|cell)/i.exec(all)
  if (travel) return m('travelScale', (p) => void (p.milesPerHex = Number(travel[1])))
  const renown = /\brenown (?:of |score of )?(\d+)|(\d+) renown/i.exec(all)
  if (/\brenown\b/.test(t) && renown) return m('renown', (p) => void (p.threshold = Number(renown[1] ?? renown[2])))

  // Setting terms: a terminology list, or "X: … replacing the weave".
  const terms = [...it.sub.map((s) => /^(.+?)\s*\((.+)\)\s*$/.exec(s)).flatMap((x) => (x ? [termFrom(x[1]!, x[2]!)] : [])), it.label && /(replac|instead of|equivalent|formerly|renam)/.test(t) ? termFrom(it.label, it.body) : null].filter((x): x is TermPair => !!x)
  if (terms.length || (/(termin|nomenclature|glossary)/.test(label) && it.sub.length))
    return m('terms', (p) => {
      for (const pair of terms) if (!p.pairs.some((x) => x.from.toLowerCase() === pair.from.toLowerCase())) p.pairs.push(pair)
    })
  return m('reference')
}

/* ------------------------------- the result ------------------------------- */

export interface RulesImportResult {
  rules: BundleHouseRule[]
  /** Recipes in the document (recipe tables and labelled recipe sections), as recipe pages. */
  recipes: BundleWikiPage[]
  /** Review hints per rule title (what was read, or why it is kept as text). */
  notes: { name: string; confidence: 'high' | 'medium' | 'low'; reason: string }[]
  /** The document is about rules: its title or headings say so, or it holds several rules that run. */
  isRulesDocument: boolean
}

const RULES_TITLE = /\b(rules?|mechanics|homebrew|house ?rules?|variants?|rulings|crafting|professions?|gathering|salvag\w*)\b/i

/** Lists start empty (the text gives them); the other kinds start from the catalogue's defaults. */
function startParams<K extends HouseRuleKind>(kind: K): HouseRuleParamsMap[K] {
  const p = defaultParams(kind)
  if (kind === 'terms') (p as HouseRuleParamsMap['terms']).pairs = []
  if (kind === 'languages') (p as HouseRuleParamsMap['languages']).languages = []
  if (kind === 'enchantments') (p as HouseRuleParamsMap['enchantments']).items = []
  return p
}

const itemText = (it: Item) => [it.body, ...it.sub.map((s) => `- ${s}`)].filter(Boolean).join('\n')
const itemLine = (it: Item) => {
  const [first = '', ...rest] = itemText(it).split('\n')
  return [`- ${it.label ? `${it.label}: ` : ''}${first}`, ...rest.map((l) => `  ${l}`)].join('\n')
}
const tableText = (t: Table) => [t.header, t.header.map(() => '---'), ...alignRows(t)].map((r) => `| ${r.join(' | ')} |`).join('\n')

/** 3.5e-only text ("In legacy 3.5e play…") is limited to 3.5e campaigns. */
const editionsOf = (kind: HouseRuleKind, it: Item): GameRules[] => {
  if (kind === 'reference' && /^(?:in\s+)?legacy 3\.5e?\b|^(?:in\s+)?3\.5e? (?:play|games|campaigns)\b/i.test(it.body)) return ['3.5e']
  return [...HOUSE_RULE_META[kind].editions]
}

/**
 * Reads house rules from document blocks. Rules of the same kind found in several places (the
 * combat schedule and the magic exception, three material rules) become one rule with both texts.
 */
export function houseRulesFromBlocks(blocks: DocBlock[], opts: { fileName?: string } = {}): RulesImportResult {
  // Recipes (tables and labelled sections) are pages, not rules.
  const split = splitRecipes(blocks, { sections: true })
  const recipes = split.recipes
  const { title, items } = itemsOf(split.rest)
  type Group = { kind: HouseRuleKind; items: Item[]; params: unknown; editions: GameRules[] }
  const groups: Group[] = []
  const merged = new Map<HouseRuleKind, Group>()
  const groupOf = (kind: HouseRuleKind, it: Item): Group => {
    let g = merged.get(kind)
    if (!g) {
      g = { kind, items: [], params: startParams(kind), editions: editionsOf(kind, it) }
      merged.set(kind, g)
      groups.push(g)
    }
    if (!g.items.includes(it)) g.items.push(it)
    return g
  }
  // Profession, gathering and crafting settings: a table or sentence can feed more than one of the three rules.
  const applyPatches = (it: Item, patches: ProfessionPatch[]) => {
    for (const p of patches) p.apply(groupOf(p.kind, it).params as never)
  }
  const ranksSoFar = () => (merged.get('professions')?.params as ProfessionsParams | undefined)?.ranks
  // A section where a profession, gathering or crafting setting was read: its other lines are about them too.
  // (A document of `#` title and `##` sections has its sections as subsections.)
  const profSections = new Set<string>()
  const sectionKey = (it: Item) => it.section || it.subsection

  for (const it of items) {
    if (it.table) {
      const head = it.table.header.join(' ')
      if (/\blanguage|\bdialect|\btongue/i.test(head)) {
        const g: Group = { kind: 'languages', items: [it], params: { languages: languagesFrom(it.table) }, editions: [] }
        groups.push(g)
      } else if (/\benchant/i.test(head)) {
        const { items: list, keenFloor } = enchantmentsFrom(it.table)
        groups.push({ kind: 'enchantments', items: [it], params: { items: list, keenFloor: keenFloor ?? 13 }, editions: [] })
      } else if (recipeColumns(it.table.header)) {
        recipes.push(...recipesFromTable(it.table.header, it.table.rows, { profession: professionOfHeading(it.subsection || it.section) }))
      } else {
        const patches = it.pending ? [] : professionTablePatches(it.table.header, it.table.rows, { heading: [title, it.section, it.subsection].join(' '), ranks: ranksSoFar() })
        if (patches.length) {
          applyPatches(it, patches)
          profSections.add(sectionKey(it))
        } else groups.push({ kind: 'reference', items: [it], params: { pending: it.pending }, editions: [] })
      }
      continue
    }
    if (!it.pending) {
      const patches = professionTextPatches(cleanRuleText([it.label, it.body, ...it.sub].join(' ')), [title, it.section, it.subsection, it.label, profSections.has(sectionKey(it)) ? 'crafting' : ''].join(' '))
      if (patches.length) {
        applyPatches(it, patches)
        profSections.add(sectionKey(it))
        continue
      }
    }
    const match = matchItem(it)
    if (match.kind === 'reference') {
      groups.push({ kind: 'reference', items: [it], params: { pending: it.pending }, editions: editionsOf('reference', it) })
      continue
    }
    const g = groupOf(match.kind, it)
    match.apply?.(g.params as never)
  }
  // Professions named by recipes join the professions rule read from the same document.
  const profs = merged.get('professions')?.params as ProfessionsParams | undefined
  if (profs)
    for (const r of recipes) {
      const name = r.fields.profession?.trim()
      if (name && name.length <= 60 && !profs.professions.some((p) => p.name.toLowerCase() === name.toLowerCase())) profs.professions.push({ name, kind: 'crafting' })
    }

  const rules: BundleHouseRule[] = []
  const notes: RulesImportResult['notes'] = []
  const taken = new Set<string>()
  for (const g of groups) {
    const first = g.items[0]!
    const sections = new Set(g.items.map((i) => i.section))
    const sectionAll = sections.size === 1 && items.filter((i) => i.section === first.section).every((i) => g.items.includes(i))
    // A terms rule is named after its list of names ("Setting Terminology", "Names Used at the Table").
    const named = g.items.find((i) => /(termin|nomenclature|glossary)/i.test(i.label)) ?? (g.kind === 'terms' ? g.items.find((i) => i.sub.length) : undefined)
    let ruleTitle =
      (first.table ? first.subsection || first.section : '') ||
      (g.items.length > 1 && sectionAll && first.section) ||
      named?.label ||
      first.label ||
      first.subsection ||
      first.section ||
      HOUSE_RULE_META[g.kind].title
    // A professions, gathering or crafting rule gathers settings from several tables and lines: it is named
    // after the one section that holds them all, else after the kind.
    if (g.kind === 'professions' || g.kind === 'gathering' || g.kind === 'crafting') ruleTitle = (sections.size === 1 && sectionAll && first.section) || HOUSE_RULE_META[g.kind].title
    ruleTitle = ruleTitle.replace(/:$/, '').trim().slice(0, 200)
    if (taken.has(ruleTitle.toLowerCase())) ruleTitle = `${ruleTitle} (${HOUSE_RULE_META[g.kind].label})`
    taken.add(ruleTitle.toLowerCase())
    const text =
      g.items.length === 1
        ? first.table
          ? tableText(first.table)
          : itemText(first) || first.label
        : g.items.some((i) => i.table)
          ? g.items.map((i) => (i.table ? tableText(i.table) : itemLine(i))).join('\n\n')
          : g.items.map(itemLine).join('\n')
    const params = normalizeParams(g.kind, g.params)
    rules.push({ kind: g.kind, title: ruleTitle, text: text.slice(0, 20_000), params, editions: g.editions })
    notes.push(
      g.kind === 'reference'
        ? { name: ruleTitle, confidence: 'low', reason: first.table ? 'A table kept as text (reference only)' : first.pending ? 'Listed as pending (reference only)' : 'Kept as text: no setting the app can run was found' }
        : { name: ruleTitle, confidence: 'high', reason: `Runs in play as “${HOUSE_RULE_META[g.kind].label}”: ${describeParams(g.kind, params)}` }
    )
  }
  // A titled rules document needs one rule the app runs; an untitled one several, and rules must be a good
  // share of it (an adventure with a few rules in it stays an adventure; its "House Rules" section is read apart).
  const running = new Set(rules.filter((r) => r.kind !== 'reference').map((r) => r.kind)).size
  const ruleItems = groups.filter((g) => g.kind !== 'reference').reduce((n, g) => n + g.items.length, 0)
  const titled = RULES_TITLE.test(title) || RULES_TITLE.test(opts.fileName ?? '')
  return { rules, recipes, notes, isRulesDocument: (titled && running >= 1) || (running >= 3 && ruleItems >= items.length / 3) }
}

/** Headings of a house-rules section inside another document (an adventure's "House Rules"). */
export const HOUSE_RULES_HEADING = /\b(house|homebrew|variant|table|custom|optional) rules?\b/i

/** Blocks of each house-rules section (heading to the next heading of the same or a higher level), and the rest. */
export function splitHouseRuleSections(blocks: DocBlock[]): { sections: DocBlock[][]; rest: DocBlock[] } {
  const sections: DocBlock[][] = []
  const rest: DocBlock[] = []
  let open: { level: number; blocks: DocBlock[] } | null = null
  for (const b of blocks) {
    if (open && b.level > 0 && b.level <= open.level) open = null
    if (!open && b.level > 0 && HOUSE_RULES_HEADING.test(b.text)) {
      open = { level: b.level, blocks: [b] }
      sections.push(open.blocks)
      continue
    }
    if (open) open.blocks.push(b)
    else rest.push(b)
  }
  return { sections, rest }
}

/** Markdown (a notes file) as DocBlocks: `#` headings, one block per paragraph, list or table. */
export function markdownToBlocks(md: string): DocBlock[] {
  const out: DocBlock[] = []
  let body: string[] = []
  const flush = () => {
    if (body.length) out.push({ text: body.join('\n'), level: 0 })
    body = []
  }
  for (const raw of md.replace(/\r\n?/g, '\n').split('\n')) {
    const line = raw.replace(/\s+$/, '')
    const h = /^(#{1,6})\s+(.+)$/.exec(line.trim())
    if (h) {
      flush()
      out.push({ text: h[2]!.trim(), level: h[1]!.length })
    } else if (!line.trim()) flush()
    else body.push(line)
  }
  flush()
  return out
}
