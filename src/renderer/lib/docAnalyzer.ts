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
import type { StatBlock, StatEntry } from '@shared/statblock'
import { recognizeHomebrew, type HomebrewGuess } from './homebrewImport'
import { fieldsOfWord, kindOfWord, type NoteKind } from './kindWords'
import { cleanStatText, entryStart, findStatBlockStarts, parseStatBlock, SCORE_ROW_RE, type TextLine } from './statblockText'
import { houseRulesFromBlocks, splitHouseRuleSections } from './rulesImport'
import { splitRecipes } from './craftingImport'
import { calendarFromBlocks, calendarPageText, isCalendarDocument, splitCalendarSections } from './calendarText'
import { isTimelineDocument, splitTimelineSections, timelineDocument } from './historyText'
import type { CalendarRead } from '@shared/calendarImport'
import { parseTableText } from './tables'

interface Line extends TextLine {
  block: number
  /** A detail sub-heading folded into its entry ("History", "Population"): its heading level. */
  sub?: number
}

interface Section {
  title: string
  level: number
  /** Titles of the enclosing headings, outermost first. */
  path: string[]
  lines: Line[]
  /** The kind named by the nearest group heading above it ("Magic Items", "Bestiary"…), with that heading. */
  group?: { kind: NoteKind; heading: string }
  /** A group heading itself, or the document's title: holds entries rather than being one. */
  container?: boolean
}

export type GuessKind = 'location' | 'faction' | 'lore' | 'deity' | 'shop' | 'item' | 'spell' | 'class' | 'subclass' | 'species' | 'feat' | 'recipe' | 'npc' | 'monster' | 'quest' | 'table' | 'encounter' | 'houseRule' | 'calendar'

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
    if (l.sub) {
      flush()
      paras.push(`### ${t.replace(/[:.]\s*$/, '')}`)
      block = -1
      continue
    }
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
const PLACE_WORDS =
  'town|village|city|hamlet|keep|castle|citadel|palace|fort(?:ress)?|tower|cave(?:rn)?s?|dungeon|temple|shrine|abbey|monastery|priory|cathedral|chapel|inn|tavern|forest|woods?|grove|glade|ruins?|room|chamber|hall|mine|crypt|tomb|lair|camp|manor|estate|harbou?r|port|docks?|wharf|lighthouse|district|quarter|ward|road|bridge|pass|swamp|marsh|fen|bog|moors?|mountains?|peaks?|hills?|cliffs?|canyon|gorge|valley|plains?|steppes?|wastes?|wasteland|island|isles?|bay|sea|ocean|coast|lake|river|falls|spring|well|gate|library|academy|observatory|arena|prison|sewers?|catacombs?|outpost|hideout|grotto|vault|sanctum|barracks|courtyard|garden|stable|hut|cottage|house|farm|graveyard|cemetery|market|square|plaza|wilderness|desert|tundra|jungle|kingdom|realm|region|province|territory|reaches|frontier|settlement|capital|metropolis|stronghold|bastion|' +
  // Outposts, camps and wild places: "Watch Post", "Heron Nest", "Poacher Encampment", "Windy Gap".
  'post|watch|watchtower|gatehouse|gap|nest|eyrie|aerie|roost|palisade|redoubt|way ?station|vigil|encampment|garrison|stockade|rampart|holdfast|haven|quarry|lodge|sanctuary|den|warren|burrow|pits?|chasm|rift|crater|basin|ford|crossing|ravine|hollow|ridge|glen|dale|vale|heath|mire|reef|cove|gulch|mesa|plateau|summit|spire|barrows?|cairns?|mausoleum|ossuary|necropolis|tunnels?|shore|lagoon|oasis|dunes?|badlands|highlands?|lowlands?|marches|borderlands?|wilds|thicket|meadow|orchard|mill|forge|foundry|warehouse|pier|landing|causeway|cistern|pool|pond|checkpoint|tollhouse'
const LOCATION_TITLE = new RegExp(`\\b(${PLACE_WORDS})\\b`, 'i')
/** One- or two-word place names built on a place ending: "Greyford", "Stonehaven", "Eastmoor Hold". */
const PLACE_NAME = /^(?:\S+\s)?[A-Z][a-z]{2,}(?:ford|gate|hold|haven|vale|dale|wick|burg|borough|bury|stead|moor|mouth|port|keep|brook|bridge|reach|shire|holm|hollow|watch|marsh|fell|crag|cliff|march)$/
const AREA_KEY = /^(?:[A-Z]{0,2}\d{1,3}[a-z]?[.:)]\s|area\s+\d)/i
const GROUP_WORDS =
  'faction|guild|order|cult|company|clan|brotherhood|sisterhood|society|alliance|league|circle|syndicate|gang|band|council|church|house|tribe|pact|coven|conclave|fellowship|legion|cabal|covenant|consortium|collective|network|organi[sz]ation|cartel|mercenar(?:y|ies)|thieves|assassins|knighthood|harpers|zhentarim|lords\'? alliance|emerald enclave'
const FACTION_TITLE = new RegExp(`\\b(${GROUP_WORDS})\\b`, 'i')
const SHOP_TITLE = /\b(shop|store|smithy|emporium|market|trading post|outfitter|apothecary|alchemist|general store|provisioner|armory|armourer|weaponsmith|bookshop|jeweler)\b/i
/** Words for a god: "the goddess of the hunt", "a lesser deity". */
const DEITY_WORD = /\b(gods?|goddess(?:es)?|deit(?:y|ies)|demi-?gods?|demigoddess|divinit(?:y|ies)|primordials?|divine (?:being|power)s?)\b/i
/** Labelled lines of a god's entry: "Domains: Life, Light", "Holy symbol: a white stag". */
const DEITY_LABEL = /^(?:domains?|portfolio|holy symbol|divine rank|pantheon|worshippers|worshipers|clerical domains?|cleric domains?|divine realm)\s*[:.]/i
const LORE_TITLE = /\b(history|legend|lore|religion|gods?|pantheon|calendar|prophecy|myth|background|culture|timeline|chronicle)\b/i

/* ------------------------------ magic items ------------------------------ */

const RARITY = '(common|uncommon|rare|very rare|legendary|artifact|rarity varies|varies)'
const ITEM_TYPE =
  '(wondrous items?|wondrous|armou?r|shield|potions?|ring|rod|scroll|staff|wand|weapons?|ammunition|amulet|necklace|pendant|talisman|gauntlets?|gloves|boots|cloak|cape|belt|helm|bracers|instrument|trinket|tattoo|' +
  // Mundane and homebrew categories: "Consumable Common", "Adventuring gear, uncommon".
  'consumables?|adventuring gear|gear|equipment|tools?|kits?|poisons?|food|drinks?|materials?|reagents?|ingredients?|components?|oils?|elixirs?|tonics?|salves?|draughts?|charms?|totems?|gems(?:tones?)?|jewel(?:le)?ry|accessor(?:y|ies)|focus|foci|relics?|tomes?|books?|clothing|vehicles?|mounts?|magic items?|items?)'
