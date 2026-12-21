/**
 * Offline recognizer for homebrew rules content in documents: spells (Casting Time / Range / Components / Duration),
 * classes (a hit die line), subclasses ("(Fighter Subclass)"), species (creature type, size and speed lines) and
 * feats (a prerequisite or "Origin Feat" line) and recipes (labelled materials and work lines). Each becomes a homebrew wiki entry with structured fields; the
 * lines read into fields are left out of the page text. Pure (no DOM).
 */
import { SPELL_SCHOOLS } from '@shared/compendium'
import type { HomebrewType } from '@shared/homebrew'
import { recognizeRecipe } from './craftingImport'
import { DAMAGE_TYPES } from './lore'

export interface HomebrewGuess {
  type: Exclude<HomebrewType, 'item'>
  /** The entry's name (the section title, without words such as "Core … Traits"). */
  title: string
  fields: Record<string, string>
  /** Indexes of the lines read into fields (left out of the page text). */
  used: number[]
  reason: string
}

const ABILITIES = ['Strength', 'Dexterity', 'Constitution', 'Intelligence', 'Wisdom', 'Charisma']
const SCHOOL_RE = SPELL_SCHOOLS.join('|')
/** "Label: value", "Label. value" or "Label | value" (a table row), the label matched case-insensitively. */
const labelled = (label: string) => new RegExp(`^\\**(?:${label})\\**\\s*(?::|\\.|\\||—|–)?\\s*\\**\\s*(.+?)\\s*\\|?\\s*$`, 'i')

const SPELL_LABELS: [string, RegExp][] = [
  ['castingTime', labelled('casting time')],
  ['range', labelled('range(?:\\s*\\/\\s*area)?')],
  ['components', labelled('components?')],
  ['duration', labelled('duration')]
]
const SPELL_CLASSES = labelled('classes|class list|spell lists?')

/** "3rd-level evocation (ritual)", "Level 3 Evocation (Wizard, Sorcerer)", "Evocation cantrip", "Evocation Cantrip (Wizard)". */
function spellLevelLine(line: string): { level: string; school: string; classes: string; ritual: boolean } | null {
  const t = line.replace(/\*+/g, '').trim()
  const school = (s: string) => SPELL_SCHOOLS.find((x) => x.toLowerCase() === s.toLowerCase()) ?? s
  const ritual = /\britual\b/i.test(t)
  const paren = /\(([^)]*)\)/.exec(t)?.[1] ?? ''
  const classes = paren
    .split(/,|\band\b/)
    .map((c) => c.trim())
    .filter((c) => c && !/^ritual$/i.test(c))
    .join(', ')
  let m = new RegExp(`^(\\d)(?:st|nd|rd|th)[- ]level\\s+(${SCHOOL_RE})\\b`, 'i').exec(t)
  if (m) return { level: m[1]!, school: school(m[2]!), classes, ritual }
  m = new RegExp(`^level\\s+(\\d)\\s+(${SCHOOL_RE})\\b`, 'i').exec(t)
  if (m) return { level: m[1]!, school: school(m[2]!), classes, ritual }
  m = new RegExp(`^(${SCHOOL_RE})\\s+cantrip\\b`, 'i').exec(t)
  if (m) return { level: 'Cantrip', school: school(m[1]!), classes, ritual }
  return null
}

