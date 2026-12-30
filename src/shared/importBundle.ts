/**
 * The RealmForge import bundle (`.rforge.json`): one JSON file holding wiki pages, NPCs and
 * monsters (with stat blocks), quests, random tables and maps (with pins and zones).
 *
 * Campaign content (quests, player characters, encounters, calendar events, lore reactions
 * to PCs or on quests) needs an open campaign; the rest is world content.
 *
 * Every import path produces this shape: a bundle written by Claude in a chat, the offline
 * PDF/DOCX analyzer and the optional Claude API analysis. `normalizeBundle()` is the single
 * gatekeeper: it accepts loosely-typed JSON, drops what it can't use and reports why.
 *
 * Cross references are by **name** (`giver`, `parent`, `link`, `table`, `[[Name]]` in text)
 * and are resolved when the bundle is applied.
 */
import {
  ABILITIES,
  CREATURE_SIZES,
  CREATURE_SIZES_35,
  type AbilityKey,
  type StatBlock,
  type StatBlock35,
  type StatEntry,
  emptyStatBlock,
  emptyStatBlock35Lines
} from './statblock'
import { homebrewFieldsFrom } from './homebrew'
import type { CalendarConfig } from './calendar'
import { HISTORY_PRECISIONS, type HistoryKind, type HistoryPrecision } from './history'
import { normalizeBundleCalendar, type BundleCalendar } from './calendarImport'
import { ATTITUDES, PIN_CATEGORIES, QUEST_STATUSES, REACTION_SOURCES, REACTION_TRIGGERS, WIKI_TYPES, emptyRoleplay } from './domain'
import type { Attitude, Coins, GridType, MapFootprint, MapLayer, MapLighting, PinCategory, QuestStatus, ReactionSourceKind, ReactionTrigger, Roleplay, VttData, WikiType } from './domain'
import { normalizeVtt, readMapLighting } from './walls'
import { parseCompendiumId } from './compendium'
import type { GameRules } from './domain'
import { ABILITY_SCORE_LIMIT, HOUSE_RULE_KINDS, HOUSE_RULE_META, isHouseRuleKind, normalizeEditions, normalizeParams, type HouseRuleKind, type HouseRuleParams } from './houseRules'
import { normalizeCharacterProfessions, normalizeZoneResources, type CharacterProfession, type ZoneResource } from './professions'
import { OVERLAY_SCHEMA, isOverlayPack, newOverlayState, normalizeOverlayState, readOverlayPack, type CharacterOverlayState, type SpeciesOverlayDefinition } from './speciesOverlay'
import { normalizeFootprint, normalizeLayerZoom, readMapLayer } from './mapLayers'
import { defaultFloorName, FLOOR_MAX, FLOOR_MIN, normalizeAlign, readFloor, type FloorAlign } from './floors'

export const BUNDLE_FORMAT = 'realmforge'
export const BUNDLE_VERSION = 1
export const BUNDLE_EXTENSION = '.rforge.json'

/** Map images embedded in a bundle may be at most this large (decoded). */
export const MAX_BUNDLE_IMAGE_BYTES = 40 * 1024 * 1024

/**
 * A portrait (NPCs, monsters, player characters) or a handout's image: a PNG/JPEG/WebP/GIF data
 * URL, or an image file next to the bundle (`file`, a path inside its folder with `/`, read when
 * the bundle is opened, so the review and the import only ever see data URLs).
 */
export type BundlePicture = { dataUrl: string } | { file: string }

/** Data URLs a portrait or handout image may be. */
export const PICTURE_DATA_URL = /^data:image\/(png|jpeg|webp|gif);base64,/i

export interface BundleWikiPage {
  title: string
  type: WikiType
  /** Title of the page this one is nested under. */
  parent: string | null
  fields: Record<string, string>
  tags: string[]
  /** Light markdown, see `markdownToDoc()`. */
  content: string
  /** Shops only. */
  inventory: { name: string; price: string; qty: string; notes: string }[]
}

export interface BundleCreature {
  name: string
  kind: 'npc' | 'monster'
  roleplay: Roleplay
  /** null = roleplay-only NPC. */
  stats: StatBlock | null
  notes: string
  tags: string[]
  /** Species adjustment overlay (by the pack's id, with the NPC's total level). */
  overlay?: CharacterOverlayState | null
  /** Portrait: an image file next to the bundle or a data URL. */
  portrait?: BundlePicture | null
  /**
   * Only the portrait is imported, onto the world's NPC or monster of this name, if it has none
   * yet (the import review sets this for entries the world already has).
   */
  portraitOnly?: boolean
}

export interface BundleQuest {
  title: string
  status: QuestStatus
  summary: string
  /** Name of the NPC who gives the quest. */
  giver: string | null
  stages: { text: string; hidden: boolean }[]
  rewards: string
  xp: number | null
  notes: string
  /** On the players' quest board (the party already knows about it). */
  playerVisible: boolean
}

export interface BundleTable {
  name: string
  /** e.g. "1d6"; empty = 1d(total of the weights). */
  dice: string
  folder: string
  description: string
  entries: { text: string; weight: number }[]
}

export interface BundlePin {
  /** Map image pixels from the top-left corner. */
  x: number
  y: number
  title: string
  category: PinCategory
  description: string
  playerVisible: boolean
  /** Name of a wiki page, NPC, quest, table or another map in the bundle (or already in the world). */
  link: string | null
  /** null = default for the category (location/shop/npc shared by the world, others campaign-only). */
  campaignOnly: boolean | null
  /** Layer the marker shows at (world, region, local, place, site); null = at every zoom. */
  layer?: MapLayer | null
  /** When it is on the map (Phase 23): dates in the world calendar, an era, later versions. */
  from?: BundleMarkerDate | null
  until?: BundleMarkerDate | null
  era?: string | null
  versions?: BundlePinVersion[]
}

/**
 * A date of a bundle pin or zone, read in the world calendar when imported: a year, then optionally a month
 * (its name, or its number from 1; '' = the whole year) and a day.
 */
export interface BundleMarkerDate {
  year: number
  month: string
  day: number | null
}

/** A later version of a pin: from a date, the fields that change (or `removed`: the pin is gone from then). */
export type BundlePinVersion = { from: BundleMarkerDate; removed: boolean } & Partial<
  Pick<BundlePin, 'x' | 'y' | 'title' | 'category' | 'description' | 'playerVisible' | 'link' | 'layer'>
>
export type BundleZoneVersion = { from: BundleMarkerDate; removed: boolean } & Partial<
  Pick<BundleZone, 'name' | 'points' | 'color' | 'notes' | 'playerVisible' | 'table' | 'resources'>
>

/** Most later versions a bundle pin or zone may have. */
export const MAX_BUNDLE_VERSIONS = 50

/**
 * Reads a bundle date: a year (number or text, "1352", "1352 DR"), "Highsun 1352", "3 Highsun 1352",
 * "Highsun 3, 1352", "1352-03" / "1352-03-07", or `{ year, month, day }` with a month name or number from 1.
 */
export function readBundleMarkerDate(v: unknown): BundleMarkerDate | null {
  const year = (y: unknown) => {
    const n = typeof y === 'number' ? y : typeof y === 'string' && /^-?\d{1,7}$/.test(y.trim()) ? Number(y.trim()) : NaN
    return Number.isInteger(n) && Math.abs(n) <= 1_000_000 ? n : null
  }
  const dayOf = (d: unknown) => {
    const n = typeof d === 'number' ? d : typeof d === 'string' && /^\d{1,4}$/.test(d.trim()) ? Number(d.trim()) : NaN
    return Number.isInteger(n) && n >= 1 && n <= 1000 ? n : null
  }
  if (typeof v === 'number') {
    const y = year(v)
    return y === null ? null : { year: y, month: '', day: null }
  }
  if (isObj(v)) {
    const y = year(v.year)
    if (y === null) return null
    const m = typeof v.month === 'number' ? (Number.isInteger(v.month) && v.month >= 1 && v.month <= 100 ? String(v.month) : '') : str(v.month, 60)
    return { year: y, month: m, day: m ? dayOf(v.day) : null }
  }
  if (typeof v !== 'string') return null
  // A year suffix ("DR", "AD", "C.E.") after the year is dropped.
  const t = v.trim().replace(/\s+/g, ' ').replace(/(-?\d)\s*[A-Za-z][A-Za-z.]{0,4}$/, '$1').slice(0, 80)
  if (!t) return null
  let m: RegExpMatchArray | null
  if ((m = t.match(/^(-?\d{1,7})$/))) return { year: Number(m[1]), month: '', day: null }
  if ((m = t.match(/^(-?\d{1,7})-(\d{1,2})(?:-(\d{1,4}))?$/))) return { year: Number(m[1]), month: String(Number(m[2])), day: m[3] ? dayOf(m[3]) : null }
  if ((m = t.match(/^(\d{1,4})(?:st|nd|rd|th)?(?: of)? ([^\d,]+?),? (-?\d{1,7})$/i))) return { year: Number(m[3]), month: m[2]!.trim(), day: dayOf(m[1]) }
  if ((m = t.match(/^([^\d,]+?) (\d{1,4})(?:st|nd|rd|th)?, (-?\d{1,7})$/i))) return { year: Number(m[3]), month: m[1]!.trim(), day: dayOf(m[2]) }
  if ((m = t.match(/^([^\d,]+?),? (-?\d{1,7})$/))) return { year: Number(m[2]), month: m[1]!.trim(), day: null }
  return null
}

export interface BundleZone {
  name: string
  /** Flat polygon point list [x1, y1, x2, y2, ...] in map pixels. */
  points: number[]
  color: string
  notes: string
  playerVisible: boolean
  /** Name of the random table rolled in this zone. */
  table: string | null
  /** Default false: a world zone (Phase 23); true keeps it to the campaign being played. */
  campaignOnly: boolean
  /** Gathering resources found in the zone (profession, tier of the gathering house rule). */
  resources: ZoneResource[]
  from?: BundleMarkerDate | null
  until?: BundleMarkerDate | null
  era?: string | null
  versions?: BundleZoneVersion[]
}

/**
 * A bundle map's image. `file` is a path inside the bundle's folder (or the imported folder), with `/`.
 * `video` (Phase 25) is a map video RealmForge found and checked when it read the bundle or folder:
 * the token it gave the file, copied from disk at import (a token made up in a bundle names nothing).
 */
export type BundleMapImage = { svg: string } | { dataUrl: string } | { file: string } | { video: string }