const ATTUNE = '(\\s*\\([^)]*\\)|,?\\s*requires attunement[^.;]*)?'
const END = '(?=\\s*(?:$|[.;,](?:\\s|$)))'
/** "Wondrous item (cloak), rare (requires attunement)" / "Weapon (longsword) – very rare". */
const TYPE_FIRST = new RegExp(`^${ITEM_TYPE}(\\s*\\([^)]*\\))?\\s*[,;:–—-]?\\s*${RARITY}${ATTUNE}${END}`, 'i')
/** "Rare wondrous item (requires attunement)" / "Very rare weapon (any sword)". */
const RARITY_FIRST = new RegExp(`^${RARITY}\\s+(?:magic\\s+)?${ITEM_TYPE}(\\s*\\([^)]*\\))?${ATTUNE}${END}`, 'i')
/** "Rare (requires attunement)" on its own. */
const RARITY_ONLY = new RegExp(`^${RARITY}(\\s*\\([^)]*attunement[^)]*\\))?\\s*$`, 'i')
const ITEM_TYPE_NAMES: [RegExp, string][] = [
  [/^(armou?r|shield)$/, 'Armor'],
  [/^(weapon|ammunition)$/, 'Weapon'],
  [/^(potion|elixir|tonic|draught|oil)$/, 'Potion'],
  [/^ring$/, 'Ring'],
  [/^rod$/, 'Rod'],
  [/^scroll$/, 'Scroll'],
  [/^staff$/, 'Staff'],
  [/^wand$/, 'Wand'],
  [/^(magic item|item)$/, ''],
  [/^(wondrous item|wondrou|amulet|necklace|pendant|talisman|gauntlet|glove|boot|cloak|cape|belt|helm|bracer|instrument|trinket|tattoo)$/, 'Wondrous Item']
]
/** Item type from a name: "Ring of Quiet Steps" → Ring, "Thornspike Blade" → Weapon. */
const NAME_TYPES: [RegExp, string][] = [
  [/\b(ring)\b/i, 'Ring'],
  [/\b(potion|elixir|draught|philter|tonic|oil of)\b/i, 'Potion'],
  [/\b(staff)\b/i, 'Staff'],
  [/\b(wand)\b/i, 'Wand'],
  [/\b(rod|scepter|sceptre)\b/i, 'Rod'],
  [/\b(scroll)\b/i, 'Scroll'],
  [/\b(armou?r|shield|plate|mail|breastplate|buckler)\b/i, 'Armor'],
  [/\b(sword|blade|axe|bow|dagger|mace|hammer|spear|lance|glaive|halberd|scimitar|rapier|whip|flail|trident|javelin|crossbow|arrows?|bolts?|club|maul|sickle|pike)\b/i, 'Weapon'],
  [/\b(cloak|cape|boots|amulet|necklace|pendant|belt|bracers|gauntlets?|gloves|helm|circlet|crown|lantern|bag|orb|figurine|horn|mirror|stone|gem|talisman|tome|manual|deck|robe|goggles|lens|ioun)\b/i, 'Wondrous Item']
]

export interface ItemFields {
  itemType: string
  rarity: string
  attunement: string
}

const titleCase = (s: string) => s.replace(/\b\w/g, (ch) => ch.toUpperCase())
const rarityName = (r: string) => (/varies/i.test(r) ? 'Varies' : titleCase(r.toLowerCase()))
const typeName = (t: string): string => {
  const w = t.toLowerCase().replace(/\s+/g, ' ').replace(/ies$/, 'y').replace(/(?<![su])s$/, '')
  // Anything else names its own category: "Consumable", "Adventuring Gear", "Tool".
  return ITEM_TYPE_NAMES.find(([re]) => re.test(w))?.[1] ?? titleCase(w)
}
const attunementText = (s: string | undefined): string => {
  const m = /requires attunement([^)]*)/i.exec(s ?? '')
  return m ? `Requires attunement${m[1]!.replace(/\s+/g, ' ').trimEnd()}` : ''
}

/**
 * A magic item's type and rarity line ("Wondrous item, rare (requires attunement)", "Rare wondrous item",
 * "Ring, uncommon"), with how many characters of the text it took. Null for anything else.
 */
export function itemTypeLine(text: string): (ItemFields & { length: number }) | null {
  const t = cleanStatText(text).replace(/^[*_]+|[*_]+$/g, '')
  const a = TYPE_FIRST.exec(t)
  if (a) return { itemType: typeName(a[1]!), rarity: rarityName(a[3]!), attunement: attunementText(`${a[2] ?? ''} ${a[4] ?? ''}`), length: a[0].length }
  const b = RARITY_FIRST.exec(t)
  if (b) return { itemType: typeName(b[2]!), rarity: rarityName(b[1]!), attunement: attunementText(`${b[3] ?? ''} ${b[4] ?? ''}`), length: b[0].length }
  const c = RARITY_ONLY.exec(t)
  if (c) return { itemType: '', rarity: rarityName(c[1]!), attunement: attunementText(c[2]), length: c[0].length }
  return null
}

/** A line that is all type and rarity ("Wondrous item, rare (requires attunement)"), not a sentence that starts with one. */
function wholeItemLine(text: string): (ItemFields & { length: number }) | null {
  const hit = itemTypeLine(text)
  return hit && hit.length >= cleanStatText(text).replace(/^[*_]+|[*_]+$/g, '').replace(/[.]\s*$/, '').length - 1 ? hit : null
}

/** An attunement label's value as the field reads: "Yes" → "Requires attunement", "by a cleric" → "Requires attunement by a cleric". */
function attunementValue(text: string): string {
  const v = text.replace(/\s+/g, ' ').trim().replace(/\.$/, '')
  if (/^(no|none|not required|-)$/i.test(v)) return ''
  if (/^(yes|required|true)$/i.test(v)) return 'Requires attunement'
  if (/^by\b/i.test(v)) return `Requires attunement ${v}`
  return `Requires attunement${/^requires attunement/i.test(v) ? v.slice(19) : ` (${v})`}`
}

/** Labelled item lines: "Type: Wondrous item", "Rarity: Rare", "Attunement: Yes" (also "Type: Ring | Rarity: Rare"). */
function labelledItem(lines: string[]): (ItemFields & { used: number[] }) | null {
  const out: ItemFields = { itemType: '', rarity: '', attunement: '' }
  const used: number[] = []
  lines.forEach((l, i) => {
    let hit = false
    for (const part of l.split(/\s*[|;]\s*|,\s*(?=(?:item )?type|rarity|attunement)/i)) {
      const m = /^(?:item\s+)?(type|rarity|attunement|requires attunement)\s*[:=]\s*(.+)$/i.exec(cleanStatText(part))
      if (!m) continue
      const key = m[1]!.toLowerCase()
      const v = m[2]!.trim()
      if (key === 'rarity') {
        const r = new RegExp(`^${RARITY}\\b`, 'i').exec(v)
        if (r) (out.rarity = rarityName(r[1]!)), (hit = true)
      } else if (key === 'type') {
        const r = new RegExp(`^${ITEM_TYPE}\\b`, 'i').exec(v)
        out.itemType = r ? typeName(r[1]!) : titleCase(v.slice(0, 40))
        const rr = new RegExp(`,\\s*${RARITY}\\b`, 'i').exec(v)
        if (rr && !out.rarity) out.rarity = rarityName(rr[1]!)
        hit = true
      } else {
        out.attunement = attunementValue(v)
        hit = true
      }
    }
    if (hit) used.push(i)
  })
  return out.rarity ? { ...out, used } : null
}

/** An item's fields from the first lines of its section (and its title), with the line indexes used. */
function findItem(title: string, lines: string[]): (ItemFields & { used: number[]; title: string }) | null {
  let name = title
  // "Name — Wondrous item, rare" / "Name. Wondrous item, rare" / "Name (Rare)" in the title.
  const dash = /^(.{2,80}?)\s+[—–-]\s+(.+)$/.exec(title) ?? /^([A-Z][^.:]{1,60}?)[.:]\s+(.+)$/.exec(title)
  const inTitle = dash ? wholeItemLine(dash[2]!) : null
  if (dash && inTitle) name = dash[1]!.trim()
  const paren = !inTitle ? new RegExp(`^(.{2,80}?)\\s*\\(${RARITY}(?:,?\\s*(requires attunement[^)]*))?\\)\\s*$`, 'i').exec(title) : null
  for (let i = 0; i < Math.min(3, lines.length); i++) {
    const hit = wholeItemLine(lines[i]!)
    if (hit) return { ...hit, used: [i], title: name }
  }
  const labelled = labelledItem(lines.slice(0, 4))
  if (labelled) return { ...labelled, title: name }
  if (inTitle) return { ...inTitle, used: [], title: name }
  if (paren) return { itemType: '', rarity: rarityName(paren[2]!), attunement: attunementText(paren[3]), used: [], title: paren[1]!.trim() }
  return null
}

