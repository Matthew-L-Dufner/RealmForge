/**
 * Parses printed 5e stat blocks (2014 "Armor Class / STR DEX CON…" and 2024 "AC / Str 8 −1 −1"
 * layouts) from extracted text lines into a `StatBlock`.
 */
import { emptyStatBlock, type AbilityKey, type StatBlock, type StatEntry } from '@shared/statblock'

export interface TextLine {
  text: string
  /** 0 = body, 1–6 = heading level. */
  level: number
}

const SIZE_RE = /^(Tiny|Small|Medium|Large|Huge|Gargantuan)(?:\s+or\s+\w+)?\s+(.+?)(?:,\s*(.+))?$/i
export const AC_RE = /^(?:Armou?r Class|AC)\s*[:=]?\s*(\d{1,2})\b(.*)$/i
const HP_RE = /^(?:Hit Points|HP)\s*[:=]?\s*(\d{1,4})\b(.*)$/i
const FIELD_RE = /^(Speed|Saving Throws|Saves|Skills|Damage Vulnerabilities|Vulnerabilities|Damage Resistances|Resistances|Damage Immunities|Immunities|Condition Immunities|Senses|Languages|Challenge|CR|Proficiency Bonus|Gear|Initiative)\b\s*[:=]?\s*(.*)$/i
const SECTION_RE = /^(Traits|Actions|Bonus Actions|Reactions|Legendary Actions|Lair Actions|Mythic Actions|Regional Effects)$/i
const ABILITY_HEADER_RE = /^STR\s+DEX\s+CON\s+INT\s+WIS\s+CHA$|^(?:MOD\s+SAVE\s*){2,3}$/i
/** Ability names alone ("STR DEX CON", "WIS"): PDFs split the header row or set each ability over its score. */
const ABILITY_NAMES_RE = /^(?:(?:STR|DEX|CON|INT|WIS|CHA)\s*)+$/
/** A line of scores only ("22 (+6) 9 (-1) 20 (+5)", "8 (-1)"): the row under the header, often wrapped. */
export const SCORE_ROW_RE = /^(?:\d{1,2}\s*\(\s*[+-]?\s?\d{1,2}\s*\)\s*)+$/
const KEY: Record<string, AbilityKey> = { str: 'str', dex: 'dex', con: 'con', int: 'int', wis: 'wis', cha: 'cha' }
const ORDER: AbilityKey[] = ['str', 'dex', 'con', 'int', 'wis', 'cha']
const SMALL_WORDS = new Set(['of', 'the', 'and', 'in', 'a', 'an', 'to', 'with', 'on', 'or', 'from', 'for', 'at', 'by'])

/** Unicode minus / dashes → ASCII so numbers parse; table cell bars (`Armor Class | 15`, Word or markdown tables) become spaces. */
export const cleanStatText = (s: string) =>
  s
    .replace(/[−–—]/g, '-')
    .replace(/ /g, ' ')
    .replace(/\s*\|\s*/g, ' ')
    .replace(/\*+/g, '')
    .replace(/\s+/g, ' ')
    .trim()

const sign = (s: string) => Number(s.replace(/\s/g, ''))
const mod = (score: number) => Math.floor((score - 10) / 2)

/** "Multiattack." / "Spellcasting (Psionics)." / "Fire Breath (Recharge 5-6)." → name + rest. */
export function entryStart(line: string): { name: string; rest: string } | null {
  const m = /^([A-Z][^.:;!?]{0,70}?)\.\s+(.*)$|^([A-Z][^.:;!?]{0,70}?)\.$/.exec(line)
  if (!m) return null
  const name = (m[1] ?? m[3])!.trim()
  const bare = name.replace(/\s*\([^)]*\)\s*/g, ' ').trim()
  const words = bare.split(/\s+/)
  if (words.length === 0 || words.length > 6) return null
  if (/^\d/.test(bare)) return null
  if (!words.every((w, i) => /^[A-Z0-9]/.test(w) || (i > 0 && SMALL_WORDS.has(w.toLowerCase())))) return null
  return { name, rest: (m[2] ?? '').trim() }
}

/** The stat block's `size type, alignment` line. */
export function isSizeLine(line: string): boolean {
  return SIZE_RE.test(cleanStatText(line))
}