/** A staged map video's token (see `BundleMapImage`). */
export const VIDEO_TOKEN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/

/** Longest image file reference a bundle may give. */
const MAX_IMAGE_FILE_REF = 400

/**
 * Cleans a bundle's image file reference: a file name or a relative path inside the bundle's folder
 * (backslashes read as `/`, a leading `./` dropped). Absolute paths, drive letters, `..`, hidden names
 * and web addresses give null.
 */
export function bundleImageFile(ref: string): string | null {
  const t = ref.trim().replace(/\\/g, '/').replace(/^(\.\/)+/, '')
  if (!t || t.length > MAX_IMAGE_FILE_REF || t.includes('\0')) return null
  if (t.startsWith('/') || /^[a-z][a-z0-9+.-]*:/i.test(t)) return null
  const parts = t.split('/')
  if (parts.some((p) => !p || p === '.' || p === '..' || p.startsWith('.'))) return null
  return parts.join('/')
}

/** Why an image file reference was refused (for a warning that starts with the entry's label). */
function fileRefProblem(ref: string): string {
  const shown = ref.trim().slice(0, 80)
  return /^[a-z][a-z0-9+.-]*:\/\//i.test(ref.trim())
    ? `"${shown}" is a web address; RealmForge works offline, so save the image next to the bundle and give its file name.`
    : `"${shown}" must be a file name or a path inside the bundle's folder (no drive letters or "..").`
}

/**
 * Reads a portrait or handout image from the first value given: a data URL or a file reference,
 * as a string or an object with `dataUrl` or `file` / `path` / `src`. Warns about what it can't use.
 */
function readPicture(label: string, warnings: string[], ...values: unknown[]): BundlePicture | null {
  for (const v of values) {
    const o = isObj(v) ? v : null
    const text = typeof v === 'string' ? v.trim() : ''
    const textOf = (...vs: unknown[]) => vs.find((x): x is string => typeof x === 'string' && x.trim() !== '')?.trim() ?? ''
    const dataUrl = textOf(o?.dataUrl, /^data:/i.test(text) ? text : '')
    if (dataUrl) {
      if (PICTURE_DATA_URL.test(dataUrl)) return { dataUrl }
      warnings.push(`${label}: its image must be a PNG, JPEG, WebP or GIF data URL or an image file next to the bundle.`)
      return null
    }
    const ref = textOf(o?.file, o?.path, o?.src, o?.imageFile, text)
    if (!ref) continue
    const file = bundleImageFile(ref)
    if (file) return { file }
    warnings.push(`${label}: ${fileRefProblem(ref)}`)
    return null
  }
  return null
}

/** A bundle NPC's or character's portrait fields (only those given). */
function portraitFields(c: Obj, label: string, warnings: string[]): { portrait?: BundlePicture; portraitOnly?: boolean } {
  const portrait = readPicture(label, warnings, c.portrait, c.portraitFile, c.picture, c.image, c.img)
  return { ...(portrait ? { portrait } : {}), ...(portrait && c.portraitOnly === true ? { portraitOnly: true } : {}) }
}

export interface BundleMap {
  name: string
  /**
   * The image: inline SVG markup, a PNG/JPEG/WebP data URL, or an image file next to the bundle
   * (`file`, read when the bundle is opened). null = no image: the entry updates the world's map
   * of the same name (its parent, layer, footprint and markers).
   */
  image: BundleMapImage | null
  /** Name of the parent map (for sub-maps). */
  parent: string | null
  /** Layer of the map (world, region, local, place, site); null = one closer in than its parent, if that has one. */
  layer?: MapLayer | null
  /** Where the map sits on its parent, in the parent's image pixels. */
  footprint?: MapFootprint | null
  /** Zoom from one layer to the next (default 2). */
  layerZoom?: number | null
  /**
   * Phase 24: the map is a floor of a building: the name of the building's main floor (a map in
   * this bundle or the world). The floor takes the main floor's parent and layer.
   */
  floorOf?: string | null
  /** Floor number (0 = ground, 1 = the floor above, -1 = the first basement); also on a main floor. */
  floor?: number | null
  /** What the floor is called ("Loft", "Wine cellar"); empty = "Floor 1", "Basement"… */
  floorName?: string
  /** Where the floor's image sits on the main floor's, in the main floor's pixels; null = the same pixels. */
  align?: FloorAlign | null
  /** Grid in the image's pixels (or `sceneSize`'s); offsets move the grid's first line from the corner. */
  grid: { type: GridType; size: number; visible: boolean; distancePerCell: number; unit: string; offsetX?: number; offsetY?: number } | null
  pins: BundlePin[]
  zones: BundleZone[]
  /** Phase 26: the light on the map (null = daylight, `dark`, `clock` = by the time of day); left out = not given. */
  lighting?: MapLighting | null
  /** Phase 26: whether walls and closed doors stop the party's sight (default yes); left out = not given. */
  wallsBlockSight?: boolean
  /** Phase 26: walls, doors and lights, in the image's pixels (or `sceneSize`'s). */
  walls?: VttData | null
  /** The picture size the walls and grid were drawn for (another tool's scene); null = the image's own pixels. */
  sceneSize?: { width: number; height: number } | null
}

/** A player character (campaign content), e.g. read from a D&D Beyond character sheet. */
export interface BundleCharacter {
  name: string
  player: string
  species: string
  /** e.g. "Wizard 5" or "Fighter 3 / Rogue 2". */
  classes: string
  /** null = from the classes, else 1. */
  level: number | null
  ac: number
  hpMax: number
  speed: number
  /** null = from Dexterity. */
  initiativeBonus: number | null
  /** null = 10 + Wisdom / Intelligence modifier. */
  passivePerception: number | null
  passiveInsight: number | null
  passiveInvestigation: number | null
  spellSaveDc: number | null
  senses: string
  abilities: Record<AbilityKey, number>
  xp: number
  coins: Coins
  notes: string
  /** Spells the character knows or prepared, by name (matched to the SRD compendium on import). */
  spells: BundleSpell[]
  /** Species adjustment overlay (by the pack's id). */
  overlay?: CharacterOverlayState | null
  /** Professions with their XP, gear and breakthroughs (the professions house rule). */
  professions?: CharacterProfession[]
  /** Portrait: an image file next to the bundle or a data URL. */
  portrait?: BundlePicture | null
  /** Only the portrait is imported, onto the open campaign's character of this name, if it has none yet. */
  portraitOnly?: boolean
}

/** A spell on a bundle character: `"Fireball"` or `{ "name": "Shield", "prepared": true }`. */
export interface BundleSpell {
  name: string
  /** 0 = cantrip; null = from the compendium (1 if the spell isn't in it). */
  level: number | null
  prepared: boolean
  /** null = from the compendium. */
  concentration: boolean | null
  /** Compendium id ("spell:5.2:fireball"), filled by the renderer when the name matches. */
  ref: string | null
}

/** One kind of foe in an encounter: "4 goblins". */
export interface BundleEncounterGroup {
  /** Creature name: matched to NPCs & monsters in the bundle or the world; else `stats` is used. */
  name: string
  count: number
  /** Stat block for creatures that aren't in the world (e.g. SRD monsters found during import). */
  stats: StatBlock | null
}

/** A prepared encounter (campaign content). */
export interface BundleEncounter {
  name: string
  creatures: BundleEncounterGroup[]
  notes: string
}

/** A calendar event (campaign content). */
export interface BundleEvent {
  title: string
  /** null = the campaign's current year. */
  year: number | null
  /** Month name (any unambiguous prefix) or 1-based number, in the campaign's calendar. */
  month: string
  day: number
  /** Repeats every year (holidays, birthdays). */
  yearly: boolean
  notes: string
}

/** A World History entry (world content). Months are names or 1-based numbers in the world calendar. */
export interface BundleHistoryEntry {
  title: string
  kind: HistoryKind
  /** How exactly an event is dated (eras and holidays: ignored). */
  precision: HistoryPrecision
  year: number | null
  month: string
  day: number | null
  /** Last year of an era or of an event that lasted years. */
  endYear: number | null
  /** The era an event is dated to when its year is unknown (an era of this bundle or of the world, by name). */
  era: string
  /** Markdown; `[[links]]` resolve like wiki content. */
  content: string
}

/** A player handout: text, or an image with a caption. */
export interface BundleHandout {
  title: string
  kind: 'text' | 'image'
  /** Shown to the players (the text, or the image's caption). */
  text: string
  /** DM-only notes. */
  notes: string
  /** Image handouts: an image file next to the bundle or a PNG/JPEG/WebP/GIF data URL. */
  image: BundlePicture | null
  /** true = only the open campaign has it; false = shared by the world. */
  campaignOnly: boolean
}

/**
 * A lore reaction: how an NPC, wiki page (place, faction…) or quest reacts to a PC, an item, a
 * spell, a school of magic, a damage type, a class, a species or a trait.
 */
export interface BundleReaction {
  /** Name of the NPC, wiki page or quest that reacts. */
  source: string
  /** Narrows the lookup; null = an NPC of that name, else a wiki page, else a quest. */
  sourceKind: ReactionSourceKind | null
  trigger: ReactionTrigger
  /** The PC's name, or the item, spell, school, damage type, class, species or trait. */
  target: string
  attitude: Attitude
  reaction: string
  check: string
}

/**
 * A house rule of the world (world content). Automated kinds carry the settings the app runs
 * them with; anything else is a `reference` rule. Applying a bundle updates a rule of the same
 * kind and title (single-valued kinds: the world's rule of that kind) instead of adding another.
 */
export interface BundleHouseRule {
  kind: HouseRuleKind
  title: string
  text: string
  params: HouseRuleParams
  /** Game rules it applies to; empty = every campaign. */
  editions: GameRules[]
}

export interface ImportBundle {
  format: typeof BUNDLE_FORMAT
  version: typeof BUNDLE_VERSION
  /** Shown in the review screen, e.g. the adventure's title. */
  name: string
  wiki: BundleWikiPage[]
  creatures: BundleCreature[]
  quests: BundleQuest[]
  tables: BundleTable[]
  maps: BundleMap[]
  characters: BundleCharacter[]
  encounters: BundleEncounter[]
  events: BundleEvent[]
  handouts: BundleHandout[]
  reactions: BundleReaction[]
  houseRules: BundleHouseRule[]
  /** Species adjustment overlays (`realmforge.species_overlay/1` definitions, checked). */
  overlays: SpeciesOverlayDefinition[]
  /** A calendar for the world (or only the open campaign: `scope`). */
  calendar?: BundleCalendar | null
  /** World History: dated events, eras and yearly holidays (world content). */
  history: BundleHistoryEntry[]
}

