/**
 * Offline document analysis: turns extracted PDF/DOCX text into an import bundle by
 *   1. finding printed stat blocks (very reliable),
 *   2. splitting the rest into sections by headings, and
 *   3. guessing each section's kind (NPC, quest, location, faction, shop, magic item, random
 *      table, lore) from keywords and structure.
 * Guesses are reviewed by the DM before anything is imported.
 */
import { emptyRoleplay, type Roleplay } from '@shared/domain'
import {
  emptyBundle,
  type BundleCreature,
  type BundleEncounter,
  type BundleEncounterGroup,
  type BundleQuest,
  type BundleTable,
  type BundleWikiPage,
  type DocBlock,
  type ImportBundle,
  nameVariants
} from '@shared/importBundle'
import type { StatBlock } from '@shared/statblock'
import { recognizeHomebrew, type HomebrewGuess } from './homebrewImport'
import { cleanStatText, findStatBlockStarts, parseStatBlock, type TextLine } from './statblockText'
import { houseRulesFromBlocks, splitHouseRuleSections } from './rulesImport'
import { parseTableText } from './tables'

interface Line extends TextLine {
  block: number
}

interface Section {
  title: string
  level: number
  /** Titles of the enclosing headings, outermost first. */
  path: string[]
  lines: Line[]
}

export type GuessKind = 'location' | 'faction' | 'lore' | 'shop' | 'item' | 'spell' | 'class' | 'subclass' | 'species' | 'feat' | 'npc' | 'monster' | 'quest' | 'table' | 'encounter' | 'houseRule'

export interface AnalysisNote {
  /** Bundle entry name this note is about. */
  name: string
  kind: GuessKind
  /** How sure the analyzer is: shown as a hint in the review screen. */
  confidence: 'high' | 'medium' | 'low'
  reason: string
}

export interface AnalysisResult {
  bundle: ImportBundle
  notes: AnalysisNote[]
}

/* ------------------------------- helpers ------------------------------- */

const LIST_LINE = /^\s*(?:[-•▪◦*]|\d{1,3}[.)])\s+/
const RANGE_LINE = /^\s*(\d{1,3})(?:\s*[-–—]\s*(\d{1,3}))?\s*(?:[.:)|]|\s)\s*\S/