function recognizeSpell(lines: string[]): Omit<HomebrewGuess, 'title'> | null {
  const fields: Record<string, string> = {}
  const used: number[] = []
  const head = lines.slice(0, 10)
  let labels = 0
  head.forEach((line, i) => {
    for (const [key, re] of SPELL_LABELS) {
      const m = re.exec(line)
      if (m && !fields[key]) {
        fields[key] = m[1]!.trim()
        used.push(i)
        labels++
        return
      }
    }
    const cl = SPELL_CLASSES.exec(line)
    if (cl && !fields.classes) {
      fields.classes = cl[1]!.trim()
      used.push(i)
    }
  })
  if (labels < 3) return null
  const levelAt = head.findIndex((l) => spellLevelLine(l))
  if (levelAt >= 0) {
    const lv = spellLevelLine(head[levelAt]!)!
    fields.level = lv.level
    fields.school = lv.school
    if (lv.classes && !fields.classes) fields.classes = lv.classes
    if (lv.ritual) fields.ritual = 'yes'
    used.push(levelAt)
  }
  if (/^concentration\b/i.test(fields.duration ?? '')) fields.concentration = 'yes'
  if (/\britual\b/i.test(fields.castingTime ?? '')) fields.ritual = 'yes'
  const body = lines.filter((_, i) => !used.includes(i)).join(' ')
  const damage = [...new Set([...body.matchAll(new RegExp(`\\b(${DAMAGE_TYPES.join('|')})\\s+damage\\b`, 'gi'))].map((m) => m[1]!.toLowerCase()))]
  if (damage.length) fields.damage = damage.join(', ')
  const save = new RegExp(`\\b(${ABILITIES.join('|')})\\s+saving throw`, 'i').exec(body)
  if (save) fields.save = save[1]!
  return { type: 'spell', fields, used, reason: `${labels} spell lines (casting time, range, components, duration)` }
}

function recognizeClass(lines: string[]): Omit<HomebrewGuess, 'title'> | null {
  const head = lines.slice(0, 16)
  const hitAt = head.findIndex((l) => /^\**hit (?:point )?(?:die|dice)\**\s*(?::|\.|\|)?\s*\**\s*(?:1)?d\d{1,2}\b/i.test(l))
  if (hitAt < 0) return null
  const fields: Record<string, string> = { hitDie: `d${/d(\d{1,2})/i.exec(head[hitAt]!)![1]!}` }
  const used = [hitAt]
  const read: [string, RegExp][] = [
    ['primaryAbility', labelled('primary abilit(?:y|ies)')],
    ['saves', labelled('saving throws?(?: proficienc(?:y|ies))?')],
    ['armor', labelled('armou?r(?: training| proficienc(?:y|ies))?')],
    ['weapons', labelled('weapons?(?: proficienc(?:y|ies))?')],
    ['skills', labelled('skills?(?: proficienc(?:y|ies))?')],
    ['spellAbility', labelled('spellcasting ability')]
  ]
  head.forEach((line, i) => {
    if (i === hitAt) return
    for (const [key, re] of read) {
      const m = re.exec(line)
      if (m && !fields[key]) {
        fields[key] = m[1]!.replace(/^:\s*/, '').trim()
        used.push(i)
        return
      }
    }
  })
  const text = lines.join(' ')
  const caster = /\b(full|half|third)[- ]casters?\b|\bpact magic\b/i.exec(text)
  if (caster) fields.caster = caster[1] ? `${caster[1][0]!.toUpperCase()}${caster[1].slice(1).toLowerCase()} caster` : 'Pact magic'
  return { type: 'class', fields, used, reason: 'hit die line' }
}

function recognizeSubclass(title: string, lines: string[]): Omit<HomebrewGuess, 'title'> | null {
  const head = [title, ...lines.slice(0, 3)]
  for (let i = 0; i < head.length; i++) {
    const m = /\b(?:[Ll]evel\s+(\d{1,2})\s+)?([A-Z][A-Za-z'-]+(?: [A-Z][A-Za-z'-]+)?)\s+[Ss]ubclass\b/.exec(head[i]!.replace(/\*+/g, ''))
    if (!m) continue
    const fields: Record<string, string> = { className: m[2]! }
    if (m[1]) fields.gainedAt = m[1]
    const caster = /\b(full|half|third)[- ]casters?\b|\bpact magic\b/i.exec(lines.join(' '))
    if (caster) fields.caster = caster[1] ? `${caster[1][0]!.toUpperCase()}${caster[1].slice(1).toLowerCase()} caster` : 'Pact magic'
    return { type: 'subclass', fields, used: i > 0 && head[i]!.replace(/\*+/g, '').trim().length <= m[0].length + 4 ? [i - 1] : [], reason: `“${m[2]} subclass”` }
  }
  return null
}