export function emptyBundle(name = ''): ImportBundle {
  return {
    format: BUNDLE_FORMAT,
    version: BUNDLE_VERSION,
    name,
    wiki: [],
    creatures: [],
    quests: [],
    tables: [],
    maps: [],
    characters: [],
    encounters: [],
    events: [],
    handouts: [],
    reactions: [],
    houseRules: [],
    overlays: [],
    calendar: null,
    history: []
  }
}

/** What `applyBundle` created. */
export interface BundleApplyResult {
  counts: {
    wiki: number
    creatures: number
    /** Portraits given to NPCs, monsters and characters already in the world or campaign. */
    portraits: number
    quests: number
    tables: number
    maps: number
    /** Maps already in the world that bundle entries updated (parent, layer, footprint, markers). */
    mapUpdates: number
    /** Maps that became floors of a building. */
    floors?: number
    pins: number
    zones: number
    characters: number
    encounters: number
    events: number
    handouts: number
    reactions: number
    houseRules: number
    overlays: number
    /** 1 when the calendar was replaced. */
    calendar: number
    /** World History entries added. */
    history: number
  }
  /** The open campaign's calendar after the import, when the bundle had one. */
  calendar?: CalendarConfig
  /** The world calendar after the import, when the bundle replaced it. */
  worldCalendar?: CalendarConfig
  /** Linkable entries created, in bundle order (wiki, creatures, quests, tables, maps, characters, encounters). */
  created: { kind: 'wiki' | 'creature' | 'quest' | 'table' | 'map' | 'character' | 'encounter'; id: string }[]
  warnings: string[]
}

/** Text extracted from a document, one block per paragraph (lines inside it split by "\n"). */
export interface DocBlock {
  text: string
  /** 0 = body text, 1–6 = heading level. */
  level: number
  /** Font size in points when known (PDF). */
  size?: number
  /** First page this block appears on (PDF). */
  page?: number
}

/* --------------------------------- normalize -------------------------------- */

type Obj = Record<string, unknown>
const isObj = (v: unknown): v is Obj => typeof v === 'object' && v !== null && !Array.isArray(v)
const arr = (v: unknown): unknown[] => (Array.isArray(v) ? v : [])

const MAX_TEXT = 200_000
function str(v: unknown, max = 2000): string {
  if (typeof v === 'number' && Number.isFinite(v)) return String(v)
  if (typeof v !== 'string') return ''
  return v.replace(/\0/g, '').trim().slice(0, max)
}
function longText(v: unknown): string {
  if (Array.isArray(v)) return v.map((x) => str(x, MAX_TEXT)).filter(Boolean).join('\n\n').slice(0, MAX_TEXT)
  return str(v, MAX_TEXT)
}
function num(v: unknown, fallback: number): number {
  const n = typeof v === 'string' ? Number(v.replace(/[,\s]/g, '')) : v
  return typeof n === 'number' && Number.isFinite(n) ? n : fallback
}
function bool(v: unknown, fallback: boolean): boolean {
  return typeof v === 'boolean' ? v : fallback
}
/** Other words bundles use for a wiki page's type. */
const WIKI_TYPE_ALIASES: Record<string, WikiType> = {
  god: 'deity', goddess: 'deity', deities: 'deity', gods: 'deity', divinity: 'deity', 'patron deity': 'deity',
  group: 'faction', organization: 'faction', organisation: 'faction', guild: 'faction', religion: 'faction', church: 'faction', order: 'faction',
  place: 'location', region: 'location', city: 'location', town: 'location', village: 'location', dungeon: 'location',
  'magic item': 'item', 'magic-item': 'item', race: 'species', history: 'lore', legend: 'lore',
  recipes: 'recipe', schematic: 'recipe', formula: 'recipe', blueprint: 'recipe', pattern: 'recipe', 'crafting recipe': 'recipe'
}
/** The field a type alias also names ("guild" → a faction of kind Guild, "city" → a location of kind City). */
const TYPE_ALIAS_FIELDS: Record<string, Record<string, string>> = {
  guild: { kind: 'Guild' }, religion: { kind: 'Religious organization' }, church: { kind: 'Religious organization' },
  region: { kind: 'Region' }, city: { kind: 'City' }, town: { kind: 'Town' }, village: { kind: 'Village' }, dungeon: { kind: 'Dungeon' },
  history: { category: 'History' }, legend: { category: 'Legend' }
}

/** `map[key]` for the map's own keys only ("constructor" is not a type word). */
const ownValue = <T>(map: Record<string, T>, key: string): T | undefined => (Object.prototype.hasOwnProperty.call(map, key) ? map[key] : undefined)

function oneOf<T extends string>(v: unknown, options: readonly T[], fallback: T): T {
  const s = str(v).toLowerCase().replace(/[\s_]+/g, '-')
  return (options as readonly string[]).includes(s) ? (s as T) : fallback
}
function strList(v: unknown, max = 30): string[] {
  const list = typeof v === 'string' ? v.split(',') : arr(v)
  return list.map((x) => str(x, 80)).filter(Boolean).slice(0, max)
}
const nameOrNull = (v: unknown): string | null => str(v, 200) || null

function statEntries(v: unknown): StatEntry[] {
  return arr(v)
    .map((e) => {
      if (typeof e === 'string') {
        const m = /^([^.:]{1,80})[.:]\s+([\s\S]+)$/.exec(e.trim())
        return m ? { name: m[1]!.trim(), desc: m[2]!.trim() } : { name: '', desc: e.trim() }
      }
      if (!isObj(e)) return null
      return { name: str(e.name, 200), desc: str(e.desc ?? e.description ?? e.text, 8000) }
    })
    .filter((e): e is StatEntry => !!e && (!!e.name || !!e.desc))
    .slice(0, 60)
}

const ABILITY_ALIASES: Record<string, AbilityKey> = {
  str: 'str', strength: 'str', dex: 'dex', dexterity: 'dex', con: 'con', constitution: 'con',
  int: 'int', intelligence: 'int', wis: 'wis', wisdom: 'wis', cha: 'cha', charisma: 'cha'
}

const saveOrNull = (v: unknown): number | null => (v === null || v === undefined || v === '—' || !Number.isFinite(num(v, NaN)) ? null : Math.round(num(v, 0)))

/** The 3.5e lines of a stat block (`stats.d35`). */
function normalizeD35(v: Record<string, unknown>, hpFormula: string, hp: number): StatBlock35 {
  const base = emptyStatBlock35Lines()
  const s = (key: keyof StatBlock35, max = 400) => str(v[key], max)
  // Lines a source leaves blank stay blank (shown as "—"); only missing ones get the default.
  const sOr = (key: keyof StatBlock35, max: number) => (typeof v[key] === 'string' ? s(key, max) : String(base[key]))
  return {
    hitDice: s('hitDice', 120) || (hpFormula ? `${hpFormula} (${hp} hp)` : `${hp} hp`),
    init: Math.round(num(v.init, 0)),
    touch: Math.round(num(v.touch, base.touch)),
    flatFooted: Math.round(num(v.flatFooted, base.flatFooted)),
    baseAttack: sOr('baseAttack', 40),
    grapple: sOr('grapple', 40),
    attack: s('attack', 1000),
    fullAttack: s('fullAttack', 1000),
    space: sOr('space', 40),
    reach: sOr('reach', 80),
    specialAttacks: s('specialAttacks', 1000),
    specialQualities: s('specialQualities', 1000),
    fort: saveOrNull(v.fort),
    ref: saveOrNull(v.ref),
    will: saveOrNull(v.will),
    feats: s('feats', 1000),
    environment: s('environment', 400),
    organization: s('organization', 1000),
    treasure: s('treasure', 400),
    advancement: s('advancement', 400),
    levelAdjustment: sOr('levelAdjustment', 40),
    nonabilities: ABILITIES.filter((a) => arr(v.nonabilities).some((x) => ABILITY_ALIASES[String(x).toLowerCase()] === a)),
    description: str(v.description, 20000)
  }
}

/** Accepts a partial / loosely-typed stat block and fills the gaps with sensible defaults. A `d35` object makes it a 3.5e block. */
export function normalizeStatBlock(v: unknown): StatBlock | null {
  if (!isObj(v)) return null
  const is35 = isObj(v.d35)
  const base = emptyStatBlock()
  const abilities = { ...base.abilities }
  const rawAbilities = isObj(v.abilities) ? v.abilities : v
  for (const [k, val] of Object.entries(rawAbilities)) {
    const key = ABILITY_ALIASES[k.toLowerCase()]
    // 3.5e scores go past 30 (and 0 marks an ability the creature lacks).
    if (key) abilities[key] = is35 ? Math.max(0, Math.min(99, Math.round(num(val, 10)))) : Math.max(1, Math.min(ABILITY_SCORE_LIMIT, Math.round(num(val, 10))))
  }
  const saves: StatBlock['saves'] = {}
  if (isObj(v.saves)) {
    for (const [k, val] of Object.entries(v.saves)) {
      const key = ABILITY_ALIASES[k.toLowerCase()]
      if (key && Number.isFinite(num(val, NaN))) saves[key] = Math.round(num(val, 0))
    }
  }
  const size = str(v.size)
  const cr = str(v.cr ?? v.challenge, is35 ? 60 : 10).replace(/^CR\s*/i, '')
  const sizes: readonly string[] = is35 ? CREATURE_SIZES_35 : CREATURE_SIZES
  const hp = Math.max(1, Math.round(num(v.hp, base.hp)))
  const hpFormula = str(v.hpFormula, 60)
  const out: StatBlock = {
    ...base,
    size: sizes.find((s) => s.toLowerCase() === size.toLowerCase()) ?? (size || base.size),
    type: str(v.type, 120) || base.type,
    alignment: str(v.alignment, 80) || base.alignment,
    ac: Math.max(0, Math.round(num(v.ac, base.ac))),
    acNote: str(v.acNote, 120),
    hp,
    hpFormula,
    speed: str(v.speed, 200) || base.speed,
    abilities,
    saves,
    skills: str(v.skills, 400),
    vulnerabilities: str(v.vulnerabilities, 400),
    resistances: str(v.resistances, 400),
    immunities: str(v.immunities, 400),
    conditionImmunities: str(v.conditionImmunities, 400),
    senses: str(v.senses, 400) || (is35 ? '' : base.senses),
    languages: str(v.languages, 400) || (is35 ? '' : base.languages),
    cr: is35 ? cr || '1' : /^(\d{1,2}|1\/[248])$/.test(cr) ? cr : base.cr,
    traits: statEntries(v.traits),
    actions: statEntries(v.actions),
    bonusActions: statEntries(v.bonusActions),
    reactions: statEntries(v.reactions),
    legendaryActions: statEntries(v.legendaryActions),
    legendaryCount: Math.max(0, Math.min(10, Math.round(num(v.legendaryCount, is35 ? 0 : base.legendaryCount))))
  }
  if (is35) {
    out.d35 = normalizeD35(v.d35 as Record<string, unknown>, hpFormula, hp)
    for (const a of out.d35.nonabilities) out.abilities[a] = 0
  }
  return out
}

