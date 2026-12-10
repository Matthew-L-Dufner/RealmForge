/**
 * The RealmForge import bundle (`.rforge.json`): one JSON file holding wiki pages, NPCs and
 * monsters (with stat blocks), quests, random tables and maps (with pins and zones).
 *
 * Every import path produces this shape: a bundle written by Claude in a chat, the offline
 * PDF/DOCX analyzer and the optional Claude API analysis. `normalizeBundle()` is the single
 * gatekeeper: it accepts loosely-typed JSON, drops what it can't use and reports why.
 *
 * Cross references are by **name** (`giver`, `parent`, `link`, `table`, `[[Name]]` in text)
 * and are resolved when the bundle is applied.
 */
import { CREATURE_SIZES, type AbilityKey, type StatBlock, type StatEntry, emptyStatBlock } from './statblock'
import { PIN_CATEGORIES, QUEST_STATUSES, WIKI_TYPES, emptyRoleplay } from './domain'
import type { GridType, PinCategory, QuestStatus, Roleplay, WikiType } from './domain'

export const BUNDLE_FORMAT = 'realmforge'
export const BUNDLE_VERSION = 1
export const BUNDLE_EXTENSION = '.rforge.json'

/** Map images embedded in a bundle may be at most this large (decoded). */
export const MAX_BUNDLE_IMAGE_BYTES = 40 * 1024 * 1024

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
}

export interface BundleTable {
  name: string
  /** e.g. "1d6"; empty = the smallest standard die that covers the weights. */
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
  campaignOnly: boolean
}

export interface BundleMap {
  name: string
  /** Exactly one image source: inline SVG markup or a PNG/JPEG/WebP data URL. */
  image: { svg: string } | { dataUrl: string }
  /** Name of the parent map (for sub-maps). */
  parent: string | null
  grid: { type: GridType; size: number; visible: boolean; distancePerCell: number; unit: string } | null
  pins: BundlePin[]
  zones: BundleZone[]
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
}

export function emptyBundle(name = ''): ImportBundle {
  return { format: BUNDLE_FORMAT, version: BUNDLE_VERSION, name, wiki: [], creatures: [], quests: [], tables: [], maps: [] }
}