/** Item type guessed from the item's name, for items under a "Magic Items" heading without a type line. */
export function itemTypeFromName(name: string): string {
  return NAME_TYPES.find(([re]) => re.test(name))?.[1] ?? ''
}

function locationKind(title: string, isTitle = false): string {
  const t = words(title)
  const pairs: [RegExp, string][] = [
    [/\b(city|metropolis|capital)\b/, 'City'], [/\btown\b/, 'Town'], [/\b(village|hamlet|settlement)\b/, 'Village'],
    [/\b(dungeon|cave|cavern|crypt|tomb|lair|mine|catacomb|sewer|vault|den|warren|burrow|pits?|barrows?|cairns?|ossuary|necropolis|tunnels?|mausoleum)/, 'Dungeon'],
    [/\b(forest|woods?|grove|swamp|marsh|fen|bog|moors?|mountains?|peaks?|hills?|valley|plains?|desert|tundra|jungle|wilderness|road|island|isles?|lake|river|sea|bay|coast|pass|canyon|gorge|wastes?|steppes?|gap|ravine|ridge|hollow|glen|dale|vale|heath|mire|reef|cove|gulch|mesa|plateau|summit|chasm|rift|crater|basin|ford|crossing|nest|eyrie|aerie|shore|lagoon|oasis|dunes?|badlands|highlands?|lowlands?|thicket|meadow|pool|pond)\b/, 'Wilderness'],
    [/\b(inn|tavern|manor|house|temple|shrine|abbey|monastery|cathedral|chapel|tower|watchtower|gatehouse|keep|castle|citadel|palace|fort|fortress|redoubt|stockade|palisade|garrison|outpost|post|watch|vigil|way ?station|lodge|sanctuary|mill|forge|foundry|warehouse|library|academy|barracks|hut|cottage|farm|shop|store|lighthouse|prison|arena)\b/, 'Building'],
    [/\b(camp|encampment|landing|checkpoint|tollhouse|bridge|well|spring|falls|spire|quarry)\b/, 'Landmark'],
    [/\b(region|kingdom|realm|province|territory|lands?|reaches|frontier)\b/, 'Region']
  ]
  // In a name the last word says what the place is ("Stone-Pass Waystation" is a building on a pass).
  const last = isTitle ? (t.split(/[\s-]+/).pop() ?? '') : ''
  return (last && pairs.find(([re]) => re.test(last))?.[1]) || (pairs.find(([re]) => re.test(t))?.[1] ?? '')
}

/* ------------------------------ detail fields ------------------------------ */

/** Labels of detail lines ("Population: 2,400") → the page field they fill, per page type. */
const FIELD_LABELS: Partial<Record<BundleWikiPage['type'], [RegExp, string][]>> = {
  location: [
    [/^(?:population|pop\.?|inhabitants|size)$/, 'population'],
    [/^(?:region|located in|location|realm|kingdom|province|territory|country|nation)$/, 'region'],
    [/^(?:rulers?|ruled by|government|governed by|leaders?|led by|lord|lady|mayor|governor|authority)$/, 'ruler'],
    [/^(?:kind|type|settlement type|settlement)$/, 'kind']
  ],
  faction: [
    [/^(?:kind|type|kind of (?:group|organi[sz]ation)|group type|organi[sz]ation(?: type)?)$/, 'kind'],
    [/^(?:leaders?|led by|head|master|grandmaster|guildmaster|ruler)$/, 'leader'],
    [/^(?:headquarters|hq|base|based in|seat|home|stronghold)$/, 'headquarters'],
    [/^alignment$/, 'alignment'],
    [/^(?:goals?|aims?|agenda|motivations?|purpose|objectives?)$/, 'goals']
  ],
  deity: [
    [/^(?:known as|epithets?|titles?|also called|aka)$/, 'epithet'],
    [/^(?:rank|divine rank|status|power)$/, 'rank'],
    [/^alignment$/, 'alignment'],
    [/^(?:domains?|portfolio|spheres?|clerical domains?|cleric domains?)$/, 'domains'],
    [/^(?:holy symbol|symbol|sacred symbol|emblem|sigil)$/, 'symbol'],
    [/^(?:pantheon|family)$/, 'pantheon'],
    [/^(?:realm|home plane|plane|home|abode|divine realm)$/, 'realm'],
    [/^(?:worshippers|worshipers|followers|faithful|worshipped by|worshiped by|clergy)$/, 'worshippers']
  ],
  lore: [
    [/^(?:category|type|kind)$/, 'category'],
    [/^(?:era|date|age|period|when|year)$/, 'era']
  ],
  item: [
    [/^(?:value|price|cost|worth|market price)$/, 'value'],
    [/^(?:attunement|requires attunement)$/, 'attunement']
  ],
  shop: [
    [/^(?:owner|shopkeeper|proprietor|run by|keeper|merchant)$/, 'owner'],
    [/^(?:location|located in|address|where)$/, 'location']
  ]
}
const LOCATION_KINDS = ['Region', 'City', 'Town', 'Village', 'Dungeon', 'Wilderness', 'Landmark', 'Building', 'Plane']

/** The kind of group a name or a description names ("Thieves' Guild" → Guild); the values of the faction page's Kind field. */
function factionKind(text: string): string {
  const t = words(text)
  const pairs: [RegExp, string][] = [
    [/\b(cult|cultists|coven)\b/, 'Cult'],
    [/\bsecret societ(?:y|ies)\b|\bcabal\b/, 'Secret society'],
    [/\b(thieves|syndicate|gang|cartel|smugglers?|crime|criminals?|criminal|assassins?|underworld)\b/, 'Criminal organization'],
    [/\bguild\b/, 'Guild'],
    [/\b(mercenar(?:y|ies)|sellswords?|free company)\b/, 'Mercenary company'],
    [/\badventur(?:ing|ers)\b/, 'Adventuring company'],
    [/\b(merchants?|trading company|trade consortium|consortium|trading house|merchant house)\b/, 'Merchant company'],
    [/\b(knights?|knighthood|knightly|paladins)\b/, 'Knightly order'],
    [/\b(church|temple|faith|priesthood|clergy|religion|religious|clerics|worshippers|worshipers|monastic|monks)\b/, 'Religious organization'],
    [/\b(mages|wizards|sorcerers|arcane|magi|arcanists|conclave of)\b/, 'Arcane order'],
    [/\b(army|legion|regiment|militia|military|soldiers|garrison)\b/, 'Military order'],
    [/\b(council|senate|parliament|government|crown|assembly|magistrates?|court of)\b/, 'Government'],
    [/\b(tribe|tribal|clan)\b/, 'Tribe or clan'],
    [/^(?:the )?house \w|\bnoble (?:house|family)\b|\bdynasty\b/, 'Noble house']
  ]
  return pairs.find(([re]) => re.test(t))?.[1] ?? ''
}
const FACTION_KIND_VALUES = new Set(['Religious organization', 'Guild', 'Noble house', 'Government', 'Military order', 'Knightly order', 'Arcane order', 'Criminal organization', 'Secret society', 'Cult', 'Mercenary company', 'Merchant company', 'Adventuring company', 'Tribe or clan'])