function roleplay(v: unknown): Roleplay {
  const base = emptyRoleplay()
  if (!isObj(v)) return base
  const out = { ...base }
  for (const key of Object.keys(base) as (keyof Roleplay)[]) {
    if (key === 'status') out.status = oneOf(v.status, ['alive', 'dead', 'missing', 'unknown'], 'alive')
    else out[key] = str(v[key], 2000)
  }
  return out
}

function points(v: unknown): number[] {
  const list = arr(v)
  const flat = list.every((p) => Array.isArray(p))
    ? list.flatMap((p) => arr(p).slice(0, 2))
    : list.every((p) => isObj(p))
      ? list.flatMap((p) => [(p as Obj).x, (p as Obj).y])
      : list
  const nums = flat.map((n) => num(n, NaN))
  if (nums.some((n) => !Number.isFinite(n))) return []
  return nums.length % 2 === 0 ? nums.slice(0, 2000) : nums.slice(0, nums.length - 1)
}

const HEX = /^#[0-9a-f]{6}$/i

export interface NormalizeResult {
  bundle: ImportBundle
  warnings: string[]
}

/** Validates and cleans a bundle from JSON. Throws only when the input isn't a bundle at all. */
const HISTORY_KIND_WORDS: Record<string, HistoryKind> = {
  event: 'event', happening: 'event', battle: 'event', war: 'event', founding: 'event',
  era: 'era', age: 'era', epoch: 'era', period: 'era', reign: 'era', dynasty: 'era',
  holiday: 'holiday', festival: 'holiday', feast: 'holiday', 'holy day': 'holiday', celebration: 'holiday', observance: 'holiday'
}

/** A year from a number or text ("1371", "1371 DR", "-50", "Year 312"); null if there is none. */
export function yearOf(v: unknown): number | null {
  if (typeof v === 'number') return Number.isFinite(v) ? Math.round(v) : null
  if (typeof v !== 'string') return null
  const m = /(^|[^\d-])(-?\d{1,7})(?!\d)/.exec(v.replace(/,(?=\d{3})/g, ''))
  return m ? Number(m[2]) : null
}

/** A pin's or zone's dates, era and later versions (Phase 23); fields left out when the entry has none. */
function markerTime<V extends { from: BundleMarkerDate }>(
  o: Obj,
  version: (v: Obj) => Omit<V, 'from'>,
  warnings: string[],
  label: string
): { from?: BundleMarkerDate | null; until?: BundleMarkerDate | null; era?: string | null; versions?: V[] } {
  const out: { from?: BundleMarkerDate | null; until?: BundleMarkerDate | null; era?: string | null; versions?: V[] } = {}
  const date = (v: unknown, what: string) => {
    if (v === undefined || v === null || v === '') return null
    const d = readBundleMarkerDate(v)
    if (!d) warnings.push(`${label}: "${String(typeof v === 'object' ? JSON.stringify(v) : v).slice(0, 60)}" isn't a date ${what}; it was left out.`)
    return d
  }
  const from = date(o.from ?? o.validFrom ?? o.since ?? o.start, 'it starts')
  const until = date(o.until ?? o.validUntil ?? o.end ?? o.ends, 'it ends')
  const era = nameOrNull(o.era ?? o.during)
  if (from) out.from = from
  if (until) out.until = until
  if (era) out.era = era
  const list = arr(o.versions ?? o.changes).filter(isObj)
  const versions: V[] = []
  for (const v of list.slice(0, MAX_BUNDLE_VERSIONS)) {
    const at = date(v.from ?? v.validFrom ?? v.since ?? v.date ?? v.at, 'a version starts')
    if (!at) {
      if (v.from === undefined && v.validFrom === undefined && v.since === undefined && v.date === undefined && v.at === undefined)
        warnings.push(`${label}: a version without "from" was left out.`)
      continue
    }
    versions.push({ ...version(v), from: at } as V)
  }
  if (list.length > MAX_BUNDLE_VERSIONS) warnings.push(`${label}: only the first ${MAX_BUNDLE_VERSIONS} versions were kept.`)
  if (versions.length) out.versions = versions
  return out
}

/** Only the fields a version names: the rest stay as the version before had them. */
function pinVersion(v: Obj): Omit<BundlePinVersion, 'from'> {
  const out: Omit<BundlePinVersion, 'from'> = { removed: v.removed === true || v.gone === true }
  if (v.x !== undefined && Number.isFinite(Number(v.x))) out.x = Number(v.x)
  if (v.y !== undefined && Number.isFinite(Number(v.y))) out.y = Number(v.y)
  if (v.title !== undefined || v.name !== undefined) out.title = str(v.title ?? v.name, 200)
  if (v.category !== undefined) out.category = oneOf(v.category, PIN_CATEGORIES, 'location')
  if (v.description !== undefined) out.description = str(v.description, 4000)
  if (typeof v.playerVisible === 'boolean') out.playerVisible = v.playerVisible
  if (v.link !== undefined) out.link = nameOrNull(v.link)
  if (v.layer !== undefined || v.scale !== undefined || v.level !== undefined) out.layer = readMapLayer(v.layer ?? v.scale ?? v.level)
  return out
}

function zoneVersion(v: Obj): Omit<BundleZoneVersion, 'from'> {
  const out: Omit<BundleZoneVersion, 'from'> = { removed: v.removed === true || v.gone === true }
  if (v.name !== undefined) out.name = str(v.name, 200)
  if (v.points !== undefined) {
    const p = points(v.points)
    if (p.length >= 6) out.points = p
  }
  if (v.color !== undefined && HEX.test(str(v.color))) out.color = str(v.color).toLowerCase()
  if (v.notes !== undefined) out.notes = str(v.notes, 4000)
  if (typeof v.playerVisible === 'boolean') out.playerVisible = v.playerVisible
  if (v.table !== undefined) out.table = nameOrNull(v.table)
  if (v.resources !== undefined || v.gathering !== undefined) out.resources = normalizeZoneResources(v.resources ?? v.gathering)
  return out
}

/** One World History entry from a bundle, or the reason it was skipped. */
function historyEntry(h: unknown): BundleHistoryEntry | string {
  if (!isObj(h)) return 'Skipped a history entry that is not an object.'
  const title = str(h.title ?? h.name ?? h.event, 300)
  if (!title) return 'Skipped a history entry without a title.'
  const kindWord = str(h.kind ?? h.type, 40).toLowerCase()
  const kind: HistoryKind = ownValue(HISTORY_KIND_WORDS, kindWord) ?? (h.yearly === true || h.everyYear === true ? 'holiday' : 'event')
  const date = isObj(h.date) ? h.date : h
  const year = kind === 'holiday' ? null : yearOf(date.year ?? date.start ?? date.from ?? (typeof h.date === 'string' || typeof h.date === 'number' ? h.date : undefined))
  const month = str(date.month, 60)
  const dayN = Math.round(num(date.day, NaN))
  const day = dayN >= 1 && dayN <= 1000 ? dayN : null
  const endYear = yearOf(date.endYear ?? date.end ?? date.to ?? date.until ?? h.endYear)
  const era = str(h.era ?? date.era, 200)
  if (kind === 'holiday' && (!month || day === null)) return `Skipped holiday "${title}": it needs a month and a day.`
  const precisionWord = str(h.precision, 20).toLowerCase()
  // Holidays are dated to the day and eras by years; an event as exactly as it says, else by what it has.
  let precision: HistoryPrecision
  if (kind === 'holiday') precision = 'day'
  else if (kind === 'era') precision = 'year'
  else if ((HISTORY_PRECISIONS as readonly string[]).includes(precisionWord)) precision = precisionWord as HistoryPrecision
  else precision = year === null ? 'era' : month && day !== null ? 'day' : month ? 'month' : 'year'
  return { title, kind, precision, year, month, day, endYear, era, content: longText(h.content ?? h.description ?? h.text ?? h.notes ?? h.summary) }
}

/**
 * Phase 24: a map's `floors` list (each a map entry of its own) becomes entries after it that name
 * it in `floorOf`. A floor with no name is called after the building and its floor.
 */
function withNestedFloors(maps: unknown[], warnings: string[]): unknown[] {
  const out: unknown[] = []
  for (const m of maps) {
    out.push(m)
    if (!isObj(m) || !Array.isArray(m.floors)) continue
    const building = str(m.name, 200) || 'Imported map'
    for (const f of m.floors.slice(0, FLOOR_MAX - FLOOR_MIN)) {
      if (!isObj(f)) continue
      if (f.floors !== undefined) warnings.push(`Map "${building}": a floor can't have floors of its own, so its "floors" were left out.`)
      const n = readFloor(f.floor ?? f.storey ?? f.story)
      const label = typeof f.floorName === 'string' && f.floorName.trim() ? f.floorName.trim() : n !== null ? defaultFloorName(n) : 'Floor'
      const { floors: _floors, ...rest } = f
      out.push({ ...rest, name: str(f.name, 200) || `${building} – ${label}`, floorOf: building })
    }
  }
  return out
}

/** Phase 24: a bundle map's floor fields (`floorOf` / `building`, `floor` / `storey`, `floorName`, `align`). */
/**
 * Phase 26: a bundle map's light, whether walls block sight, and its walls, doors and lights (the
 * shape RealmForge keeps them in, or just a list of wall lines: `[[x1, y1, x2, y2, …], …]`).
 */