/** Joins a section's lines into light markdown: paragraphs from blocks, list lines kept. */
function toMarkdown(lines: Line[]): string {
  const paras: string[] = []
  let cur: string[] = []
  let block = -1
  const flush = () => {
    if (cur.length) paras.push(cur.join(' ').replace(/\s+/g, ' ').trim())
    cur = []
  }
  for (const l of lines) {
    const t = l.text.trim()
    if (!t) continue
    if (l.block !== block || LIST_LINE.test(t)) {
      flush()
      block = l.block
    }
    // Characters that would read as markdown structure at the start of a paragraph are dropped.
    cur.push(cur.length ? t : t.replace(/^[#>]+\s*/, '').replace(/^[•▪◦]\s*/, '- '))
  }
  flush()
  return paras.join('\n\n')
}

const firstSentences = (text: string, max = 220) => {
  const flat = text.replace(/\s+/g, ' ').trim()
  const m = /^(.{20,}?[.!?])(\s|$)/.exec(flat)
  const s = m ? m[1]! : flat
  return s.length > max ? s.slice(0, max - 1).trimEnd() + '…' : s
}

const words = (s: string) => s.toLowerCase()

/* ---------------------------- classification ---------------------------- */

const ROLEPLAY_LABELS: [RegExp, keyof Roleplay][] = [
  [/^(?:appearance|description|looks)$/i, 'appearance'],
  [/^(?:personality(?: traits?)?|traits?|demeanor)$/i, 'personality'],
  [/^(?:voice|mannerisms?|roleplaying|speech)$/i, 'voice'],
  [/^ideals?$/i, 'ideals'],
  [/^bonds?$/i, 'bonds'],
  [/^flaws?$/i, 'flaws'],
  [/^(?:motivations?|goals?|wants|desires?)$/i, 'motivation'],
  [/^(?:secrets?|dm notes?)$/i, 'secrets'],
  [/^(?:occupation|role|profession)$/i, 'role'],
  [/^(?:race|species|ancestry)$/i, 'species']
]
const SPECIES = /\b(human|elf|elven|half-elf|dwarf|dwarven|halfling|gnome|half-orc|orc|tiefling|dragonborn|goliath|aasimar|goblin|hobgoblin|bugbear|kobold|tabaxi|firbolg|genasi|lizardfolk|kenku|triton|drow)\b/i
const PERSON = /\b(innkeeper|merchant|priest(?:ess)?|wizard|mage|sorcerer|warlock|cleric|paladin|ranger|rogue|fighter|bard|druid|monk|barbarian|noble(?:man|woman)?|lord|lady|king|queen|prince(?:ss)?|captain|guard|soldier|knight|blacksmith|smith|farmer|thief|bandit|mayor|townmaster|sheriff|sage|scholar|hermit|shopkeeper|bartender|owner|leader|chief(?:tain)?|commander|apprentice|acolyte|old (?:man|woman)|young (?:man|woman)|man|woman|boy|girl|child)\b/i

const QUEST_TITLE = /\b(quest|mission|task|job|bounty|hook|errand|contract|rescue|retrieve|recover|investigate|escort|deliver|hunt)\b/i
const QUEST_BODY = /\b(rewards?|objectives?|quest giver|offers? (?:the )?(?:party|characters|adventurers|heroes|players)|asks? (?:the )?(?:party|characters|adventurers|heroes|players)|hires? (?:the )?(?:party|characters|adventurers)|in exchange for|will pay|promises? (?:a )?reward)\b/i
const LOCATION_TITLE = /\b(town|village|city|hamlet|keep|castle|fort(?:ress)?|tower|cave(?:rn)?s?|dungeon|temple|shrine|inn|tavern|forest|woods?|ruins?|room|chamber|hall|mine|crypt|tomb|lair|camp|manor|estate|harbor|port|district|road|bridge|swamp|marsh|mountains?|hills?|valley|island|lake|river|well|gate|library|sewers?|catacombs?|outpost|hideout|grotto|vault|sanctum|barracks|courtyard|garden|stable|hut|cottage|house|farm|graveyard|cemetery|market|square|plaza|wilderness|desert|tundra|jungle)\b/i
const AREA_KEY = /^(?:[A-Z]{0,2}\d{1,3}[a-z]?[.:)]\s|area\s+\d)/i
const FACTION_TITLE = /\b(faction|guild|order|cult|company|clan|brotherhood|sisterhood|society|alliance|league|circle|syndicate|gang|band|council|church|house|tribe|harpers|zhentarim|lords'? alliance|emerald enclave)\b/i
const SHOP_TITLE = /\b(shop|store|smithy|emporium|market|trading post|outfitter|apothecary|alchemist|general store|provisioner|armory|armourer|weaponsmith|bookshop|jeweler)\b/i
const ITEM_LINE = /^(armor|potion|ring|rod|scroll|staff|wand|weapon|wondrous item)\b[^.\n]{0,80}?\b(common|uncommon|rare|very rare|legendary|artifact)\b(.*)$/i
const LORE_TITLE = /\b(history|legend|lore|religion|gods?|pantheon|calendar|prophecy|myth|background|culture|timeline|chronicle)\b/i

function locationKind(title: string): string {
  const t = words(title)
  const pairs: [RegExp, string][] = [
    [/\bcity\b/, 'City'], [/\btown\b/, 'Town'], [/\b(village|hamlet)\b/, 'Village'],
    [/\b(dungeon|cave|cavern|crypt|tomb|lair|mine|catacomb|sewer|vault)/, 'Dungeon'],
    [/\b(forest|woods?|swamp|marsh|mountains?|hills?|valley|desert|tundra|jungle|wilderness|road|island|lake|river)\b/, 'Wilderness'],
    [/\b(inn|tavern|manor|house|temple|shrine|tower|keep|castle|fort|library|barracks|hut|cottage|farm|shop|store)\b/, 'Building'],
    [/\b(region|kingdom|realm|coast|lands?)\b/, 'Region']
  ]
  return pairs.find(([re]) => re.test(t))?.[1] ?? ''
}

interface Classified {
  kind: GuessKind
  /** Homebrew rules content (spell, class, subclass, species, feat) with its fields. */
  homebrew?: HomebrewGuess
  confidence: AnalysisNote['confidence']
  reason: string
}

function classify(sec: Section, body: string): Classified {
  const title = sec.title
  const head = body.slice(0, 900)
  const lines = sec.lines.map((l) => l.text.trim()).filter(Boolean)

  // Homebrew rules content first: a class's level table or a spell's numbered list isn't a random table.
  const homebrew = recognizeHomebrew(title, lines)
  if (homebrew) return { kind: homebrew.type, confidence: homebrew.type === 'spell' || homebrew.type === 'class' ? 'high' : 'medium', reason: homebrew.reason, homebrew }

  const ranged = lines.filter((l) => RANGE_LINE.test(l))
  const dieHint = /\bd\d{1,3}\b/i.test(title + ' ' + lines.slice(0, 2).join(' '))
  const hasSpans = ranged.some((l) => /^\s*\d{1,3}\s*[-–—]\s*\d{1,3}\b/.test(l))
  // A plain "1. 2. 3." list is usually steps or an ordered list, so without a die size or "1-2" spans it must
  // make up nearly the whole section, under a title that doesn't read like a quest.
  const plainList = /^\s*0?1\b/.test(ranged[0] ?? '') && ranged.length >= lines.length * 0.8 && !QUEST_TITLE.test(title)
  if (ranged.length >= 3 && ranged.length >= lines.length * 0.5 && (dieHint || hasSpans || plainList))
    return { kind: 'table', confidence: dieHint || hasSpans ? 'high' : 'medium', reason: `${ranged.length} numbered rows` }
  if (lines[0] && ITEM_LINE.test(cleanStatText(lines[0]))) return { kind: 'item', confidence: 'high', reason: 'item type and rarity line' }

  const scores: Record<string, number> = { npc: 0, quest: 0, location: 0, faction: 0, shop: 0, lore: 0 }
  const why: Record<string, string[]> = { npc: [], quest: [], location: [], faction: [], shop: [], lore: [] }
  const hit = (k: string, n: number, r: string) => {
    scores[k]! += n
    why[k]!.push(r)
  }

  const labels = lines.filter((l) => /^([A-Z][a-z]+(?: [A-Za-z]+)?)[.:]\s/.test(l) && ROLEPLAY_LABELS.some(([re]) => re.test(/^([^.:]+)/.exec(l)![1]!.trim())))
  if (labels.length >= 2) hit('npc', 4, 'roleplay notes (personality, ideals…)')
  const name = title.replace(/\s*\(.*\)\s*$/, '').trim()
  const nameWords = name.split(/\s+/)
  if (new RegExp(`^${escapeRe(nameWords[0] ?? '')}\\b[^.]{0,80}\\b(?:is|was)\\s+(?:a|an|the)\\b`, 'i').test(head) && (SPECIES.test(head.slice(0, 300)) || PERSON.test(head.slice(0, 300))))
    hit('npc', 3, 'introduced as a person')
  if (/\(([^)]{2,40})\)\s*$/.test(title) && PERSON.test(title)) hit('npc', 2, 'role in the title')
  if (nameWords.length <= 4 && nameWords.every((w) => /^[A-Z]/.test(w)) && /\b(he|she|they|his|her|their)\b/i.test(head.slice(0, 400)) && !LOCATION_TITLE.test(title)) hit('npc', 1, 'a name, described with pronouns')

  if (QUEST_TITLE.test(title)) hit('quest', 3, 'quest word in the title')
  const questHits = head.match(new RegExp(QUEST_BODY.source, 'gi'))?.length ?? 0
  if (questHits) hit('quest', Math.min(3, questHits + 1), 'reward / objective wording')

  if (AREA_KEY.test(title)) hit('location', 4, 'numbered map area')
  if (LOCATION_TITLE.test(title)) hit('location', 3, 'place word in the title')
  if (/\b(population|located|lies|stands|entrance|walls|doors?|ceiling|corridor|north|south|east|west)\b/i.test(head)) hit('location', 1, 'describes a place')

  if (FACTION_TITLE.test(title)) hit('faction', 3, 'faction word in the title')
  if (/\b(members?|leader|headquarters|recruits?)\b/i.test(head)) hit('faction', 1, 'members / leadership')

  if (SHOP_TITLE.test(title)) hit('shop', 4, 'shop word in the title')
  const priced = lines.filter((l) => /\b\d[\d,]*\s*(gp|sp|cp|pp)\b/.test(l)).length
  if (priced >= 3) hit('shop', 2, `${priced} priced lines`)

  if (LORE_TITLE.test(title)) hit('lore', 3, 'history / legend wording')

  const [best, score] = Object.entries(scores).sort((a, b) => b[1] - a[1])[0]!
  if (score === 0) return { kind: 'lore', confidence: 'low', reason: 'no strong signals; kept as lore' }
  return { kind: best as GuessKind, confidence: score >= 4 ? 'high' : score >= 2 ? 'medium' : 'low', reason: why[best]!.join(', ') }
}

function escapeRe(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

/* ------------------------------ extraction ------------------------------ */

function extractRoleplay(sec: Section): { roleplay: Roleplay; rest: Line[] } {
  const rp = emptyRoleplay()
  const rest: Line[] = []
  for (const l of sec.lines) {
    const m = /^([A-Z][A-Za-z]+(?: [A-Za-z]+)?)[.:]\s+(.+)$/.exec(l.text.trim())
    const label = m ? ROLEPLAY_LABELS.find(([re]) => re.test(m[1]!.trim())) : undefined
    if (m && label) rp[label[1] as Exclude<keyof Roleplay, 'status'>] = m[2]!.trim()
    else rest.push(l)
  }
  const role = /\(([^)]{2,60})\)\s*$/.exec(sec.title)?.[1]
  if (role && !rp.role) rp.role = role
  const head = rest.slice(0, 3).map((l) => l.text).join(' ')
  const species = SPECIES.exec(head)?.[1]
  if (species && !rp.species) rp.species = species[0]!.toUpperCase() + species.slice(1).toLowerCase()
  if (/\b(is dead|was killed|died)\b/i.test(head)) rp.status = 'dead'
  return { roleplay: rp, rest }
}

/** "Quest: The Drowned Bell" → "The Drowned Bell". */
export function questTitle(title: string): string {
  const t = title.replace(AREA_KEY, '').trim() || title
  return t.replace(/^(?:side\s+|main\s+)?(?:quest|mission|job|bounty|adventure\s+hook|hook|task)\s*\d*\s*[:–—-]\s*/i, '').trim() || t
}

function extractQuest(sec: Section, body: string, npcNames: string[]): BundleQuest {
  const stages = sec.lines
    .map((l) => l.text.trim())
    .filter((t) => LIST_LINE.test(t) && t.length < 300)
    .map((t) => ({ text: t.replace(LIST_LINE, '').trim(), hidden: false }))
    .slice(0, 20)
  const rewards = /\brewards?\s*[:.]\s*([^\n]+)/i.exec(body)?.[1]?.trim() ?? ''
  const xp = /\b(\d[\d,]{1,6})\s*XP\b/i.exec(body)?.[1]
  const giver =
    npcNames
      .map((n) => ({ n, i: body.indexOf(n) }))
      .filter((x) => x.i >= 0)
      .sort((a, b) => a.i - b.i)[0]?.n ?? null
  return {
    title: questTitle(sec.title),
    status: 'rumor',
    summary: firstSentences(body),
    giver,
    stages,
    rewards: rewards.slice(0, 300),
    xp: xp ? Number(xp.replace(/,/g, '')) : null,
    notes: body,
    playerVisible: false
  }
}

function extractTable(sec: Section): BundleTable | null {
  const parsed = parseTableText(sec.lines.map((l) => l.text).join('\n'))
  if (parsed.entries.length < 2) return null
  const dieInTitle = /\b(\d*d\d{1,3})\b/i.exec(sec.title)?.[1]?.toLowerCase()
  return {
    name: sec.title.replace(/\s*\(?\b\d*d\d{1,3}\b\)?\s*/i, ' ').trim() || sec.title,
    dice: parsed.dice || (dieInTitle ? (dieInTitle.startsWith('d') ? `1${dieInTitle}` : dieInTitle) : ''),
    folder: sec.path[sec.path.length - 1] ?? '',
    description: '',
    entries: parsed.entries.map((e) => ({ text: e.text, weight: e.weight }))
  }
}

/** Adds `[[Name]]` around the first mention of each known entity in a text. */
export function autoLink(text: string, names: string[], self: string): string {
  let out = text
  const sorted = [...new Set(names)].filter((n) => n.length >= 4 && n.toLowerCase() !== self.toLowerCase()).sort((a, b) => b.length - a.length)
  for (const n of sorted) {
    if (out.includes(`[[${n}]]`)) continue
    const re = new RegExp(`(^|[^\\w\\[])(${escapeRe(n)})(?![\\w\\]])`)
    out = out.replace(re, (_m, pre: string, name: string) => `${pre}[[${name}]]`)
  }
  return out
}

/* -------------------------------- analyze -------------------------------- */

/** Analyzes extracted document text into a bundle plus per-entry hints for the review screen. */
/** A creature the analyzer can recognise in encounter text (world NPCs & monsters, SRD monsters). */
export interface KnownCreature {
  name: string
  stats: StatBlock | null
}

export interface AnalyzeOptions {
  /** Creatures to look for in encounter text besides the document's own stat blocks. */
  creatures?: KnownCreature[]
}

const COUNT_WORDS: Record<string, number> = {
  a: 1, an: 1, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10,
  eleven: 11, twelve: 12, 'a pair of': 2, 'a dozen': 12, 'a band of': 0, 'a group of': 0, 'a pack of': 0
}
const COMBAT_WORDS = /\b(attack|attacks|ambush|ambushes|hostile|fight|fights|guard|guards|guarding|lair|lurk|lurks|lurking|hide|hides|hiding|wait|waits|waiting|encounter|combat|patrol|patrols|initiative|surprise|charge|charges)\b/i

/** Plural spellings of a creature name ("wolf" → "wolves", "goblin" → "goblins"). */
export function pluralForms(name: string): string[] {
  const n = name.toLowerCase()
  const out = new Set([n])
  if (/man$/.test(n)) out.add(n.slice(0, -3) + 'men')
  if (/(f|fe)$/.test(n)) out.add(n.replace(/(f|fe)$/, 'ves'))
  if (/[^aeiou]y$/.test(n)) out.add(n.slice(0, -1) + 'ies')
  if (/(s|x|z|ch|sh)$/.test(n)) out.add(n + 'es')
  else out.add(n + 's')
  return [...out]
}

/**
 * Finds encounters in a section's text: counted creatures such as "4 goblins and a bugbear".
 * A section qualifies when it names at least two of some creature, or mentions a creature next
 * to a combat word (attack, ambush, guard, lair…). Counts are the most mentioned at once, not a sum.
 */
export function findEncounterGroups(text: string, creatures: KnownCreature[]): BundleEncounterGroup[] {
  if (!creatures.length) return []
  const byForm = new Map<string, KnownCreature>()
  for (const c of creatures) for (const f of pluralForms(c.name)) if (!byForm.has(f)) byForm.set(f, c)
  const forms = [...byForm.keys()].sort((a, b) => b.length - a.length).map(escapeRe)
  const counts = Object.keys(COUNT_WORDS).sort((a, b) => b.length - a.length).map(escapeRe)
  const re = new RegExp(`\\b(\\d{1,2}|${counts.join('|')})\\s+(?:(${forms.join('|')})|[a-z-]+\\s+(${forms.join('|')}))\\b`, 'gi')
  const found = new Map<KnownCreature, number>()
  let qualifies = false
  for (const sentence of text.replace(/\s+/g, ' ').split(/(?<=[.!?;])\s+/)) {
    const hits: [KnownCreature, number][] = []
    for (const m of sentence.matchAll(re)) {
      const word = m[1]!.toLowerCase()
      const form = (m[2] ?? m[3])!.toLowerCase()
      const c = byForm.get(form)
      if (!c) continue
      const plural = form !== c.name.toLowerCase()
      let n = /^\d+$/.test(word) ? Number(word) : (COUNT_WORDS[word] ?? 1)
      if (n === 0) n = plural ? 2 : 1
      // "a goblins" / "4 goblin" don't happen in prose; trust the number.
      if (n < 1 || n > 50) continue
      hits.push([c, n])
    }
    if (!hits.length) continue
    if (hits.some(([, n]) => n >= 2) || COMBAT_WORDS.test(sentence)) qualifies = true
    for (const [c, n] of hits) found.set(c, Math.max(found.get(c) ?? 0, n))
  }
  if (!qualifies) return []
  return [...found].map(([c, count]) => ({ name: c.name, count, stats: c.stats }))
}

/**
 * SRD 3.5 names a creature by its variant ("Goblin, 1st-Level Warrior"): the part before the comma
 * also finds it ("4 goblins") when no other monster has that name or shares it.
 */
export function withShortNames(list: KnownCreature[]): KnownCreature[] {
  const names = new Set(list.map((m) => m.name.toLowerCase()))
  const byShort = new Map<string, KnownCreature[]>()
  for (const m of list) {
    const short = m.name.split(',')[0]!.trim()
    if (short === m.name || names.has(short.toLowerCase())) continue
    byShort.set(short.toLowerCase(), [...(byShort.get(short.toLowerCase()) ?? []), m])
  }
  const extra = [...byShort.values()].filter((ms) => ms.length === 1).map(([m]) => ({ name: m!.name.split(',')[0]!.trim(), stats: m!.stats }))
  return [...list, ...extra]
}

/**
 * Gives encounter groups that name a known creature (e.g. an SRD monster) its stat block, unless
 * the bundle has a creature of that name (Main links those). Returns a new bundle.
 */
export function fillEncounterStats(bundle: ImportBundle, creatures: KnownCreature[]): ImportBundle {
  if (!bundle.encounters.length) return bundle
  const lower = (x: string) => x.trim().toLowerCase()
  const own = new Set(bundle.creatures.map((c) => lower(c.name)))
  const byName = new Map(creatures.filter((c) => c.stats).map((c) => [lower(c.name), c] as const))
  return {
    ...bundle,
    encounters: bundle.encounters.map((e) => ({
      ...e,
      creatures: e.creatures.map((g) => {
        const variants = nameVariants(g.name).map(lower)
        if (g.stats || variants.some((v) => own.has(v))) return g
        const hit = variants.map((v) => byName.get(v)).find(Boolean)
        return hit ? { ...g, stats: hit.stats } : g
      })
    }))
  }
}

/**
 * Turns document blocks into a bundle. A rules document (see `houseRulesFromBlocks`) becomes house
 * rules only, with their settings read from the text; a "House Rules" section inside another
 * document is read the same way and left out of the pages.
 */
export function analyzeDocument(blocks: DocBlock[], name = '', opts: AnalyzeOptions = {}): AnalysisResult {
  const asRules = houseRulesFromBlocks(blocks, { fileName: name })
  if (asRules.isRulesDocument) {
    const bundle = emptyBundle(name)
    bundle.houseRules = asRules.rules
    return { bundle, notes: asRules.notes.map((n) => ({ ...n, kind: 'houseRule' as const })) }
  }
  const { sections, rest } = splitHouseRuleSections(blocks)
  const result = analyzeContent(sections.length ? rest : blocks, name, opts)
  for (const section of sections) {
    const found = houseRulesFromBlocks(section)
    result.bundle.houseRules.push(...found.rules)
    result.notes.push(...found.notes.map((n) => ({ ...n, kind: 'houseRule' as const })))
  }
  return result
}

function analyzeContent(blocks: DocBlock[], name: string, opts: AnalyzeOptions): AnalysisResult {
  const bundle = emptyBundle(name)
  const notes: AnalysisNote[] = []

  const lines: Line[] = blocks.flatMap((b, block) =>
    b.text
      .split('\n')
      .map((t) => t.trim())
      .filter(Boolean)
      .map((text) => ({ text, level: b.level, block }))
  )

  // 1. Stat blocks.
  const used = new Set<number>()
  const statBlocks: { name: string; stats: StatBlock; start: number }[] = []
  for (const start of findStatBlockStarts(lines)) {
    if (used.has(start)) continue
    const parsed = parseStatBlock(lines.slice(start))
    if (!parsed) continue
    for (let k = start; k < start + Math.max(1, parsed.length); k++) used.add(k)
    let nm = parsed.name
    if (!nm) {
      // Unnamed block: take the nearest heading above it.
      for (let k = start - 1; k >= 0 && !nm; k--) if (lines[k]!.level > 0) nm = lines[k]!.text
    }
    statBlocks.push({ name: (nm || 'Unnamed creature').replace(/\s+/g, ' ').trim(), stats: parsed.stats, start })
  }

  // 2. Sections from the remaining lines.
  const sections: Section[] = []
  const stack: { title: string; level: number }[] = []
  let cur: Section | null = null
  lines.forEach((l, idx) => {
    if (used.has(idx)) return
    if (l.level > 0) {
      // Consecutive heading lines of one block form one title.
      if (cur && cur.lines.length === 0 && cur.level === l.level && lines[idx - 1]?.block === l.block) {
        cur.title = `${cur.title} ${l.text}`.trim()
        stack[stack.length - 1]!.title = cur.title
        return
      }
      while (stack.length && stack[stack.length - 1]!.level >= l.level) stack.pop()
      cur = { title: l.text, level: l.level, path: stack.map((s) => s.title), lines: [] }
      stack.push({ title: l.text, level: l.level })
      sections.push(cur)
    } else {
      if (!cur) {
        cur = { title: name || 'Introduction', level: 0, path: [], lines: [] }
        sections.push(cur)
      }
      cur.lines.push(l)
    }
  })

  // 3. Creatures from stat blocks; a section with the same title supplies their description.
  const key = (s: string) => s.trim().toLowerCase()
  const sectionByTitle = new Map(sections.map((s) => [key(s.title.replace(/\s*\(.*\)\s*$/, '')), s]))
  const consumedSections = new Set<Section>()
  for (const sb of statBlocks) {
    if (bundle.creatures.some((c) => key(c.name) === key(sb.name))) continue
    const sec = sectionByTitle.get(key(sb.name))
    let roleplay = emptyRoleplay()
    let notesText = ''
    if (sec) {
      consumedSections.add(sec)
      const rp = extractRoleplay(sec)
      roleplay = rp.roleplay
      notesText = toMarkdown(rp.rest)
    }
    const isNpc = Object.entries(roleplay).some(([k, v]) => k !== 'status' && v)
    bundle.creatures.push({ name: sb.name, kind: isNpc ? 'npc' : 'monster', roleplay, stats: sb.stats, notes: notesText, tags: [] })
    notes.push({ name: sb.name, kind: isNpc ? 'npc' : 'monster', confidence: 'high', reason: `stat block (CR ${sb.stats.cr}, AC ${sb.stats.ac}, HP ${sb.stats.hp})` })
  }

  // 4. Classify the remaining sections.
  const classified = sections
    .filter((s) => !consumedSections.has(s))
    .map((s) => ({ sec: s, body: toMarkdown(s.lines) }))
    .filter(({ body }) => body.length >= 40)
    .map((x) => ({ ...x, c: classify(x.sec, x.body) }))

  const npcNames = [...bundle.creatures.map((c) => c.name), ...classified.filter((x) => x.c.kind === 'npc').map((x) => x.sec.title.replace(/\s*\(.*\)\s*$/, '').trim())]
  const locationTitles = new Set(classified.filter((x) => x.c.kind === 'location').map((x) => key(x.sec.title)))

  for (const { sec, body, c } of classified) {
    const title = sec.title.replace(/\s+/g, ' ').trim()
    if (c.kind === 'npc') {
      const rp = extractRoleplay(sec)
      const nm = title.replace(/\s*\(.*\)\s*$/, '').trim()
      bundle.creatures.push({ name: nm, kind: 'npc', roleplay: rp.roleplay, stats: null, notes: toMarkdown(rp.rest), tags: [] })
      notes.push({ name: nm, kind: 'npc', confidence: c.confidence, reason: c.reason })
    } else if (c.kind === 'quest') {
      const q = extractQuest(sec, body, npcNames)
      bundle.quests.push(q)
      notes.push({ name: q.title, kind: 'quest', confidence: c.confidence, reason: c.reason })
    } else if (c.kind === 'table') {
      const t = extractTable(sec)
      if (t && !bundle.tables.some((x) => key(x.name) === key(t.name))) {
        bundle.tables.push(t)
        notes.push({ name: t.name, kind: 'table', confidence: c.confidence, reason: `${t.entries.length} entries` })
      }
    } else {
      const page: BundleWikiPage = { title, type: c.kind === 'item' ? 'item' : (c.kind as BundleWikiPage['type']), parent: null, fields: {}, tags: [], content: body, inventory: [] }
      if (c.homebrew) {
        const used = new Set(c.homebrew.used)
        page.title = c.homebrew.title
        page.fields = c.homebrew.fields
        page.content = toMarkdown(sec.lines.filter((_, i) => !used.has(i)))
      } else if (c.kind === 'item') {
        const m = ITEM_LINE.exec(cleanStatText(sec.lines[0]!.text))!
        const type = m[1]!.toLowerCase()
        page.fields = {
          itemType: type === 'wondrous item' ? 'Wondrous Item' : type[0]!.toUpperCase() + type.slice(1),
          rarity: m[2]!.replace(/\b\w/g, (ch) => ch.toUpperCase()),
          ...(/requires attunement([^)]*)/i.exec(m[3] ?? '') ? { attunement: `Requires attunement${/requires attunement([^)]*)/i.exec(m[3]!)![1]!}`.trim() } : {})
        }
        page.content = toMarkdown(sec.lines.slice(1))
      } else if (c.kind === 'location') {
        const kind = locationKind(title) || locationKind(firstSentences(body, 160))
        if (kind) page.fields = { kind }
        const parent = [...sec.path].reverse().find((p) => locationTitles.has(key(p)))
        page.parent = parent ?? null
      } else if (c.kind === 'shop') {
        page.inventory = sec.lines
          .map((l) => /^[-•▪◦*]?\s*(.{2,60}?)\s*[.…:|–-]*\s*(\d[\d,]*\s*(?:gp|sp|cp|pp))\b/.exec(l.text.trim()))
          .filter((m): m is RegExpExecArray => !!m)
          .map((m) => ({ name: m[1]!.trim(), price: m[2]!.replace(/\s+/g, ' '), qty: '', notes: '' }))
          .slice(0, 100)
      }
      bundle.wiki.push(page)
      notes.push({ name: page.title, kind: c.kind, confidence: c.confidence, reason: c.reason })
    }
  }

  // 5. Encounters: counted creatures in the remaining sections ("4 goblins and a bugbear").
  const known: KnownCreature[] = [
    ...bundle.creatures.map((c) => ({ name: c.name, stats: null })),
    ...(opts.creatures ?? []).filter((c) => c.name.trim().length >= 3)
  ]
  for (const { sec, body, c } of classified) {
    if (c.kind === 'npc' || c.kind === 'table' || c.kind === 'item' || c.kind === 'shop') continue
    const groups = findEncounterGroups(body, known)
    if (!groups.length) continue
    const title = sec.title.replace(/\s+/g, ' ').trim()
    let nm = title
    for (let n = 2; bundle.encounters.some((e) => key(e.name) === key(nm)); n++) nm = `${title} (${n})`
    const enc: BundleEncounter = { name: nm, creatures: groups, notes: `Found in [[${title}]].` }
    bundle.encounters.push(enc)
    const total = groups.reduce((sum, g) => sum + g.count, 0)
    notes.push({ name: nm, kind: 'encounter', confidence: 'medium', reason: `${total} creature${total === 1 ? '' : 's'} mentioned in “${title}”` })
  }

  // 6. Link first mentions of everything else found.
  const allNames = [...bundle.wiki.map((w) => w.title), ...bundle.creatures.map((c) => c.name), ...bundle.quests.map((q) => q.title)]
  for (const w of bundle.wiki) w.content = autoLink(w.content, allNames, w.title)
  for (const c of bundle.creatures as BundleCreature[]) c.notes = autoLink(c.notes, allNames, c.name)
  for (const q of bundle.quests) q.notes = autoLink(q.notes, allNames, q.title)

  return { bundle, notes }
}

/**
 * Splits a document into chunks of at most `maxChars` (on heading boundaries where possible)
 * for the Claude API, as plain text with `#` heading markers.
 */
export function chunkDocument(blocks: DocBlock[], maxChars = 120_000): string[] {
  const chunks: string[] = []
  let cur = ''
  for (const b of blocks) {
    const text = b.level > 0 ? `${'#'.repeat(Math.min(6, b.level))} ${b.text.replace(/\n/g, ' ')}` : b.text
    if (cur && cur.length + text.length + 2 > maxChars && (b.level > 0 || cur.length > maxChars * 1.1)) {
      chunks.push(cur)
      cur = ''
    }
    cur += (cur ? '\n\n' : '') + text
  }
  if (cur.trim()) chunks.push(cur)
  return chunks
}