function parseAbilities(text: string, stats: StatBlock): boolean {
  let found = false
  // 2024: "Str 8 -1 -1" (score, modifier, save)
  for (const m of text.matchAll(/\b(Str|Dex|Con|Int|Wis|Cha)\s+(\d{1,2})\s+([+-]\s?\d{1,2})\s+([+-]\s?\d{1,2})/gi)) {
    const k = KEY[m[1]!.toLowerCase()]!
    stats.abilities[k] = Number(m[2])
    const save = sign(m[4]!)
    if (save !== mod(Number(m[2]))) stats.saves[k] = save
    found = true
  }
  if (found) return true
  // Inline 2014: "STR 8 (-1) DEX 14 (+2) …"
  for (const m of text.matchAll(/\b(STR|DEX|CON|INT|WIS|CHA)\s*(\d{1,2})\s*\(\s*[+-]?\s?\d{1,2}\s*\)/gi)) {
    stats.abilities[KEY[m[1]!.toLowerCase()]!] = Number(m[2])
    found = true
  }
  return found
}

/** Scores in a row, in STR…CHA order from `from` (a wrapped row continues where the last one stopped). Returns how many were read. */
function parseScoresRow(text: string, stats: StatBlock, from = 0): number {
  const scores = [...text.matchAll(/(\d{1,2})\s*\(\s*[+-]?\s?\d{1,2}\s*\)/g)].map((m) => Number(m[1]))
  const keys = ORDER.slice(from, from + scores.length)
  keys.forEach((k, i) => (stats.abilities[k] = scores[i]!))
  return keys.length
}

function parseSaves(text: string, stats: StatBlock) {
  for (const m of text.matchAll(/\b(Str|Dex|Con|Int|Wis|Cha)\w*\s*([+-]\s?\d{1,2})/gi)) stats.saves[KEY[m[1]!.toLowerCase().slice(0, 3)]!] = sign(m[2]!)
}

export interface ParsedStatBlock {
  name: string
  stats: StatBlock
  /** Lines used, counted from `lines[0]`. */
  length: number
}

/**
 * Parses one stat block. `lines[0]` is the creature's name; parsing stops at the first heading
 * that isn't a stat-block section (Actions, Reactions, …). Returns null without an AC and HP.
 */