function wallFieldsOf(m: Record<string, unknown>): Pick<BundleMap, 'lighting' | 'wallsBlockSight' | 'walls' | 'sceneSize'> {
  const out: Pick<BundleMap, 'lighting' | 'wallsBlockSight' | 'walls' | 'sceneSize'> = {}
  const light = m.lighting ?? m.light
  if (light !== undefined) out.lighting = readMapLighting(light)
  if (typeof m.wallsBlockSight === 'boolean') out.wallsBlockSight = m.wallsBlockSight
  const raw = m.walls ?? m.vtt
  if (Array.isArray(raw)) {
    const v = normalizeVtt({ walls: raw.map((points) => ({ points })) })
    if (v && v.walls.length) out.walls = v
  } else if (isObj(raw)) {
    const v = normalizeVtt({ ...raw, portals: raw.portals ?? raw.doors })
    if (v && (v.walls.length || v.objectWalls.length || v.portals.length || v.lights.length)) out.walls = v
  }
  const size = isObj(m.sceneSize) ? m.sceneSize : null
  if (size && num(size.width, 0) > 0 && num(size.height, 0) > 0) out.sceneSize = { width: num(size.width, 0), height: num(size.height, 0) }
  return out
}

function floorFieldsOf(m: Record<string, unknown>, name: string, warnings: string[]): Pick<BundleMap, 'floorOf' | 'floor' | 'floorName' | 'align'> {
  const out: Pick<BundleMap, 'floorOf' | 'floor' | 'floorName' | 'align'> = {}
  const of = m.floorOf ?? m.building ?? m.floorsOf
  if (typeof of === 'string' && of.trim()) out.floorOf = of.trim().slice(0, 200)
  const given = m.floor ?? m.storey ?? m.story
  if (given !== undefined && given !== null && given !== '') {
    const n = readFloor(given)
    if (n === null) warnings.push(`Map "${name}": floor "${String(given).slice(0, 40)}" is not a floor number (0 = ground, 1 = up one, -1 = the first basement).`)
    else out.floor = n
  }
  const label = m.floorName ?? m.floorLabel
  if (typeof label === 'string' && label.trim()) out.floorName = label.trim().slice(0, 80)
  const align = m.align ?? m.floorAlign ?? m.alignment
  if (align !== undefined) out.align = normalizeAlign(align)
  return out
}