function recognizeSpecies(lines: string[]): Omit<HomebrewGuess, 'title'> | null {
  const head = lines.slice(0, 12)
  if (head.some((l) => /^\**(armor class|hit points|challenge)\b/i.test(l))) return null
  const read: [string, RegExp][] = [
    ['creatureType', labelled('creature type')],
    ['size', labelled('size')],
    ['speed', labelled('speed')],
    ['languages', labelled('languages')],
    ['abilityScores', labelled('ability score (?:increases?|adjustments?)')],
    ['darkvision', labelled('darkvision')]
  ]
  const fields: Record<string, string> = {}
  const used: number[] = []
  head.forEach((line, i) => {
    for (const [key, re] of read) {
      const m = re.exec(line)
      if (m && !fields[key]) {
        fields[key] = m[1]!.trim()
        used.push(i)
        return
      }
    }
  })
  const core = ['creatureType', 'size', 'speed'].filter((k) => fields[k]).length
  if (core < 2 || (!fields.creatureType && !/\b(species|race|ancestry|lineage|heritage)\b/i.test(lines.join(' ')))) return null
  if (fields.darkvision) fields.darkvision = /(\d+)\s*(?:ft|feet)/i.exec(fields.darkvision)?.[1] ? `${/(\d+)\s*(?:ft|feet)/i.exec(fields.darkvision)![1]} ft.` : fields.darkvision
  else {
    const dv = /\bdarkvision\b[^.]{0,60}?(\d+)\s*(?:ft|feet)/i.exec(lines.join(' '))
    if (dv) fields.darkvision = `${dv[1]} ft.`
  }
  return { type: 'species', fields, used, reason: 'creature type, size and speed lines' }
}

function recognizeFeat(lines: string[]): Omit<HomebrewGuess, 'title'> | null {
  const head = lines.slice(0, 3)
  const fields: Record<string, string> = {}
  const used: number[] = []
  head.forEach((line, i) => {
    const t = line.replace(/\*+/g, '').trim()
    const cat = /^(origin|general|fighting style|epic boon)\s+feat\b(?:\s*\((?:prerequisite[s]?\s*:\s*)?([^)]*)\))?/i.exec(t)
    if (cat && !fields.category) {
      fields.category = cat[1]!.replace(/\b\w/g, (c) => c.toUpperCase())
      if (cat[2]) fields.prerequisite = cat[2].trim()
      used.push(i)
      return
    }
    const pre = /^prerequisites?\s*[:.]\s*(.+)$/i.exec(t)
    if (pre && !fields.prerequisite) {
      fields.prerequisite = pre[1]!.trim()
      used.push(i)
    }
  })
  // A bare prerequisite line also opens quests and rituals: it counts only when the text reads like a feat.
  if (!used.length || (!fields.category && !/\bfeat\b|\byou gain\b/i.test(lines.join(' ')))) return null
  if (/\brepeatable\b/i.test(lines.join(' '))) fields.repeatable = 'yes'
  return { type: 'feat', fields, used, reason: fields.category ? `${fields.category} feat line` : 'prerequisite line' }
}

/** Homebrew rules content in a document section, or null. Spells first: their lines are the most specific. */
export function recognizeHomebrew(title: string, lines: string[]): HomebrewGuess | null {
  const clean = lines.map((l) => l.trim()).filter(Boolean)
  const recipe = (): Omit<HomebrewGuess, 'title'> | null => {
    const r = recognizeRecipe(clean)
    return r && { type: 'recipe', ...r }
  }
  const hit = recognizeSpell(clean) ?? recognizeClass(clean) ?? recipe() ?? recognizeSpecies(clean) ?? recognizeFeat(clean) ?? recognizeSubclass(title, clean)
  if (!hit) return null
  let name = title.replace(/\s+/g, ' ').trim()
  if (hit.type === 'class') name = name.replace(/^core\s+/i, '').replace(/\s+(?:class\s+)?traits$/i, '').trim()
  if (hit.type === 'subclass') name = name.replace(/\s*\(([^)]*\bsubclass)\)\s*$/i, '').replace(/:\s*[A-Z][\w'-]*(?: [A-Z][\w'-]*)?\s+subclass$/i, '').trim()
  if (hit.type === 'feat') name = name.replace(/\s*\(feat\)\s*$/i, '').trim()
  if (hit.type === 'recipe') name = name.replace(/\s*\((?:recipe|schematic|formula|pattern)\)\s*$/i, '').replace(/^(?:recipe|schematic|formula|pattern)\s*[:—–-]\s*/i, '').trim()
  return { ...hit, title: name || title }
}