export function parseStatBlock(lines: TextLine[]): ParsedStatBlock | null {
  const first = lines[0]
  if (!first) return null
  const stats = emptyStatBlock()
  stats.traits = []
  stats.legendaryCount = 3
  let name = cleanStatText(first.text)
  let i = 1
  // No name line: the caller names the creature (e.g. from the heading above it).
  if (AC_RE.test(name) || SIZE_RE.test(name)) {
    name = ''
    i = 0
  }
  let section: 'traits' | 'actions' | 'bonusActions' | 'reactions' | 'legendaryActions' | 'skip' = 'traits'
  let inHeader = true
  let hasAc = false
  let hasHp = false
  let awaitingScores = false
  let scoresRead = 0
  let current: StatEntry | null = null
  let prevText = ''

  const flush = () => {
    if (current && section !== 'skip') stats[section].push({ name: current.name, desc: current.desc.trim() })
    current = null
  }

  for (; i < lines.length; i++) {
    const raw = lines[i]!
    const text = cleanStatText(raw.text)
    // Empty lines and markdown table alignment rows ("|---|---|") carry nothing.
    if (!text || /^[-:\s]+$/.test(text)) continue
    // "STR DEX CON INT WIS CHA 22 (+6) …" on one line: the scores after the names.
    const scoreText = text.replace(/^(?:(?:STR|DEX|CON|INT|WIS|CHA)\s+)+(?=\d)/, '')
    const sec = SECTION_RE.exec(text)
    if (sec) {
      flush()
      inHeader = false
      const s = sec[1]!.toLowerCase()
      section =
        s === 'traits' ? 'traits'
        : s === 'actions' ? 'actions'
        : s === 'bonus actions' ? 'bonusActions'
        : s === 'reactions' ? 'reactions'
        : s === 'legendary actions' ? 'legendaryActions'
        : 'skip'
      prevText = text
      continue
    }
    if (raw.level > 0 && i > 0 && (hasAc || !inHeader)) {
      // A heading inside a block (a bold "STR DEX CON…" row, a field label, a trait or action name on its own
      // line) belongs to it; the next creature (a size or AC line follows) or a styled heading ends it.
      const own =
        ABILITY_HEADER_RE.test(text) || ABILITY_NAMES_RE.test(text) || SCORE_ROW_RE.test(scoreText) ||
        FIELD_RE.test(text) || AC_RE.test(text) || HP_RE.test(text)
      // A big heading (level 1–3) stays in the block only with a clear sign: the block's "Actions" still to come,
      // attack text under it, or a name written as one ("Shadow Step.", "Breath (Recharge 5-6)").
      const entry =
        raw.level <= 3
          ? continuesBlock(lines, i) || /\.$|\((?:recharge|\d+\/day|costs?)/i.test(text) || (section !== 'traits' && ATTACK_TEXT.test(cleanStatText(lines[i + 1]?.text ?? '')))
          : entryFollows(text, lines[i + 1])
      if (!own && (startsBlock(lines, i) || text.length > 60 || !entry)) break
      if (!own) {
        flush()
        inHeader = false
        current = { name: text.replace(/[.:]\s*$/, ''), desc: '' }
        prevText = text
        continue
      }
    }
    if (hasAc && hasHp && AC_RE.test(text) && !inHeader) break // a following stat block without a heading

    if (inHeader) {
      const size = SIZE_RE.exec(text)
      if (size && !hasAc) {
        stats.size = size[1]![0]!.toUpperCase() + size[1]!.slice(1).toLowerCase()
        stats.type = size[2]!.trim()
        stats.alignment = (size[3] ?? '').trim() || stats.alignment
        continue
      }
      const ac = AC_RE.exec(text)
      if (ac) {
        hasAc = true
        stats.ac = Number(ac[1])
        stats.acNote = /^\s*\(([^)]*)\)/.exec(ac[2]!)?.[1]?.trim() ?? ''
        // 2024 puts "Initiative +2 (12)" on the AC line; nothing to keep.
        continue
      }
      const hp = HP_RE.exec(text)
      if (hp) {
        hasHp = true
        stats.hp = Number(hp[1])
        stats.hpFormula = /\(([^)]*)\)/.exec(hp[2]!)?.[1]?.replace(/\s+/g, ' ').trim() ?? ''
        continue
      }
      // A row of scores, or part of one: PDFs wrap the last score ("8 (-1)") or set each under its own name.
      if (SCORE_ROW_RE.test(scoreText) && scoresRead < ORDER.length) {
        scoresRead += parseScoresRow(scoreText, stats, scoresRead)
        awaitingScores = false
        continue
      }
      if (awaitingScores) {
        if (parseAbilities(text, stats)) {
          awaitingScores = /\b(Str|Dex|Con)\b/i.test(text) && !/\b(Int|Wis|Cha)\b/i.test(text) // 2024 splits into two rows
          continue
        }
        awaitingScores = false
      }
      if (ABILITY_HEADER_RE.test(text) || ABILITY_NAMES_RE.test(text)) {
        awaitingScores = true
        continue
      }
      if (parseAbilities(text, stats)) {
        awaitingScores = /\b(Str|Dex|Con)\s+\d/i.test(text) && !/\bCha\s+\d/i.test(text)
        continue
      }
      const field = FIELD_RE.exec(text)
      if (field) {
        const key = field[1]!.toLowerCase()
        let val = field[2]!.trim()
        // A label on its own line, its value on the next (a two-column layout in a PDF or table).
        const nextText = cleanStatText(lines[i + 1]?.text ?? '')
        if (!val && nextText && lines[i + 1]!.level === 0 && !FIELD_RE.test(nextText) && !AC_RE.test(nextText) && !HP_RE.test(nextText) && !SECTION_RE.test(nextText)) {
          val = nextText
          i++
        }
        if (key === 'speed') stats.speed = val
        else if (key === 'saving throws' || key === 'saves') parseSaves(val, stats)
        else if (key === 'skills') stats.skills = val
        else if (key.includes('vulnerabilities')) stats.vulnerabilities = val
        else if (key.includes('resistances')) stats.resistances = val
        else if (key === 'damage immunities') stats.immunities = val
        else if (key === 'condition immunities') stats.conditionImmunities = val
        else if (key === 'immunities') {
          // 2024: "Poison; Poisoned" = damage; conditions
          const [dmg, cond] = val.split(';')
          stats.immunities = (dmg ?? '').trim()
          if (cond) stats.conditionImmunities = cond.trim()
        } else if (key === 'senses') stats.senses = val.replace(/;\s*/g, ', ')
        else if (key === 'languages') stats.languages = val
        else if (key === 'challenge' || key === 'cr') {
          const cr = /^(\d{1,2}\/\d|\d{1,2})/.exec(val)?.[1]
          if (cr) stats.cr = cr
          inHeader = false // traits follow the challenge line
        }
        prevText = text
        continue
      }
      if (!hasAc) continue // flavour text before the block proper
    }

    // Traits, actions…
    if (section === 'legendaryActions' && !current) {
      const count = /can take (\d+) legendary actions|Legendary Action Uses:\s*(\d+)/i.exec(text)
      if (count) stats.legendaryCount = Number(count[1] ?? count[2])
      // The explanation before the first legendary action isn't an action.
      if (count || !entryStart(text)) {
        prevText = text
        continue
      }
    }
    const start = entryStart(text)
    const prevEnded = !prevText || /[.!?:)]$/.test(prevText) || SECTION_RE.test(prevText) || inHeader
    if (start && (prevEnded || !current)) {
      flush()
      inHeader = false
      current = { name: start.name, desc: start.rest }
    } else if (current) current.desc += (current.desc ? ' ' : '') + text
    else if (!inHeader && text.length > 3 && section !== 'skip') {
      current = { name: '', desc: text }
    }
    prevText = text
  }
  flush()
  if (!hasAc || !hasHp) return null
  return { name, stats, length: i }
}