export function normalizeBundle(raw: unknown): NormalizeResult {
  // An overlay file (one definition or a list of them) is a bundle of overlays; `{ overlays }`
  // is read below like any bundle.
  if (Array.isArray(raw) ? isOverlayPack(raw) : isObj(raw) && raw.schema === OVERLAY_SCHEMA) {
    const pack = readOverlayPack(raw)
    const bundle = emptyBundle(isObj(raw) ? str(raw.name, 200) : '')
    bundle.overlays = pack.overlays
    return { bundle, warnings: [...pack.errors.map((e) => `Skipped: ${e}`), ...pack.warnings] }
  }
  if (!isObj(raw)) throw new Error('This file is not a RealmForge bundle (expected a JSON object).')
  const warnings: string[] = []
  if (raw.format !== undefined && raw.format !== BUNDLE_FORMAT) warnings.push(`Unknown format "${String(raw.format)}", reading it anyway.`)
  const version = num(raw.version, BUNDLE_VERSION)
  if (version > BUNDLE_VERSION) warnings.push(`Bundle version ${version} is newer than this app understands (${BUNDLE_VERSION}).`)

  const bundle = emptyBundle(str(raw.name, 200))

  // Accept a few friendly aliases so hand-written bundles still work.
  const wikiSources = [
    ...arr(raw.wiki),
    ...arr(raw.locations).map((x) => (isObj(x) ? { type: 'location', ...x } : x)),
    ...arr(raw.factions).map((x) => (isObj(x) ? { type: 'faction', ...x } : x)),
    ...arr(raw.lore).map((x) => (isObj(x) ? { type: 'lore', ...x } : x)),
    ...[...arr(raw.deities), ...arr(raw.gods)].map((x) => (isObj(x) ? { ...x, type: 'deity' } : x)),
    ...arr(raw.shops).map((x) => (isObj(x) ? { type: 'shop', ...x } : x)),
    ...arr(raw.items).map((x) => (isObj(x) ? { type: 'item', ...x } : x)),
    // Homebrew library entries (the entry's own `type` is a field of species, see homebrewFieldsFrom).
    ...arr(raw.spells).map((x) => (isObj(x) ? { ...x, type: 'spell' } : x)),
    ...arr(raw.classes).map((x) => (isObj(x) ? { ...x, type: 'class' } : x)),
    ...arr(raw.subclasses).map((x) => (isObj(x) ? { ...x, type: 'subclass' } : x)),
    ...arr(raw.species).map((x) => (isObj(x) ? { ...x, creatureType: x.creatureType ?? x.type, type: 'species' } : x)),
    ...arr(raw.feats).map((x) => (isObj(x) ? { ...x, type: 'feat' } : x)),
    ...arr(raw.recipes).map((x) => (isObj(x) ? { ...x, type: 'recipe' } : x))
  ]
  for (const w of wikiSources) {
    if (!isObj(w)) continue
    const title = str(w.title ?? w.name, 200)
    if (!title) {
      warnings.push('Skipped a wiki page without a title.')
      continue
    }
    const fields: Record<string, string> = {}
    if (isObj(w.fields)) for (const [k, val] of Object.entries(w.fields)) if (str(val)) fields[k.slice(0, 40)] = str(val, 400)
    const typeWord = str(w.type).toLowerCase()
    const type = oneOf(ownValue(WIKI_TYPE_ALIASES, typeWord) ?? w.type, WIKI_TYPES, 'lore')
    bundle.wiki.push({
      title,
      type,
      parent: nameOrNull(w.parent),
      fields: { ...ownValue(TYPE_ALIAS_FIELDS, typeWord), ...homebrewFieldsFrom(type, w, fields) },
      tags: strList(w.tags),
      content: longText(w.content ?? w.notes ?? w.description),
      inventory: arr(w.inventory)
        .filter(isObj)
        .map((i) => ({ name: str(i.name, 200), price: str(i.price, 60), qty: str(i.qty, 20), notes: str(i.notes, 400) }))
        .filter((i) => i.name)
        .slice(0, 300)
    })
  }

  const creatureSources = [
    ...arr(raw.creatures),
    ...arr(raw.npcs).map((x) => (isObj(x) ? { kind: 'npc', ...x } : x)),
    ...arr(raw.monsters).map((x) => (isObj(x) ? { kind: 'monster', ...x } : x))
  ]
  for (const c of creatureSources) {
    if (!isObj(c)) continue
    const name = str(c.name, 200)
    if (!name) {
      warnings.push('Skipped a creature without a name.')
      continue
    }
    const stats = normalizeStatBlock(c.stats ?? c.statBlock ?? c.statblock)
    const kind = oneOf(c.kind, ['npc', 'monster'] as const, stats && !c.roleplay ? 'monster' : 'npc')
    bundle.creatures.push({
      name,
      kind,
      roleplay: roleplay(c.roleplay),
      stats,
      notes: longText(c.notes ?? c.description),
      tags: strList(c.tags),
      ...overlayField(c, true),
      ...portraitFields(c, `${kind === 'npc' ? 'NPC' : 'Monster'} "${name}"`, warnings)
    })
  }

  for (const q of arr(raw.quests)) {
    if (!isObj(q)) continue
    const title = str(q.title ?? q.name, 200)
    if (!title) {
      warnings.push('Skipped a quest without a title.')
      continue
    }
    const xp = num(q.xp, NaN)
    bundle.quests.push({
      title,
      status: oneOf(q.status, QUEST_STATUSES, 'rumor'),
      summary: str(q.summary ?? q.hook, 600),
      giver: nameOrNull(q.giver),
      stages: arr(q.stages)
        .map((s) => (typeof s === 'string' ? { text: str(s, 600), hidden: false } : isObj(s) ? { text: str(s.text, 600), hidden: bool(s.hidden, false) } : null))
        .filter((s): s is { text: string; hidden: boolean } => !!s?.text)
        .slice(0, 50),
      rewards: str(q.rewards ?? q.reward, 600),
      xp: Number.isFinite(xp) && xp >= 0 ? Math.round(xp) : null,
      notes: longText(q.notes ?? q.description),
      playerVisible: bool(q.playerVisible ?? q.known, false)
    })
  }

  for (const t of arr(raw.tables)) {
    if (!isObj(t)) continue
    const name = str(t.name ?? t.title, 200)
    const entries = arr(t.entries)
      .map((e) => {
        if (typeof e === 'string') return { text: str(e, 1000), weight: 1 }
        if (!isObj(e)) return null
        let weight = Math.round(num(e.weight, 1))
        const range = /^(\d+)\s*[-–—]\s*(\d+)$/.exec(str(e.range, 20))
        if (range) weight = Number(range[2]) - Number(range[1]) + 1
        return { text: str(e.text ?? e.result, 1000), weight: Math.max(1, Math.min(1000, weight)) }
      })
      .filter((e): e is { text: string; weight: number } => !!e?.text)
      .slice(0, 1000)
    if (!name || entries.length === 0) {
      warnings.push(`Skipped table "${name || 'untitled'}" without entries.`)
      continue
    }
    bundle.tables.push({
      name,
      dice: /^\d*d\d+$/i.test(str(t.dice)) ? str(t.dice).toLowerCase() : '',
      folder: str(t.folder, 80),
      description: str(t.description, 600),
      entries
    })
  }

  for (const m of withNestedFloors(arr(raw.maps), warnings)) {
    if (!isObj(m)) continue
    const name = str(m.name, 200) || 'Imported map'
    const img = isObj(m.image) ? m.image : {}
    // `image` may also be a plain string: SVG markup, a data URL or a file name.
    const given = typeof m.image === 'string' ? m.image.trim() : ''
    const textOf = (...vs: unknown[]) => vs.find((v): v is string => typeof v === 'string' && v.trim() !== '') ?? ''
    const svg = textOf(img.svg, m.svg, given.startsWith('<') ? given : '')
    const dataUrl = textOf(img.dataUrl, m.dataUrl, /^data:/i.test(given) ? given : '')
    const fileRef = textOf(img.file, img.path, img.src, m.imageFile, m.file, given && !given.startsWith('<') && !/^data:/i.test(given) ? given : '')
    let image: BundleMapImage | null = null
    const video = typeof img.video === 'string' && VIDEO_TOKEN.test(img.video) ? img.video : ''
    if (video) image = { video }
    else if (svg.trim().startsWith('<') && /<svg[\s>]/i.test(svg)) image = { svg }
    // Phase 25: GIF maps (animated ones move on the map).
    else if (/^data:image\/(png|jpeg|webp|gif);base64,/i.test(dataUrl)) image = { dataUrl }
    else if (fileRef) {
      const file = bundleImageFile(fileRef)
      if (file) image = { file }
      else warnings.push(`Map "${name}": ${fileRefProblem(fileRef)}`)
    } else if (svg || dataUrl) warnings.push(`Map "${name}": its image must be SVG markup or a PNG, JPEG, WebP or GIF data URL.`)
    const g = isObj(m.grid) ? m.grid : null
    bundle.maps.push({
      name,
      image,
      parent: nameOrNull(m.parent),
      layer: readMapLayer(m.layer ?? m.scale ?? m.level),
      footprint: normalizeFootprint(m.footprint ?? m.placement ?? m.area),
      layerZoom: m.layerZoom === undefined && m.zoomPerLayer === undefined ? null : normalizeLayerZoom(m.layerZoom ?? m.zoomPerLayer),
      ...floorFieldsOf(m, name, warnings),
      ...wallFieldsOf(m),
      grid: g
        ? {
            type: oneOf(g.type, ['square', 'hex', 'none'] as const, 'square'),
            size: Math.max(4, Math.min(1000, num(g.size, 70))),
            visible: bool(g.visible, true),
            distancePerCell: Math.max(0, num(g.distancePerCell, 5)),
            unit: str(g.unit, 12) || 'ft',
            ...(g.offsetX !== undefined || g.offsetY !== undefined ? { offsetX: num(g.offsetX, 0), offsetY: num(g.offsetY, 0) } : {})
          }
        : null,
      pins: arr(m.pins)
        .filter(isObj)
        .map((p) => ({
          x: num(p.x, NaN),
          y: num(p.y, NaN),
          title: str(p.title ?? p.name, 200),
          category: oneOf(p.category, PIN_CATEGORIES, 'location'),
          description: str(p.description, 4000),
          playerVisible: bool(p.playerVisible, false),
          link: nameOrNull(p.link),
          campaignOnly: typeof p.campaignOnly === 'boolean' ? p.campaignOnly : null,
          layer: readMapLayer(p.layer ?? p.scale ?? p.level),
          ...markerTime(p, (v) => pinVersion(v), warnings, `Pin "${str(p.title ?? p.name, 80)}"`)
        }))
        .filter((p) => Number.isFinite(p.x) && Number.isFinite(p.y))
        .slice(0, 2000),
      zones: arr(m.zones)
        .filter(isObj)
        .map((z) => ({
          name: str(z.name, 200),
          points: points(z.points),
          color: HEX.test(str(z.color)) ? str(z.color).toLowerCase() : '#f59e0b',
          notes: str(z.notes, 4000),
          playerVisible: bool(z.playerVisible, false),
          table: nameOrNull(z.table),
          campaignOnly: bool(z.campaignOnly, false),
          resources: normalizeZoneResources(z.resources ?? z.gathering),
          ...markerTime(z, (v) => zoneVersion(v), warnings, `Zone "${str(z.name, 80)}"`)
        }))
        .filter((z) => z.points.length >= 6)
        .slice(0, 500)
    })
  }

  const characterSources = [...arr(raw.characters), ...arr(raw.pcs), ...arr(raw.party)]
  for (const c of characterSources) {
    if (!isObj(c)) continue
    const ch = normalizeCharacter(c)
    if (ch) bundle.characters.push({ ...ch, ...portraitFields(c, `Player character "${ch.name}"`, warnings) })
    else warnings.push('Skipped a player character without a name.')
  }

  for (const e of arr(raw.encounters)) {
    if (!isObj(e)) continue
    const name = str(e.name ?? e.title, 200)
    const creatures = arr(e.creatures ?? e.monsters)
      .map((g): BundleEncounterGroup | null => {
        if (typeof g === 'string') return parseEncounterGroup(g)
        if (!isObj(g)) return null
        const n = str(g.name, 200)
        if (!n) return null
        return { name: n, count: Math.max(1, Math.min(50, Math.round(num(g.count ?? g.qty, 1)))), stats: normalizeStatBlock(g.stats ?? g.statBlock) }
      })
      .filter((g): g is BundleEncounterGroup => !!g)
      .slice(0, 30)
    if (!name || creatures.length === 0) {
      warnings.push(`Skipped encounter "${name || 'untitled'}" without creatures.`)
      continue
    }
    bundle.encounters.push({ name, creatures, notes: longText(e.notes ?? e.description) })
  }

  if (raw.calendar !== undefined && raw.calendar !== null) {
    const cal = normalizeBundleCalendar(raw.calendar)
    bundle.calendar = cal.calendar
    bundle.events.push(...cal.events)
    warnings.push(...cal.warnings.map((w) => `Calendar: ${w}`))
  }

  for (const ev of arr(raw.events ?? raw.calendarEvents)) {
    if (!isObj(ev)) continue
    const title = str(ev.title ?? ev.name, 200)
    const date = isObj(ev.date) ? ev.date : ev
    const day = Math.round(num(date.day, NaN))
    const month = str(date.month, 40)
    if (!title || !month || !(day >= 1 && day <= 400)) {
      warnings.push(`Skipped calendar event "${title || 'untitled'}": it needs a title, a month and a day.`)
      continue
    }
    const year = Math.round(num(date.year, NaN))
    bundle.events.push({
      title,
      year: Number.isFinite(year) && year >= 0 ? year : null,
      month,
      day,
      yearly: bool(ev.yearly ?? ev.repeatsYearly, false),
      notes: str(ev.notes ?? ev.description, 4000)
    })
  }

  for (const h of [...arr(raw.history), ...arr(raw.timeline), ...arr(raw.worldHistory), ...arr(raw.eras).map((e) => (isObj(e) ? { kind: 'era', ...e } : e)), ...arr(raw.holidays).map((e) => (isObj(e) ? { kind: 'holiday', ...e } : e))]) {
    const entry = historyEntry(h)
    if (typeof entry === 'string') warnings.push(entry)
    else bundle.history.push(entry)
  }

  for (const h of arr(raw.handouts)) {
    if (!isObj(h)) continue
    const title = str(h.title ?? h.name, 200)
    const image = readPicture(`Handout "${title || 'untitled'}"`, warnings, h.image, h.imageFile, h.file, h.dataUrl, h.picture)
    const text = longText(h.text ?? h.content)
    if (!title || (!image && !text)) {
      warnings.push(`Skipped handout "${title || 'untitled'}": it needs a title and text or an image (an image file next to the bundle, or a PNG/JPEG/WebP/GIF data URL).`)
      continue
    }
    bundle.handouts.push({
      title,
      kind: image ? 'image' : 'text',
      text,
      notes: str(h.notes, 4000),
      image,
      campaignOnly: bool(h.campaignOnly, false)
    })
  }

  // Reactions: top level, or as "loreReactions" on the NPC, wiki page or quest that reacts
  // (a stat block's "reactions" are its reaction actions).
  const nested = (list: unknown[], kind: ReactionSourceKind, nameKey: 'name' | 'title') =>
    list.filter(isObj).flatMap((e) => arr(e.loreReactions).map((r) => (isObj(r) ? { source: str(e[nameKey] ?? e.name ?? e.title, 200), sourceKind: kind, ...r } : r)))
  const reactionSources = [
    ...arr(raw.reactions ?? raw.loreReactions),
    ...nested([...arr(raw.npcs), ...arr(raw.monsters), ...arr(raw.creatures)], 'creature', 'name'),
    ...nested(wikiSources, 'wiki', 'title'),
    ...nested(arr(raw.quests), 'quest', 'title')
  ]
  for (const r of reactionSources) {
    const reaction = normalizeReaction(r)
    if (typeof reaction === 'string') warnings.push(reaction)
    else bundle.reactions.push(reaction)
  }
  bundle.reactions.splice(2000)

  // House rules: "houseRules" (or "rules"), each { kind, title, text, params, editions }.
  for (const r of [...arr(raw.houseRules), ...arr(raw.rules)]) {
    const rule = normalizeHouseRule(r)
    if (typeof rule === 'string') warnings.push(rule)
    else bundle.houseRules.push(rule)
  }
  bundle.houseRules.splice(500)

  // Species adjustment overlays: "overlays" (or "speciesOverlays"), each a full definition.
  const overlaySources = [...arr(raw.overlays), ...arr(raw.speciesOverlays)]
  if (overlaySources.length) {
    const pack = readOverlayPack(overlaySources)
    bundle.overlays = pack.overlays
    warnings.push(...pack.errors.map((e) => `Skipped: ${e}`), ...pack.warnings)
  }

  return { bundle, warnings }
}