/** A deity's rank from its description ("a lesser goddess of the hunt" → Lesser deity). */
function deityRank(text: string): string {
  const t = words(text)
  if (/\bdemi-?god(?:dess)?s?\b/.test(t)) return 'Demigod'
  if (/\bprimordials?\b/.test(t)) return 'Primordial'
  if (/\blesser (?:god|goddess|deity|divinity|power)\b/.test(t)) return 'Lesser deity'
  if (/\b(?:greater|chief|high|supreme) (?:god|goddess|deity|divinity|power)\b/.test(t)) return 'Greater deity'
  if (/^saint\b|\b(?:is|was) a saint\b/.test(t)) return 'Saint'
  return ''
}
const DEITY_RANK_VALUES = ['Greater deity', 'Lesser deity', 'Demigod', 'Saint', 'Primordial', 'Patron']
const LORE_CATEGORIES: [RegExp, string][] = [
  [/\b(history|chronicle|timeline|war|founding|fall)\b/i, 'History'],
  [/\b(religion|gods?|goddess|pantheon|church|faith|deity|deities|worship)\b/i, 'Religion'],
  [/\b(prophecy|prophecies|omen|foretold)\b/i, 'Prophecy'],
  [/\b(legend|myth|tale|saga|fable)\b/i, 'Legend'],
  [/\b(culture|customs?|traditions?|festival|holiday|language)\b/i, 'Culture'],
  [/\b(magic|arcane|weave|ritual|spellcraft)\b/i, 'Magic']
]

/**
 * Detail lines of a page ("Population: 2,400", "**Leader:** …", or a folded "### Population" over one
 * short line) → its fields; returns the line indexes read, so the content doesn't repeat them.
 */