/** A trait or action name on its own line: its text follows ("Melee Weapon Attack…", "The hag can…", a DC or damage). */
const ENTRY_TEXT = /^(?:Melee|Ranged|Hit:|Strength|Dexterity|Constitution|Intelligence|Wisdom|Charisma|Each|While|If|When|As (?:a|an) (?:bonus )?action)\b|\b(?:to hit|damage|saving throw|DC \d|reach \d|range \d|\/day|recharges?|regains?|advantage|disadvantage|spell ?casting|innate)\b|^(?:The|This|It|Its|Each)\s+(?:\w+\s+){0,3}(?:can|has|is|makes|gains|regains|deals|takes|attacks|uses|casts|exhales|emits|breathes|moves|becomes|ignores|knows)\b/i
function entryFollows(name: string, next: TextLine | undefined): boolean {
  if (/\((?:recharge|\d+\/day|costs?)/i.test(name)) return true
  return !!next && next.level === 0 && ENTRY_TEXT.test(cleanStatText(next.text))
}

const ATTACK_TEXT = /^(?:Melee|Ranged)\b|\b(?:to hit|Hit:|saving throw|DC \d)/i

/**
 * True when the block's own sections ("Actions", "Reactions") come after line i, before another creature (a size or
 * AC line), a higher heading or a long heading: the heading at i is then a trait name inside the block.
 */
function continuesBlock(lines: TextLine[], i: number): boolean {
  const level = lines[i]!.level
  for (let k = i + 1; k < Math.min(lines.length, i + 40); k++) {
    const l = lines[k]!
    const t = cleanStatText(l.text)
    if (SECTION_RE.test(t)) return true
    if (AC_RE.test(t) || SIZE_RE.test(t)) return false
    if (l.level > 0 && (l.level < level || t.length > 60)) return false
  }
  return false
}

/** Lines after an AC line where HP may follow (the 2024 layout puts Initiative between them; some books add Saving Throws). */
const HP_WINDOW = 6

/** True when a stat block starts at line i: a size or AC line within the next few lines. */
function startsBlock(lines: TextLine[], i: number): boolean {
  return lines.slice(i + 1, i + 4).some((l) => {
    const t = cleanStatText(l.text)
    return SIZE_RE.test(t) || AC_RE.test(t)
  })
}

/** Index of each stat block's first line (its name) in a line list. */
export function findStatBlockStarts(lines: TextLine[]): number[] {
  const starts: number[] = []
  for (let i = 0; i < lines.length; i++) {
    if (!AC_RE.test(cleanStatText(lines[i]!.text))) continue
    // Need HP within the next few lines to be sure.
    if (!lines.slice(i + 1, i + 1 + HP_WINDOW).some((l) => HP_RE.test(cleanStatText(l.text)))) continue
    let s = i
    if (s > 0 && isSizeLine(lines[s - 1]!.text)) s--
    // The name: a heading, or a short line that isn't the end of a sentence.
    const prev = s > 0 ? lines[s - 1]! : null
    if (prev && (prev.level > 0 || (cleanStatText(prev.text).length <= 60 && !/[.!?:]$/.test(prev.text.trim())))) s--
    if (starts.length && s <= starts[starts.length - 1]!) continue
    starts.push(s)
  }
  return starts
}