const HOUSE_RULE_ALIASES: Record<string, HouseRuleKind> = {
  traitsavedc: 'traitSaveDc', traitdc: 'traitSaveDc', savedc: 'traitSaveDc',
  naturalarmor: 'naturalArmor',
  scaling: 'scaling', scalingschedule: 'scaling',
  dimlight: 'dimLight', lowlight: 'dimLight',
  terms: 'terms', terminology: 'terms', names: 'terms',
  languages: 'languages', language: 'languages',
  travelscale: 'travelScale', travel: 'travelScale',
  renown: 'renown',
  twoactions: 'twoActions', actions: 'twoActions',
  opportunityattacks: 'opportunityAttacks', opportunityattack: 'opportunityAttacks',
  charging: 'charging', charge: 'charging',
  downed: 'downed', downedoption: 'downed',
  delay: 'delay',
  freespeech: 'freeSpeech', speech: 'freeSpeech',
  temphp: 'tempHp', temporaryhitpoints: 'tempHp', temphpstacking: 'tempHp', uncappedtemphp: 'tempHp',
  critshatter: 'critShatter', criticalshatter: 'critShatter', shatter: 'critShatter', temphpshatter: 'critShatter',
  crithealing: 'critHealing', criticalhealing: 'critHealing', criticalheal: 'critHealing', critheal: 'critHealing', healingcrits: 'critHealing',
  enchantments: 'enchantments', weaponenchantments: 'enchantments',
  materials: 'materials',
  critdamage: 'critDamage', crits: 'critDamage', criticalhits: 'critDamage', criticalhitdamage: 'critDamage', criticaldamage: 'critDamage',
  initiative: 'initiative', groupinitiative: 'initiative', sideinitiative: 'initiative',
  monsterhp: 'monsterHp', monsterhitpoints: 'monsterHp',
  deathsaves: 'deathSaves', deathsavingthrows: 'deathSaves',
  flanking: 'flanking',
  concentration: 'concentration', concentrationdc: 'concentration',
  potions: 'potions', healingpotions: 'potions', potionsofhealing: 'potions',
  resting: 'resting', rests: 'resting', grittyrealism: 'resting', epicheroism: 'resting',
  levelling: 'levelling', leveling: 'levelling', milestone: 'levelling', milestones: 'levelling', xp: 'levelling', experience: 'levelling',
  encumbrance: 'encumbrance', carryingcapacity: 'encumbrance',
  exhaustion: 'exhaustion',
  leveluphp: 'levelUpHp', levelup: 'levelUpHp', hitpointsonlevelup: 'levelUpHp', hponlevelup: 'levelUpHp',
  abilitymax: 'abilityMax', abilityscoremax: 'abilityMax', abilityscoremaximum: 'abilityMax', maxabilityscore: 'abilityMax', maximumabilityscore: 'abilityMax', abilitycap: 'abilityMax', abilityscorecap: 'abilityMax', nomaximumabilityscore: 'abilityMax', abilitylimit: 'abilityMax',
  shoprates: 'shopRates', selling: 'shopRates', sellingrate: 'shopRates', shopselling: 'shopRates',
  professions: 'professions', profession: 'professions', mastery: 'professions', professionmastery: 'professions', masteryranks: 'professions',
  gathering: 'gathering', resourcegathering: 'gathering', foraging: 'gathering', harvesting: 'gathering', resourcetiers: 'gathering',
  crafting: 'crafting', craft: 'crafting', crafts: 'crafting', craftingrules: 'crafting', workblocks: 'crafting', salvage: 'crafting', salvaging: 'crafting', refining: 'crafting',
  reference: 'reference', note: 'reference', other: 'reference'
}

/** One house rule from bundle JSON (params may be an object or a JSON string), or a warning. */
function normalizeHouseRule(r: unknown): BundleHouseRule | string {
  if (!isObj(r)) return 'Skipped a house rule that is not an object.'
  const rawKind = str(r.kind ?? r.type, 40)
  const kind: HouseRuleKind = isHouseRuleKind(rawKind) ? rawKind : (HOUSE_RULE_ALIASES[rawKind.toLowerCase().replace(/[^a-z]/g, '')] ?? 'reference')
  const meta = HOUSE_RULE_META[kind]
  const title = str(r.title ?? r.name, 200) || meta.title
  let params: unknown = r.params ?? r.settings
  if (typeof params === 'string') {
    try {
      params = JSON.parse(params)
    } catch {
      params = {}
    }
  }
  if (kind === 'reference' && params === undefined && r.pending !== undefined) params = { pending: r.pending }
  return {
    kind,
    title,
    text: longText(r.text ?? r.description ?? r.content).slice(0, 20_000),
    params: normalizeParams(kind, params ?? {}),
    editions: r.editions === undefined ? [...meta.editions] : normalizeEditions(arr(r.editions))
  }
}

/** House rule kinds a bundle may name (for docs and the JSON schema). */
export const BUNDLE_HOUSE_RULE_KINDS: readonly HouseRuleKind[] = HOUSE_RULE_KINDS

const TRIGGER_ALIASES: Record<string, ReactionTrigger> = {
  pc: 'character', player: 'character', 'player-character': 'character', character: 'character',
  item: 'item', object: 'item', 'magic-item': 'item',
  spell: 'spell',
  school: 'school', 'magic-school': 'school', 'school-of-magic': 'school',
  damage: 'damage', 'damage-type': 'damage', energy: 'damage', descriptor: 'damage',
  class: 'class',
  species: 'species', race: 'species', ancestry: 'species', lineage: 'species',
  trait: 'trait', background: 'trait', feature: 'trait', feat: 'trait', faction: 'trait', deity: 'trait'
}
const ATTITUDE_ALIASES: Record<string, Attitude> = { fearful: 'afraid', scared: 'afraid', suspicious: 'wary', neutral: 'other', interested: 'curious', helpful: 'friendly', angry: 'hostile' }

/** One reaction from bundle JSON, or a warning. */
function normalizeReaction(r: unknown): BundleReaction | string {
  if (!isObj(r)) return 'Skipped a lore reaction that is not an object.'
  const source = str(r.source ?? r.who ?? r.from, 200)
  const triggerText = str(r.trigger ?? r.to ?? r.type, 40).toLowerCase().replace(/[\s_]+/g, '-')
  const trigger: ReactionTrigger | undefined = TRIGGER_ALIASES[triggerText] ?? REACTION_TRIGGERS.find((t) => t === triggerText)
  const target = str(r.target ?? r.what ?? r.name, 200)
  if (!source) return 'Skipped a lore reaction without a source (the NPC, page or quest that reacts).'
  if (!trigger) return `Skipped a lore reaction of "${source}": unknown trigger "${triggerText || '(none)'}" (use ${REACTION_TRIGGERS.join(', ')}).`
  if (!target) return `Skipped a lore reaction of "${source}" without a target.`
  const kindText = str(r.sourceKind, 20).toLowerCase()
  const sourceKind = kindText === 'npc' || kindText === 'monster' ? 'creature' : (REACTION_SOURCES as readonly string[]).includes(kindText) ? (kindText as ReactionSourceKind) : null
  const attitudeText = str(r.attitude, 20).toLowerCase()
  return {
    source,
    sourceKind,
    trigger,
    target,
    attitude: ATTITUDE_ALIASES[attitudeText] ?? oneOf(attitudeText, ATTITUDES, 'other'),
    reaction: str(r.reaction ?? r.text ?? r.description, 2000),
    check: str(r.check ?? r.dc, 200)
  }
}

const SCHOOLS = ['abjuration', 'conjuration', 'divination', 'enchantment', 'evocation', 'illusion', 'necromancy', 'transmutation']
const DAMAGE_WORDS = ['acid', 'bludgeoning', 'cold', 'fire', 'force', 'lightning', 'necrotic', 'piercing', 'poison', 'psychic', 'radiant', 'slashing', 'thunder', 'electricity', 'sonic']
const CLASS_WORDS = ['artificer', 'barbarian', 'bard', 'cleric', 'druid', 'fighter', 'monk', 'paladin', 'ranger', 'rogue', 'sorcerer', 'warlock', 'wizard']
const SPECIES_WORDS: Record<string, string> = {
  elves: 'Elf', dwarves: 'Dwarf', halflings: 'Halfling', humans: 'Human', gnomes: 'Gnome', tieflings: 'Tiefling', dragonborn: 'Dragonborn',
  orcs: 'Orc', 'half-orcs': 'Half-Orc', 'half-elves': 'Half-Elf', goliaths: 'Goliath', aasimar: 'Aasimar', drow: 'Drow', genasi: 'Genasi'
}
const singular = (w: string) => w.replace(/ves$/i, 'f').replace(/s$/i, '')
const cap = (w: string) => w.replace(/(^|[\s-])([a-z])/g, (_m, a: string, b: string) => a + b.toUpperCase())

/**
 * One line of a "Reactions" list in a note → a raw reaction for `normalizeBundle`, e.g.
 * "- Hostile to Paladins: refuses to talk (DC 15 Persuasion)", "- Wary of the item Holy Symbol of
 * Bane: calls the guard", "- Afraid of fire magic: flees", "- Friendly to Mira: …" (a PC).
 * Returns null for lines that don't read as a reaction.
 */
export function parseReactionLine(line: string, source: string, sourceKind: ReactionSourceKind): Record<string, string> | null {
  const m = /^\s*(?:[-*+]|\d+[.)])\s+(?:\*\*)?(friendly|wary|hostile|afraid|curious|fearful|suspicious|neutral|reacts?)(?:\*\*)?\s+(?:to(?:wards?)?|of|about|at|toward)\s+(.+?)\s*(?::|\s[—–-]\s)\s*(.*)$/i.exec(line)
  if (!m) return null
  const attitude = m[1]!.toLowerCase().replace(/^reacts?$/, 'other')
  let target = m[2]!.replace(/\*+/g, '').replace(/\[\[([^\]|]+)(?:\|[^\]]*)?\]\]/g, '$1').trim()
  let reaction = m[3]!.trim()
  let check = ''
  const dc = /\s*(?:\(\s*(DC\s*\d+[^)]*)\)|(?:Check|DC check):\s*(.+))\s*$/i.exec(reaction)
  if (dc) {
    check = (dc[1] ?? dc[2] ?? '').trim()
    reaction = reaction.slice(0, dc.index).trim()
  }
  let trigger = ''
  const explicit = /^(?:the\s+|a\s+|an\s+)?(pc|player character|character|item|spell|school|damage(?:\s+type)?|class|species|race|trait|background|faction|deity)\s+(?:of\s+)?(.+)$/i.exec(target)
  if (explicit) {
    trigger = explicit[1]!.toLowerCase()
    target = explicit[2]!.trim()
  } else {
    const lower = target.toLowerCase()
    const magic = /^(.+?)\s+(magic|spells|damage)$/i.exec(target)
    const word = (magic ? magic[1]! : target).toLowerCase()
    if (SCHOOLS.includes(word)) {
      trigger = 'school'
      target = cap(word)
    } else if (DAMAGE_WORDS.includes(word)) {
      trigger = 'damage'
      target = word
    } else if (CLASS_WORDS.includes(singular(lower)) || CLASS_WORDS.includes(lower)) {
      trigger = 'class'
      target = cap(CLASS_WORDS.includes(lower) ? lower : singular(lower))
    } else if (SPECIES_WORDS[lower] || Object.values(SPECIES_WORDS).some((v) => v.toLowerCase() === lower)) {
      trigger = 'species'
      target = SPECIES_WORDS[lower] ?? cap(lower)
    } else trigger = 'trait'
  }
  return { source, sourceKind, trigger, target, attitude, reaction, check }
}