/** What `applyBundle` created. */
export interface BundleApplyResult {
  counts: { wiki: number; creatures: number; quests: number; tables: number; maps: number; pins: number; zones: number }
  /** Everything created, in bundle order (wiki, creatures, quests, tables, maps). */
  created: { kind: 'wiki' | 'creature' | 'quest' | 'table' | 'map'; id: string }[]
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

/** Accepts a partial / loosely-typed stat block and fills the gaps with sensible defaults. */
export function normalizeStatBlock(v: unknown): StatBlock | null {
  if (!isObj(v)) return null
  const base = emptyStatBlock()
  const abilities = { ...base.abilities }
  const rawAbilities = isObj(v.abilities) ? v.abilities : v
  for (const [k, val] of Object.entries(rawAbilities)) {
    const key = ABILITY_ALIASES[k.toLowerCase()]
    if (key) abilities[key] = Math.max(1, Math.min(30, Math.round(num(val, 10))))
  }
  const saves: StatBlock['saves'] = {}
  if (isObj(v.saves)) {
    for (const [k, val] of Object.entries(v.saves)) {
      const key = ABILITY_ALIASES[k.toLowerCase()]
      if (key && Number.isFinite(num(val, NaN))) saves[key] = Math.round(num(val, 0))
    }
  }
  const size = str(v.size)
  const cr = str(v.cr ?? v.challenge, 10).replace(/^CR\s*/i, '')
  return {
    ...base,
    size: (CREATURE_SIZES as readonly string[]).find((s) => s.toLowerCase() === size.toLowerCase()) ?? (size || base.size),
    type: str(v.type, 120) || base.type,
    alignment: str(v.alignment, 80) || base.alignment,
    ac: Math.max(0, Math.round(num(v.ac, base.ac))),
    acNote: str(v.acNote, 120),
    hp: Math.max(1, Math.round(num(v.hp, base.hp))),
    hpFormula: str(v.hpFormula, 60),
    speed: str(v.speed, 200) || base.speed,
    abilities,
    saves,
    skills: str(v.skills, 400),
    vulnerabilities: str(v.vulnerabilities, 400),
    resistances: str(v.resistances, 400),
    immunities: str(v.immunities, 400),
    conditionImmunities: str(v.conditionImmunities, 400),
    senses: str(v.senses, 400) || base.senses,
    languages: str(v.languages, 400) || base.languages,
    cr: /^(\d{1,2}|1\/[248])$/.test(cr) ? cr : base.cr,
    traits: statEntries(v.traits),
    actions: statEntries(v.actions),
    bonusActions: statEntries(v.bonusActions),
    reactions: statEntries(v.reactions),
    legendaryActions: statEntries(v.legendaryActions),
    legendaryCount: Math.max(0, Math.min(10, Math.round(num(v.legendaryCount, base.legendaryCount))))
  }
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
export function normalizeBundle(raw: unknown): NormalizeResult {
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
    ...arr(raw.shops).map((x) => (isObj(x) ? { type: 'shop', ...x } : x)),
    ...arr(raw.items).map((x) => (isObj(x) ? { type: 'item', ...x } : x))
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
    bundle.wiki.push({
      title,
      type: oneOf(w.type, WIKI_TYPES, 'lore'),
      parent: nameOrNull(w.parent),
      fields,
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
    bundle.creatures.push({
      name,
      kind: oneOf(c.kind, ['npc', 'monster'] as const, stats && !c.roleplay ? 'monster' : 'npc'),
      roleplay: roleplay(c.roleplay),
      stats,
      notes: longText(c.notes ?? c.description),
      tags: strList(c.tags)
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
      notes: longText(q.notes ?? q.description)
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

  for (const m of arr(raw.maps)) {
    if (!isObj(m)) continue
    const name = str(m.name, 200) || 'Imported map'
    const img = isObj(m.image) ? m.image : {}
    const svg = typeof img.svg === 'string' ? img.svg : typeof m.svg === 'string' ? m.svg : ''
    const dataUrl = typeof img.dataUrl === 'string' ? img.dataUrl : typeof m.dataUrl === 'string' ? m.dataUrl : ''
    let image: BundleMap['image'] | null = null
    if (svg.trim().startsWith('<') && /<svg[\s>]/i.test(svg)) image = { svg }
    else if (/^data:image\/(png|jpeg|webp);base64,/i.test(dataUrl)) image = { dataUrl }
    if (!image) {
      warnings.push(`Skipped map "${name}": it needs image.svg (SVG markup) or image.dataUrl (PNG/JPEG/WebP).`)
      continue
    }
    const g = isObj(m.grid) ? m.grid : null
    bundle.maps.push({
      name,
      image,
      parent: nameOrNull(m.parent),
      grid: g
        ? {
            type: oneOf(g.type, ['square', 'hex', 'none'] as const, 'square'),
            size: Math.max(4, Math.min(1000, num(g.size, 70))),
            visible: bool(g.visible, true),
            distancePerCell: Math.max(0, num(g.distancePerCell, 5)),
            unit: str(g.unit, 12) || 'ft'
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
          campaignOnly: typeof p.campaignOnly === 'boolean' ? p.campaignOnly : null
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
          campaignOnly: bool(z.campaignOnly, true)
        }))
        .filter((z) => z.points.length >= 6)
        .slice(0, 500)
    })
  }

  return { bundle, warnings }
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
  }
  return out
}

export function bundleItemCount(b: ImportBundle): number {
  return b.wiki.length + b.creatures.length + b.quests.length + b.tables.length + b.maps.length
}