function extractFields(type: BundleWikiPage['type'], lines: Line[]): { fields: Record<string, string>; used: Set<number> } {
  const fields: Record<string, string> = {}
  const used = new Set<number>()
  const labels = FIELD_LABELS[type]
  if (!labels) return { fields, used }
  const field = (label: string) => labels.find(([re]) => re.test(label.toLowerCase().replace(/[:.]\s*$/, '').trim()))?.[1]
  const set = (key: string, value: string): boolean => {
    const v = value.replace(/\s+/g, ' ').trim()
    if (!v || v.length > 150 || fields[key]) return false
    if (key === 'kind' && type === 'faction') {
      const k = [...FACTION_KIND_VALUES].find((o) => o.toLowerCase() === v.toLowerCase()) ?? (factionKind(v) || (v.length <= 40 ? v : ''))
      if (!k) return false
      fields.kind = k
      return true
    }
    if (key === 'rank') {
      fields.rank = DEITY_RANK_VALUES.find((o) => o.toLowerCase() === v.toLowerCase()) ?? (deityRank(v) || v)
      return true
    }
    if (key === 'kind') {
      const k = LOCATION_KINDS.find((o) => o.toLowerCase() === v.toLowerCase()) ?? locationKind(v)
      if (!k) return false
      fields.kind = k
      return true
    }
    if (key === 'attunement') {
      fields.attunement = attunementValue(v)
      return true
    }
    if (key === 'category') {
      const c = LORE_CATEGORIES.find(([re]) => re.test(v))?.[1]
      if (!c) return false
      fields.category = c
      return true
    }
    fields[key] = v
    return true
  }
  lines.forEach((l, i) => {
    const t = l.text.trim()
    if (l.sub) {
      // A folded "### Population" with one short line under it.
      const next = lines[i + 1]
      const after = lines[i + 2]
      const key = field(t)
      if (key && next && !next.sub && next.text.trim().length <= 150 && (!after || after.sub) && set(key, next.text)) {
        used.add(i)
        used.add(i + 1)
      }
      return
    }
    // A label alone on its line with the value on the next line of the same block (a two-column table in a PDF).
    const next = lines[i + 1]
    const own = field(t)
    if (own && next && !next.sub && next.block === l.block && lines[i - 1]?.block !== l.block && lines[i + 2]?.block !== l.block && set(own, next.text)) {
      used.add(i)
      used.add(i + 1)
      return
    }
    const m = /^([A-Z][A-Za-z' ]{1,30}?)\s*[:|]\s+(.{1,150})$/.exec(t)
    if (!m) return
    const key = field(m[1]!)
    if (key && set(key, m[2]!)) used.add(i)
  })
  return { fields, used }
}

/* ---------------------------- classification ---------------------------- */

/** Detail sub-headings that belong to the entry above them rather than being entries of their own. */
const DETAIL_TITLE =
  /^(?:description|overview|summary|details?|notes?|dm notes?|history|background|origins?|population|demographics|government|rulers?|ruled by|leadership|leaders?|politics|economy|trade|exports|imports|culture|customs|religion|faith|defen[cs]es|military|geography|climate|terrain|layout|map|features|notable (?:places|locations|sites|people|npcs|residents|features|landmarks|members|items)|points of interest|landmarks|inhabitants|residents|denizens|dangers|hazards|threats|secrets?|rumou?rs?|(?:adventure |plot )?hooks?|appearance|personality|roleplaying|mannerisms|voice|ideals?|bonds?|flaws?|motivations?|goals?|aims|members(?:hip)?|ranks|allies|enemies|rivals|relationships|resources|treasure|loot|rewards?|tactics|abilities|powers|properties|activation|charges|curse|sentience|destroying (?:it|the \w+)|lore|legend|quirks|services|wares|prices|stock|inventory|staff|events|timeline|stats|statistics|attunement|requirements?|additional (?:details|notes|information|info|lore)|further (?:details|notes|information)|more (?:details|information)|usage|effects?|mechanics|crafting|value|price|cost|weight|rarity)$/i

/**
 * Sub-headings that are always part of the entry before them, even when set at the same level: a stat block's
 * sections ("Actions", "Legendary Actions") and an item's or entry's detail parts ("Attunement", "Additional Details").
 */
const PART_TITLE =
  /^(?:traits|actions|bonus actions|reactions|legendary actions|lair actions|mythic actions|regional effects|attunement|additional (?:details|notes|information|info)|further (?:details|notes)|more (?:details|information)|properties|description|effects?)$/i

/** Words kept in capitals when a title written in capitals is set in title case (roman numerals, game abbreviations). */
const KEEP_CAPS = /^(?:X{0,3}(?:IX|IV|V?I{0,3})|NPCS?|PCS?|DMS?|GMS?|XP|HP|AC|DC|CR|[A-Z]\d+)$/
const SMALL_TITLE_WORDS = new Set(['of', 'the', 'and', 'in', 'a', 'an', 'to', 'with', 'on', 'or', 'from', 'for', 'at', 'by', 'into', 'under', 'over'])

/** A title with its spaces tidied; one written all in capitals ("MIRE BEHEMOTH", "ASH-GROVE WATCH") in title case. */
export function tidyTitle(text: string): string {
  const t = text.replace(/\s+/g, ' ').trim()
  if (/[a-z]/.test(t) || (t.match(/[A-Z]/g)?.length ?? 0) < 3) return t
  return t
    .split(' ')
    .map((w, i, all) => {
      const low = w.toLowerCase()
      if (i > 0 && SMALL_TITLE_WORDS.has(low) && !/[:.!?]$/.test(all[i - 1]!)) return low
      const letters = w.replace(/[^A-Z0-9]/g, '')
      if (letters && KEEP_CAPS.test(letters)) return w.replace(/^(\W*(?:NPC|PC|DM|GM))S/, '$1s')
      // "ASH-GROVE" → "Ash-Grove", "O'MALLEY'S" → "O'Malley's".
      return low.replace(/(^|[-(/])([a-z])/g, (_, p: string, c: string) => p + c.toUpperCase()).replace(/^(\W*[A-Za-z]['’])([a-z])/, (_, p: string, c: string) => p + c.toUpperCase())
    })
    .join(' ')
}

/** Words of a document's own title rather than an entry's: "Campaign Notes: The Valley", "Chapter 2". */
const DOC_TITLE = /:|\b(?:notes?|campaign|adventures?|module|chapters?|part|book|guide|handbook|compendium|setting|gazetteer|sessions?|world|homebrew|document|draft|primer|overview)\b/i

/** The kind a group heading names: "Magic Items" → item, "Bestiary" → monster (rules and homebrew too). */
function groupKind(title: string): NoteKind | null {
  return kindOfWord(title.replace(/[:.]\s*$/, '').trim())
}

/** The noun phrase after "<Name> is a …", for telling people, places and groups apart. */
function introducedAs(name: string, head: string): 'person' | 'place' | 'group' | 'deity' | null {
  const bare = name.replace(/^(?:the|a|an)\s+/i, '')
  const first = bare.split(/\s+/)[0]
  if (!first) return null
  const m = new RegExp(`^(?:the\\s+)?${escapeRe(first)}\\b[^.]{0,60}?\\b(?:is|was|are|were)\\s+(?:a|an|the|one of the)\\s+((?:[\\w'-]+[\\s,]+){0,6}[\\w'-]+)`, 'i').exec(head)
  if (!m) return null
  const phrase = m[1]!
  const at = (re: RegExp) => {
    const i = phrase.search(re)
    return i < 0 ? Infinity : i
  }
  const hits: [number, 'person' | 'place' | 'group' | 'deity'][] = [
    [at(DEITY_WORD), 'deity'],
    [Math.min(at(SPECIES), at(PERSON)), 'person'],
    [at(LOCATION_TITLE), 'place'],
    [at(FACTION_TITLE), 'group']
  ]
  const best = hits.sort((a, b) => a[0] - b[0])[0]!
  return best[0] === Infinity ? null : best[1]
}

interface Classified {
  kind: GuessKind
  /** Homebrew rules content (spell, class, subclass, species, feat) with its fields. */
  homebrew?: HomebrewGuess
  /** A magic item's fields and the lines that held them. */
  item?: ItemFields & { used: number[]; title: string }
  confidence: AnalysisNote['confidence']
  reason: string
}

const GROUP_GUESS: Partial<Record<NoteKind, GuessKind>> = {
  npc: 'npc', monster: 'monster', quest: 'quest', location: 'location', faction: 'faction', shop: 'shop', item: 'item', lore: 'lore', deity: 'deity',
  spell: 'spell', class: 'class', subclass: 'subclass', species: 'species', feat: 'feat', recipe: 'recipe'
}

function classify(sec: Section, body: string): Classified {
  const title = sec.title
  const head = body.slice(0, 900)
  const lines = sec.lines.filter((l) => !l.sub).map((l) => l.text.trim()).filter(Boolean)
  const group = sec.group && GROUP_GUESS[sec.group.kind] ? { kind: GROUP_GUESS[sec.group.kind]!, heading: sec.group.heading } : null
  const under = group ? `under “${group.heading}”` : ''

  // Homebrew rules content first: a class's level table or a spell's numbered list isn't a random table.
  const homebrew = recognizeHomebrew(title, lines)
  if (homebrew) return { kind: homebrew.type, confidence: homebrew.type === 'spell' || homebrew.type === 'class' ? 'high' : 'medium', reason: homebrew.reason, homebrew }

  // A magic item's type and rarity line (or labelled Type / Rarity lines) is a strong sign wherever it is.
  const item = findItem(title, lines)
  if (item) return { kind: 'item', confidence: 'high', reason: item.used.length ? 'item type and rarity line' : 'rarity in the title', item }

  const ranged = lines.filter((l) => RANGE_LINE.test(l))
  const dieHint = /\bd\d{1,3}\b/i.test(title + ' ' + lines.slice(0, 2).join(' '))
  const hasSpans = ranged.some((l) => /^\s*\d{1,3}\s*[-–—]\s*\d{1,3}\b/.test(l))
  // A plain "1. 2. 3." list is usually steps or an ordered list, so without a die size or "1-2" spans it must
  // make up nearly the whole section, under a title that doesn't read like a quest.
  const plainList = /^\s*0?1\b/.test(ranged[0] ?? '') && ranged.length >= lines.length * 0.8 && !QUEST_TITLE.test(title)
  if (ranged.length >= 3 && ranged.length >= lines.length * 0.5 && (dieHint || hasSpans || plainList))
    return { kind: 'table', confidence: dieHint || hasSpans ? 'high' : 'medium', reason: `${ranged.length} numbered rows` }

  // Entries under a "Magic Items" heading are items even without a type line.
  if (group?.kind === 'item') return { kind: 'item', confidence: 'medium', reason: under, item: { itemType: itemTypeFromName(title), rarity: '', attunement: '', used: [], title } }

  const scores: Record<string, number> = { npc: 0, monster: 0, quest: 0, location: 0, faction: 0, shop: 0, lore: 0, deity: 0 }
  const why: Record<string, string[]> = { npc: [], monster: [], quest: [], location: [], faction: [], shop: [], lore: [], deity: [] }
  const hit = (k: string, n: number, r: string) => {
    if (scores[k] === undefined) return
    scores[k]! += n
    why[k]!.push(r)
  }
  if (group && scores[group.kind] !== undefined) hit(group.kind, 4, under)

  const labels = lines.filter((l) => /^([A-Z][a-z]+(?: [A-Za-z]+)?)[.:]\s/.test(l) && ROLEPLAY_LABELS.some(([re]) => re.test(/^([^.:]+)/.exec(l)![1]!.trim())))
  if (labels.length >= 2) hit('npc', 4, 'roleplay notes (personality, ideals…)')
  const name = title.replace(/\s*\(.*\)\s*$/, '').trim()
  const nameWords = name.split(/\s+/)
  const intro = introducedAs(name, head)
  if (intro === 'person') hit('npc', 3, 'introduced as a person')
  else if (intro === 'place') hit('location', 3, 'introduced as a place')
  else if (intro === 'group') hit('faction', 3, 'introduced as a group')
  else if (intro === 'deity') hit('deity', 4, 'introduced as a god')
  if (/\(([^)]{2,40})\)\s*$/.test(title) && PERSON.test(title)) hit('npc', 2, 'role in the title')
  if (nameWords.length <= 4 && !/^the$/i.test(nameWords[0] ?? '') && nameWords.every((w) => /^[A-Z]/.test(w)) && /\b(he|she|his|her|him)\b/i.test(head.slice(0, 400)) && !LOCATION_TITLE.test(title) && !FACTION_TITLE.test(title))
    hit('npc', 1, 'a name, described with pronouns')

  if (QUEST_TITLE.test(title)) hit('quest', 3, 'quest word in the title')
  const questHits = head.match(new RegExp(QUEST_BODY.source, 'gi'))?.length ?? 0
  if (questHits) hit('quest', Math.min(3, questHits + 1), 'reward / objective wording')

  if (AREA_KEY.test(title)) hit('location', 4, 'numbered map area')
  if (LOCATION_TITLE.test(title)) hit('location', 3, 'place word in the title')
  else if (PLACE_NAME.test(name)) hit('location', 2, 'a place name')
  if (/\b(population|located|lies|stands|entrance|walls|doors?|ceiling|corridor|north|south|east|west|overlooks?|guards?|guarding|garrisoned|built|ruined|abandoned|collapsed|travell?ers|visitors|inhabited|perched|nestled|sprawl(?:s|ing)?|surrounded|situated|(?:at|on) the (?:edge|foot|banks?|shores?) of)\b/i.test(head)) hit('location', 1, 'describes a place')

  if (FACTION_TITLE.test(title)) hit('faction', 3, 'faction word in the title')
  if (/\b(members?|leader|headquarters|recruits?)\b/i.test(head)) hit('faction', 1, 'members / leadership')

  // Gods: "Tymora, Goddess of Luck", "Domains: Trickery", "worshipped by sailors".
  // Not "Shrine of Pelor, the Sun God" or "Temple of the God of Storms": those are places named after a god.
  const lead = name.split(',')[0]!
  const named = !LOCATION_TITLE.test(lead) && !FACTION_TITLE.test(lead) && !SHOP_TITLE.test(lead)
  const firstName = name.replace(/^(?:the|a|an)\s+/i, '').split(/[\s,]+/)[0] ?? ''
  if (named && (/,\s*(?:the\s+)?(?:[\w'-]+\s+){0,3}(?:god|goddess|deity|demigod|demigoddess)\b/i.test(title) || /^(?:the\s+)?(?:(?!of\b)[\w'-]+\s+){0,2}(?:god|goddess|deity) of\b/i.test(title)))
    hit('deity', 4, 'a god in the title')
  else if (named && firstName && new RegExp(`^(?:the\\s+)?${escapeRe(firstName)}\\b[^.]{0,40}?,\\s+(?:the\\s+)?(?:[\\w'-]+\\s+){0,3}(?:god|goddess|deity|demigod)\\s+of\\b`, 'i').test(head))
    hit('deity', 4, 'introduced as a god')
  const deityLabels = lines.filter((l) => DEITY_LABEL.test(l)).length
  if (deityLabels) hit('deity', Math.min(4, deityLabels + 2), 'domains / holy symbol')
  if (scores.deity && /\b(worshipp?ed|worshipp?ers|prayers? to|clerics of|priests of|followers of|faithful of|holy symbol)\b/i.test(head)) hit('deity', 1, 'worship wording')

  if (SHOP_TITLE.test(title)) hit('shop', 4, 'shop word in the title')
  const priced = lines.filter((l) => /\b\d[\d,]*\s*(gp|sp|cp|pp)\b/.test(l)).length
  if (priced >= 3) hit('shop', 2, `${priced} priced lines`)

  // "History of the Forge", "The Legend of Greyford": lore about a place or people, whatever it names.
  if (/^(?:the\s+)?(?:history|legends?|lore|myths?|chronicles?|prophecy|tales?|story|origins?|founding|fall|rise)\s+of\b/i.test(title)) hit('lore', 4, 'history / legend of something')
  else if (LORE_TITLE.test(title)) hit('lore', 3, 'history / legend wording')

  const [best, score] = Object.entries(scores).sort((a, b) => b[1] - a[1])[0]!
  if (score === 0) {
    if (group) return { kind: group.kind, confidence: 'medium', reason: under }
    return { kind: 'lore', confidence: 'low', reason: 'no strong signals; kept as lore' }
  }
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
  /** The first heading names one entry (a note's own name), never the document's title. */
  entryTitle?: boolean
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

/** Adds a calendar read from a document: the calendar, its holidays and a lore page with its text. */
function addCalendar(result: AnalysisResult, cal: CalendarRead, blocks: DocBlock[]) {
  result.bundle.calendar = { calendar: cal.calendar, today: cal.today }
  result.bundle.events.push(...cal.events)
  const reason = ['Months and days read from the text', cal.today && 'with today’s date', cal.events.length && `${cal.events.length} holiday${cal.events.length === 1 ? '' : 's'}`].filter(Boolean).join(', ')
  result.notes.push({ name: cal.calendar.name, kind: 'calendar', confidence: cal.warnings.length ? 'medium' : 'high', reason: [reason, ...cal.warnings].join('. ') })
  const text = calendarPageText(blocks)
  if (text && !result.bundle.wiki.some((w) => w.title.toLowerCase() === cal.calendar.name.toLowerCase()))
    result.bundle.wiki.push({ title: cal.calendar.name, type: 'lore', parent: null, fields: { category: 'Culture' }, tags: ['calendar'], content: text, inventory: [] })
}

/** A timeline's introduction (text before its first dated line) stays as a history lore page, unless it is a line or two. */
function addTimelineIntro(result: AnalysisResult, title: string, text: string) {
  if (text.trim().length < 80 || result.bundle.wiki.some((w) => w.title.toLowerCase() === title.toLowerCase())) return
  result.bundle.wiki.push({ title, type: 'lore', parent: null, fields: { category: 'History' }, tags: ['timeline'], content: text, inventory: [] })
}

/**
 * Turns document blocks into a bundle. A rules document (see `houseRulesFromBlocks`) becomes house
 * rules only, with their settings read from the text; a "House Rules" section inside another
 * document is read the same way and left out of the pages. A calendar document becomes the
 * campaign's calendar (plus a page with its text); a calendar section inside another document too.
 * A timeline document, or a timeline section ("Timeline", "Chronology"), becomes World History.
 */
export function analyzeDocument(blocks: DocBlock[], name = '', opts: AnalyzeOptions = {}): AnalysisResult {
  const asRules = houseRulesFromBlocks(blocks, { fileName: name })
  if (asRules.isRulesDocument) {
    const bundle = emptyBundle(name)
    bundle.houseRules = asRules.rules
    const result: AnalysisResult = { bundle, notes: asRules.notes.map((n) => ({ ...n, kind: 'houseRule' as const })) }
    addRecipes(result, asRules.recipes)
    return result
  }
  if (isCalendarDocument(blocks, name)) {
    const cal = calendarFromBlocks(blocks, { name: name.replace(/\.[a-z0-9]+$/i, '') })
    if (cal) {
      const result: AnalysisResult = { bundle: emptyBundle(name), notes: [] }
      addCalendar(result, cal, blocks)
      return result
    }
  }
  if (isTimelineDocument(blocks, name)) {
    const read = timelineDocument(blocks)
    if (read.history.length >= 2) {
      const result: AnalysisResult = { bundle: emptyBundle(name), notes: [] }
      result.bundle.history = read.history
      addTimelineIntro(result, read.title || 'Timeline', read.intro)
      return result
    }
  }
  const { sections, rest: withoutRules } = splitHouseRuleSections(blocks)
  let rest = sections.length ? withoutRules : blocks
  // Recipe tables: one recipe page per row (recipes written as labelled lines are classified with the other sections).
  const recipeTables = splitRecipes(rest)
  if (recipeTables.recipes.length) rest = recipeTables.rest
  const calendarPart = splitCalendarSections(rest)
  if (calendarPart.calendar) rest = calendarPart.rest
  // Timeline sections ("Timeline", "Chronology", "World History") become World History entries.
  const timeline = splitTimelineSections(rest)
  if (timeline.history.length) rest = timeline.rest
  const result = analyzeContent(rest, name, opts)
  if (calendarPart.calendar) addCalendar(result, calendarPart.calendar, calendarPart.sections)
  result.bundle.history.push(...timeline.history)
  for (const intro of timeline.intros) addTimelineIntro(result, intro.title, intro.text)
  addRecipes(result, recipeTables.recipes)
  for (const section of sections) {
    const found = houseRulesFromBlocks(section)
    result.bundle.houseRules.push(...found.rules)
    result.notes.push(...found.notes.map((n) => ({ ...n, kind: 'houseRule' as const })))
    addRecipes(result, found.recipes)
  }
  return result
}

/** Recipe pages read from tables or labelled sections (a name already taken keeps the first). */
function addRecipes(result: AnalysisResult, recipes: BundleWikiPage[]) {
  for (const r of recipes) {
    if (result.bundle.wiki.some((w) => w.type === 'recipe' && w.title.toLowerCase() === r.title.toLowerCase())) continue
    result.bundle.wiki.push(r)
    const read = ['materials', r.fields.blocks && 'work', r.fields.dc && 'DC', r.fields.profession && 'profession'].filter(Boolean).join(', ')
    result.notes.push({ name: r.title, kind: 'recipe', confidence: r.fields.materials ? 'high' : 'medium', reason: `${r.content ? 'Labelled recipe lines' : 'A row of a recipe table'} (${read})` })
  }
}

const STAT_PARTS: Record<string, 'traits' | 'actions' | 'bonusActions' | 'reactions' | 'legendaryActions'> = {
  traits: 'traits',
  actions: 'actions',
  'bonus actions': 'bonusActions',
  reactions: 'reactions',
  'legendary actions': 'legendaryActions'
}

/** Parts found right after a stat block that stopped early: actions and reactions join its lists, anything else its notes. */
function addStatParts(creature: BundleCreature, parts: { title: string; lines: Line[] }[]) {
  const stats = creature.stats!
  for (const part of parts) {
    const slot = STAT_PARTS[part.title.toLowerCase()]
    if (!slot) {
      const text = toMarkdown(part.lines)
      if (text) creature.notes = [creature.notes, `### ${part.title}`, text].filter(Boolean).join('\n\n')
      continue
    }
    let current: StatEntry | null = null
    const push = () => {
      if (current && (current.name || current.desc.trim())) stats[slot].push({ name: current.name, desc: current.desc.trim() })
      current = null
    }
    for (const l of part.lines) {
      const text = cleanStatText(l.text)
      if (slot === 'legendaryActions' && !current) {
        const count = /can take (\d+) legendary actions|Legendary Action Uses:\s*(\d+)/i.exec(text)
        if (count) {
          stats.legendaryCount = Number(count[1] ?? count[2])
          continue
        }
      }
      if (l.sub) {
        push()
        current = { name: text.replace(/[.:]\s*$/, ''), desc: '' }
        continue
      }
      const start = entryStart(text)
      if (start) {
        push()
        current = { name: start.name, desc: start.rest }
      } else if (current) current.desc += (current.desc ? ' ' : '') + text
      else current = { name: '', desc: text }
    }
    push()
  }
}

function analyzeContent(blocks: DocBlock[], name: string, opts: AnalyzeOptions): AnalysisResult {
  const bundle = emptyBundle(name)
  const notes: AnalysisNote[] = []

  const split: Line[] = blocks.flatMap((b, block) =>
    b.text
      .split('\n')
      .map((t) => t.trim())
      .filter(Boolean)
      .map((text) => ({ text, level: b.level, block }))
  )
  // "Armor Class" / "Hit Points" alone with the number on the next line (label and value cells of a PDF or table).
  const lines: Line[] = []
  for (let k = 0; k < split.length; k++) {
    const l = split[k]!
    const next = split[k + 1]
    if (next && /^(?:armou?r class|ac|hit points|hp)\s*[:=]?$/i.test(cleanStatText(l.text)) && /^\d/.test(cleanStatText(next.text))) {
      lines.push({ ...l, text: `${cleanStatText(l.text).replace(/[:=]$/, '')} ${next.text}` })
      k++
    } else lines.push(l)
  }

  // 1. Stat blocks.
  const used = new Set<number>()
  const statBlocks: { name: string; stats: StatBlock; start: number; end: number }[] = []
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
    statBlocks.push({ name: tidyTitle(nm || 'Unnamed creature'), stats: parsed.stats, start, end: start + Math.max(1, parsed.length) })
  }

  // 2. Sections from the remaining lines. Group headings ("Magic Items", "Bestiary") and the document's title
  // hold entries; detail sub-headings ("History", "Population") stay inside the entry above them; an item
  // written inline ("Name. Wondrous item, rare. Text…") starts an entry of its own.
  const headingLevels = lines.filter((l, i) => l.level > 0 && !used.has(i)).map((l) => l.level)
  const firstHeading = lines.findIndex((l, i) => l.level > 0 && !used.has(i))
  const top = headingLevels.length ? Math.min(...headingLevels) : 0
  // The document's title: the first heading, at the top level, when it is the only one there and reads as a
  // title ("Campaign Notes: …"; a lone "Phandalin" over its people and places is an entry), when every other
  // top-level heading names a group ("Locations", "Magic Items"), or when it repeats the file's name.
  const topOthers = lines.filter((l, i) => i !== firstHeading && !used.has(i) && l.level > 0 && l.level === top)
  const plain = (t: string) => t.toLowerCase().replace(/\.[a-z0-9]{1,5}$/, '').replace(/[^a-z0-9]+/g, ' ').trim()
  const titleFirst =
    !opts.entryTitle &&
    firstHeading >= 0 &&
    lines[firstHeading]!.level === top &&
    groupKind(lines[firstHeading]!.text) === null &&
    ((headingLevels.length >= 3 && topOthers.length === 0 && DOC_TITLE.test(lines[firstHeading]!.text)) ||
      (topOthers.length >= 2 && topOthers.every((l) => groupKind(l.text) !== null)) ||
      (!!name && plain(lines[firstHeading]!.text) === plain(name)))
  const docTitleAt = titleFirst ? firstHeading : -1
  const sections: Section[] = []
  const stack: { title: string; level: number; sec: Section }[] = []
  let cur: Section | null = null
  const groupOf = (path: { title: string; sec: Section }[]): Section['group'] => {
    for (let k = path.length - 1; k >= 0; k--) {
      const g = path[k]!.sec.container ? groupKind(path[k]!.title) : null
      if (g) return { kind: g, heading: path[k]!.title }
    }
    return undefined
  }
  // After a part heading ("Actions", "Attunement"), deeper headings (action names) stay in that entry too.
  let partOf: { sec: Section; level: number } | null = null
  // Parts right after a stat block ("Actions" where the block stopped early) go back to that creature.
  const tails: { block: (typeof statBlocks)[number]; level: number; parts: { title: string; lines: Line[] }[] }[] = []
  let tail: (typeof tails)[number] | null = null
  let lastSeen = -1
  lines.forEach((line, idx) => {
    if (used.has(idx)) return
    const prevSeen = lastSeen
    lastSeen = idx
    const bare = line.text.replace(/[:.]\s*$/, '').trim()
    // Score rows ("22 (+6) 9 (-1)", "8 (-1)") and ability names set in a heading's font are text, not titles.
    const l = line.level > 0 && (!/[A-Za-z]{2}/.test(bare) || SCORE_ROW_RE.test(cleanStatText(bare)) || /^(?:(?:STR|DEX|CON|INT|WIS|CHA)\s*)+$/.test(bare)) ? { ...line, level: 0 } : line
    if (tail) {
      if (l.level > 0 && PART_TITLE.test(bare)) {
        tail.parts.push({ title: bare, lines: [] })
        return
      }
      if (l.level === 0 || l.level > tail.level) {
        tail.parts[tail.parts.length - 1]!.lines.push(l.level > 0 ? { ...l, level: 0, sub: l.level } : l)
        return
      }
      tail = null
    }
    if (l.level > 0 && PART_TITLE.test(bare)) {
      const block = statBlocks.find((b) => b.end > prevSeen && b.end <= idx)
      if (block) {
        tail = { block, level: l.level, parts: [{ title: bare, lines: [] }] }
        tails.push(tail)
        partOf = null
        return
      }
    }
    if (l.level > 0 && partOf && l.level > partOf.level) {
      partOf.sec.lines.push({ text: l.text, level: 0, block: l.block, sub: l.level })
      cur = partOf.sec
      return
    }
    if (l.level > 0) partOf = null
    if (l.level > 0 && PART_TITLE.test(bare)) {
      // Never an entry of its own: part of the entry above, or plain text under a group heading.
      if (cur && !cur.container) {
        cur.lines.push({ text: l.text, level: 0, block: l.block, sub: l.level })
        partOf = { sec: cur, level: l.level }
      } else if (cur) cur.lines.push({ ...l, level: 0 })
      if (cur) return
    }
    if (l.level > 0) {
      // Consecutive heading lines of one block form one title.
      if (cur && cur.lines.length === 0 && cur.level === l.level && lines[idx - 1]?.block === l.block && !cur.container) {
        cur.title = tidyTitle(`${cur.title} ${l.text}`)
        stack[stack.length - 1]!.title = cur.title
        return
      }
      while (stack.length && stack[stack.length - 1]!.level >= l.level) stack.pop()
      const parent = stack[stack.length - 1]?.sec
      if (parent && !parent.container && DETAIL_TITLE.test(l.text.replace(/[:.]\s*$/, '').trim())) {
        parent.lines.push({ text: l.text, level: 0, block: l.block, sub: l.level })
        cur = parent
        return
      }
      const isGroup = idx === docTitleAt || groupKind(l.text) !== null
      cur = { title: tidyTitle(l.text), level: l.level, path: stack.map((s) => s.title), lines: [], group: groupOf(stack), container: isGroup }
      stack.push({ title: cur.title, level: l.level, sec: cur })
      sections.push(cur)
    } else {
      // "Name⏎Wondrous item, rare" without heading formatting: a short title line opening its block, then a type line.
      const below = lines[idx + 1]
      const opens = lines[idx - 1]?.block !== l.block
      // Not right under a heading with no text yet: there the short line is the item's look ("Two grey pellets").
      const freshHeading = !!cur && cur.level > 0 && !cur.container && cur.lines.length === 0
      if (
        opens && !freshHeading && below && !used.has(idx + 1) && below.level === 0 &&
        l.text.length <= 60 && /^[A-Z]/.test(l.text) && !/[.:;,!?]$/.test(l.text) && l.text.split(/\s+/).length <= 8 && !itemTypeLine(l.text) &&
        wholeItemLine(below.text)
      ) {
        cur = { title: tidyTitle(l.text), level: (stack[stack.length - 1]?.level ?? 0) + 1, path: stack.map((s) => s.title), lines: [], group: groupOf(stack) }
        sections.push(cur)
        return
      }
      const inline = /^([A-Z][^.:!?]{1,60}?)[.:]\s+(.+)$/.exec(l.text)
      const item = inline ? itemTypeLine(inline[2]!) : null
      if (inline && item && !/\b(?:is|are|was|were|has|have)\b/.test(inline[1]!)) {
        const rest = inline[2]!.slice(item.length).replace(/^\s*[.;,]\s*/, '')
        cur = { title: tidyTitle(inline[1]!), level: (stack[stack.length - 1]?.level ?? 0) + 1, path: stack.map((s) => s.title), lines: [], group: groupOf(stack) }
        cur.lines.push({ text: inline[2]!.slice(0, item.length), level: 0, block: l.block })
        if (rest) cur.lines.push({ text: rest, level: 0, block: l.block })
        sections.push(cur)
        return
      }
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
  for (const t of tails) {
    const creature = bundle.creatures.find((c) => key(c.name) === key(t.block.name))
    if (creature?.stats) addStatParts(creature, t.parts)
  }

  // 4. Classify the remaining sections.
  // Group headings and the title keep their own text as a lore page only when there's a real introduction;
  // short sections of an entry's own are kept (they used to be dropped), unless nothing at all points to a kind.
  const classified = sections
    .filter((s) => !consumedSections.has(s))
    .map((s) => ({ sec: s, body: toMarkdown(s.lines) }))
    .filter(({ sec, body }) => body.length >= (sec.container ? 120 : 1))
    .map((x) => ({ ...x, c: x.sec.container ? ({ kind: 'lore', confidence: 'low', reason: 'introduction of the document or a group of entries' } as Classified) : classify(x.sec, x.body) }))
    .filter(({ body, c }) => body.length >= 20 || c.kind !== 'lore' || c.confidence !== 'low')

  const npcNames = [...bundle.creatures.map((c) => c.name), ...classified.filter((x) => x.c.kind === 'npc').map((x) => x.sec.title.replace(/\s*\(.*\)\s*$/, '').trim())]
  const locationTitles = new Set(classified.filter((x) => x.c.kind === 'location').map((x) => key(x.sec.title)))

  for (const { sec, body, c } of classified) {
    const title = sec.title.replace(/\s+/g, ' ').trim()
    if (c.kind === 'npc' || c.kind === 'monster') {
      const rp = extractRoleplay(sec)
      const nm = title.replace(/\s*\(.*\)\s*$/, '').trim()
      if (bundle.creatures.some((x) => key(x.name) === key(nm))) continue
      bundle.creatures.push({ name: nm, kind: c.kind, roleplay: rp.roleplay, stats: null, notes: toMarkdown(rp.rest), tags: [] })
      notes.push({ name: nm, kind: c.kind, confidence: c.confidence, reason: c.reason })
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
      } else if (c.kind === 'item' && c.item) {
        const it = c.item
        const usedLines = new Set(it.used.map((k) => sec.lines.indexOf(sec.lines.filter((l) => !l.sub && l.text.trim())[k]!)))
        const rest = sec.lines.filter((_, i) => !usedLines.has(i))
        const extra = extractFields('item', rest)
        page.title = it.title.replace(/\s+/g, ' ').trim() || title
        page.fields = {
          ...extra.fields,
          ...(it.itemType ? { itemType: it.itemType } : {}),
          ...(it.rarity ? { rarity: it.rarity } : {}),
          ...(it.attunement ? { attunement: it.attunement } : {})
        }
        page.content = toMarkdown(rest.filter((_, i) => !extra.used.has(i)))
      } else if (c.kind === 'location') {
        const found = extractFields('location', sec.lines)
        page.fields = found.fields
        const kind = found.fields.kind || locationKind(title, true) || locationKind(firstSentences(body, 160))
        if (kind) page.fields.kind = kind
        page.content = toMarkdown(sec.lines.filter((_, i) => !found.used.has(i)))
        const parent = [...sec.path].reverse().find((p) => locationTitles.has(key(p)))
        page.parent = parent ?? null
      } else if (c.kind === 'faction' || c.kind === 'lore' || c.kind === 'deity') {
        const found = extractFields(c.kind, sec.lines)
        page.fields = found.fields
        if (c.kind === 'lore' && !page.fields.category) {
          const cat = LORE_CATEGORIES.find(([re]) => re.test(title))?.[1]
          if (cat) page.fields.category = cat
        }
        if (c.kind === 'faction' && !page.fields.kind) {
          const kind = factionKind(title) || factionKind(firstSentences(body, 160))
          if (kind) page.fields.kind = kind
        }
        if (c.kind === 'deity') {
          // "Tymora, Goddess of Luck" → the page "Tymora", known as "Goddess of Luck".
          const m = /^([^,]{2,40}),\s+(.{3,60})$/.exec(title)
          if (m && m[1]!.trim().split(/\s+/).length <= 3) {
            page.title = m[1]!.trim()
            if (!page.fields.epithet) page.fields.epithet = m[2]!.trim()
          }
          if (!page.fields.rank) {
            const rank = deityRank(title) || deityRank(firstSentences(body, 200))
            if (rank) page.fields.rank = rank
          }
        }
        page.content = toMarkdown(sec.lines.filter((_, i) => !found.used.has(i)))
      } else if (c.kind === 'shop') {
        const found = extractFields('shop', sec.lines)
        page.fields = found.fields
        page.content = toMarkdown(sec.lines.filter((_, i) => !found.used.has(i)))
        page.inventory = sec.lines
          .map((l) => /^[-•▪◦*]?\s*(.{2,60}?)\s*[.…:|–-]*\s*(\d[\d,]*\s*(?:gp|sp|cp|pp))\b/.exec(l.text.trim()))
          .filter((m): m is RegExpExecArray => !!m)
          .map((m) => ({ name: m[1]!.trim(), price: m[2]!.replace(/\s+/g, ' '), qty: '', notes: '' }))
          .slice(0, 100)
      }
      // "Religions" over a group → Kind: Religious organization; "Cities" → City; "Demigods" → Demigod.
      if (sec.group && !c.homebrew) {
        const byHeading = fieldsOfWord(sec.group.heading.replace(/[:.]\s*$/, '').trim(), page.type as NoteKind)
        for (const [k, v] of Object.entries(byHeading)) if (!page.fields[k]) page.fields[k] = v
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
    if (c.kind === 'npc' || c.kind === 'monster' || c.kind === 'table' || c.kind === 'item' || c.kind === 'shop') continue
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