/** Reactions listed under a "Reactions" / "Lore reactions" heading of a note's markdown. */
export function reactionsInMarkdown(md: string, source: string, sourceKind: ReactionSourceKind): Record<string, string>[] {
  const out: Record<string, string>[] = []
  let level = 0
  for (const line of md.split('\n')) {
    const h = /^(#{1,6})\s+(.*)$/.exec(line.trim())
    if (h) {
      if (level && h[1]!.length <= level) level = 0
      if (/^(lore\s+)?reactions?$/i.test(h[2]!.replace(/[*_]/g, '').trim())) level = h[1]!.length
      continue
    }
    if (!level) continue
    const r = parseReactionLine(line, source, sourceKind)
    if (r) out.push(r)
  }
  return out
}

const WORD_NUMBERS: Record<string, number> = {
  a: 1, an: 1, one: 1, single: 1, lone: 1, two: 2, pair: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8,
  nine: 9, ten: 10, eleven: 11, twelve: 12, dozen: 12
}

/** "4 goblins", "a bugbear", "two Wolves (2d4)" → a group with a singular-ish name. */
export function parseEncounterGroup(text: string): BundleEncounterGroup | null {
  const t = text.trim().replace(/\s*\([^)]*\)\s*$/, '')
  const m = /^(\d{1,2}|[a-z]+)\s+(.{2,80})$/i.exec(t)
  let count = 1
  let name = t
  if (m) {
    const n = /^\d+$/.test(m[1]!) ? Number(m[1]) : WORD_NUMBERS[m[1]!.toLowerCase()]
    if (n !== undefined) {
      count = n
      name = m[2]!
    }
  }
  name = name.replace(/^(of\s+)/i, '').trim()
  if (!name || name.length > 80) return null
  return { name, count: Math.max(1, Math.min(50, count)), stats: null }
}

/** A name and its likely singular forms, for matching "goblins" or "wolves" to "Goblin" / "Wolf". */
export function nameVariants(name: string): string[] {
  const n = name.trim()
  const out = [n]
  const add = (v: string) => v && !out.includes(v) && out.push(v)
  const lower = n.toLowerCase()
  if (/men$/.test(lower)) add(n.slice(0, -3) + 'man')
  if (/ves$/.test(lower)) {
    add(n.slice(0, -3) + 'f')
    add(n.slice(0, -3) + 'fe')
  }
  if (/ies$/.test(lower)) add(n.slice(0, -3) + 'y')
  if (/(ches|shes|sses|xes|zes)$/.test(lower)) add(n.slice(0, -2))
  if (/s$/.test(lower) && !/ss$/.test(lower)) add(n.slice(0, -1))
  return out
}

function normalizeCharacter(c: Obj): BundleCharacter | null {
  const name = str(c.name, 200)
  if (!name) return null
  const abilities = { str: 10, dex: 10, con: 10, int: 10, wis: 10, cha: 10 } as Record<AbilityKey, number>
  const rawAbilities = isObj(c.abilities) ? c.abilities : c
  for (const [k, val] of Object.entries(rawAbilities)) {
    const key = ABILITY_ALIASES[k.toLowerCase()]
    if (key) abilities[key] = Math.max(1, Math.min(ABILITY_SCORE_LIMIT, Math.round(num(val, 10))))
  }
  const optNum = (v: unknown, min: number, max: number) => {
    if (v === undefined || v === null || (typeof v === 'string' && !v.trim())) return null
    const n = Math.round(num(v, NaN))
    return Number.isFinite(n) && n >= min && n <= max ? n : null
  }
  const coins = { pp: 0, gp: 0, ep: 0, sp: 0, cp: 0 }
  const rawCoins = isObj(c.coins) ? c.coins : {}
  for (const k of Object.keys(coins) as (keyof Coins)[]) coins[k] = Math.max(0, Math.round(num(rawCoins[k], 0)))
  const classes = str(c.classes ?? c.class ?? c.className, 200)
  return {
    name,
    player: str(c.player ?? c.playerName, 120),
    species: str(c.species ?? c.race, 120),
    classes,
    level: optNum(c.level, 1, 30),
    ac: optNum(c.ac, 0, 40) ?? 10,
    hpMax: optNum(c.hpMax ?? c.hp ?? c.maxHp, 1, 2000) ?? 10,
    speed: optNum(String(c.speed ?? '').replace(/\s*ft\.?$/i, ''), 0, 500) ?? 30,
    initiativeBonus: optNum(String(c.initiativeBonus ?? c.initiative ?? '').replace(/^\+/, ''), -10, 30),
    passivePerception: optNum(c.passivePerception, 0, 50),
    passiveInsight: optNum(c.passiveInsight, 0, 50),
    passiveInvestigation: optNum(c.passiveInvestigation, 0, 50),
    spellSaveDc: optNum(c.spellSaveDc, 1, 40),
    senses: str(c.senses, 400),
    abilities,
    xp: Math.max(0, optNum(c.xp, 0, 10_000_000) ?? 0),
    coins,
    notes: longText(c.notes ?? c.description),
    spells: normalizeSpells(c.spells ?? c.spellList),
    ...overlayField(c, false),
    ...(c.professions !== undefined ? { professions: normalizeCharacterProfessions(c.professions) } : {})
  }
}

/**
 * A bundle NPC's or character's overlay: the pack id (`"overlay": "thornbound"`) or a state
 * object (`overlayId` or `id`, `variant`, `level`, `resourcePoints`… or the stored field names).
 */
function overlayField(c: Obj, npc: boolean): { overlay?: CharacterOverlayState } {
  const raw = c.overlay ?? c.speciesOverlay ?? c.speciesAdjustment
  if (raw === undefined || raw === null) return {}
  let state: CharacterOverlayState | null = null
  if (typeof raw === 'string') state = str(raw, 64) ? newOverlayState({ id: str(raw, 64).toLowerCase() }) : null
  else if (isObj(raw)) {
    state = normalizeOverlayState({
      ...raw,
      overlayId: raw.overlayId ?? raw.id ?? raw.overlay,
      selectedVariantId: raw.selectedVariantId ?? raw.variant ?? raw.variantId ?? null,
      selectedBreedId: raw.selectedBreedId ?? raw.breed ?? raw.breedId,
      classArchetype: raw.classArchetype ?? raw.archetype,
      currentResourcePoints: raw.currentResourcePoints ?? raw.resourcePoints ?? raw.points ?? 0,
      hoursSinceLastFed: raw.hoursSinceLastFed ?? raw.hoursSinceFed ?? 0,
      overlayExhaustionLevel: raw.overlayExhaustionLevel ?? raw.exhaustionLevel ?? raw.exhaustion ?? 0
    })
  }
  if (!state) return {}
  // NPCs keep their total level on the overlay; PCs use their own.
  if (npc && state.level === undefined) {
    const lv = Math.round(num(isObj(raw) ? raw.level : undefined, num(c.level, NaN)))
    if (Number.isFinite(lv) && lv >= 1 && lv <= 20) state.level = lv
  }
  if (!npc) delete state.level
  return { overlay: state }
}

function normalizeSpells(raw: unknown): BundleSpell[] {
  const out: BundleSpell[] = []
  for (const v of arr(raw).slice(0, 300)) {
    const o = typeof v === 'string' ? { name: v } : isObj(v) ? v : null
    const name = o ? str(o.name, 200) : ''
    if (!o || !name || out.some((s) => s.name.toLowerCase() === name.toLowerCase())) continue
    const lvl = o.level === undefined || o.level === null || o.level === '' ? NaN : /^cantrip$/i.test(String(o.level)) ? 0 : Math.round(num(o.level, NaN))
    const ref = typeof o.ref === 'string' && parseCompendiumId(o.ref)?.type === 'spell' ? o.ref : null
    out.push({
      name,
      level: Number.isFinite(lvl) && lvl >= 0 && lvl <= 9 ? lvl : null,
      prepared: bool(o.prepared, false),
      concentration: o.concentration === undefined || o.concentration === null ? null : bool(o.concentration, false),
      ref
    })
  }
  return out
}

/** Merges several bundles (e.g. one per chunk of a long document). Later duplicates by name merge into earlier ones. */
export function mergeBundles(name: string, parts: ImportBundle[]): ImportBundle {
  const out = emptyBundle(name)
  const key = (s: string) => s.trim().toLowerCase()
  for (const p of parts) {
    for (const w of p.wiki) {
      const prev = out.wiki.find((x) => key(x.title) === key(w.title))
      if (prev) prev.content = [prev.content, w.content].filter(Boolean).join('\n\n')
      else out.wiki.push(w)
    }
    for (const c of p.creatures) {
      const prev = out.creatures.find((x) => key(x.name) === key(c.name))
      if (!prev) out.creatures.push(c)
      else {
        prev.stats ??= c.stats
        prev.notes = [prev.notes, c.notes].filter(Boolean).join('\n\n')
      }
    }
    for (const q of p.quests) if (!out.quests.some((x) => key(x.title) === key(q.title))) out.quests.push(q)
    for (const t of p.tables) if (!out.tables.some((x) => key(x.name) === key(t.name))) out.tables.push(t)
    out.maps.push(...p.maps)
    for (const c of p.characters) if (!out.characters.some((x) => key(x.name) === key(c.name))) out.characters.push(c)
    for (const e of p.encounters) if (!out.encounters.some((x) => key(x.name) === key(e.name))) out.encounters.push(e)
    out.events.push(...p.events)
    out.handouts.push(...p.handouts)
    const rkey = (r: BundleReaction) => `${key(r.source)}|${r.trigger}|${key(r.target)}`
    for (const r of p.reactions ?? []) if (!out.reactions.some((x) => rkey(x) === rkey(r))) out.reactions.push(r)
    for (const r of p.houseRules ?? []) {
      const prev = out.houseRules.find((x) => x.kind === r.kind && key(x.title) === key(r.title))
      if (prev) prev.text = [prev.text, r.text].filter(Boolean).join('\n\n')
      else out.houseRules.push(r)
    }
    for (const o of p.overlays ?? []) if (!out.overlays.some((x) => x.id === o.id)) out.overlays.push(o)
    if (p.calendar) out.calendar = p.calendar
    const hkey = (h: BundleHistoryEntry) => `${h.kind}|${key(h.title)}|${h.year ?? ''}`
    for (const h of p.history ?? []) if (!out.history.some((x) => hkey(x) === hkey(h))) out.history.push(h)
  }
  return out
}

export function bundleItemCount(b: ImportBundle): number {
  return (
    b.wiki.length +
    b.creatures.length +
    b.quests.length +
    b.tables.length +
    b.maps.length +
    b.characters.length +
    b.encounters.length +
    b.events.length +
    b.handouts.length +
    b.reactions.length +
    (b.houseRules?.length ?? 0) +
    (b.overlays?.length ?? 0) +
    (b.history?.length ?? 0) +
    (b.calendar ? 1 : 0)
  )
}
