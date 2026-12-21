/**
 * The homebrew library: a world's own spells, classes, subclasses, species, feats and crafting
 * recipes (plus its magic items). Each entry is a wiki page of that type whose `data.fields` hold the structured
 * parts as text (so bundles, the import review and the editor handle them like any other page);
 * the helpers here read them. Pure; used by Main (automatic spell slots for new characters) and
 * the renderer.
 */
import type { WikiPageRecord, WikiType } from './domain'
import type { SrdMagicItem, SrdSpell } from './compendium'

/** Wiki types listed on the Homebrew page (magic items are on the World Wiki too). */
export const HOMEBREW_TYPES = ['spell', 'class', 'subclass', 'species', 'feat', 'recipe', 'item'] as const satisfies readonly WikiType[]
export type HomebrewType = (typeof HOMEBREW_TYPES)[number]

/** Wiki types that are only rules entries (not places or lore of the world). */

export const isHomebrewType = (t: WikiType): t is HomebrewType => (HOMEBREW_TYPES as readonly WikiType[]).includes(t)

/** The structured fields of each homebrew type (`data.fields` keys; labels are in `renderer/lib/wiki.ts`). */
/** World entries whose fields a bundle may also write on the entry itself (`"domains": "Life"`). */
const WORLD_FIELD_KEYS: Partial<Record<WikiType, readonly string[]>> = {
  deity: ['epithet', 'rank', 'alignment', 'domains', 'symbol', 'pantheon', 'realm', 'worshippers'],
  faction: ['kind']
}

export const HOMEBREW_FIELD_KEYS: Record<Exclude<HomebrewType, 'item'>, readonly string[]> = {
  spell: ['level', 'school', 'castingTime', 'range', 'components', 'duration', 'concentration', 'ritual', 'classes', 'damage', 'save'],
  class: ['hitDie', 'caster', 'spellAbility', 'primaryAbility', 'saves', 'armor', 'weapons', 'skills'],
  subclass: ['className', 'gainedAt', 'caster'],
  species: ['size', 'speed', 'creatureType', 'darkvision', 'languages', 'abilityScores'],
  feat: ['category', 'prerequisite', 'abilityIncrease', 'repeatable'],
  recipe: ['profession', 'complexity', 'dc', 'blocks', 'materials', 'result', 'makes', 'tier', 'rank']
}

/** Other names bundles use for a field. */
const FIELD_ALIASES: Record<string, string> = {
  casting_time: 'castingTime',
  time: 'castingTime',
  hit_die: 'hitDie',
  hitdice: 'hitDie',
  hit_dice: 'hitDie',
  spellcasting: 'caster',
  casterType: 'caster',
  caster_type: 'caster',
  spellcastingAbility: 'spellAbility',
  spellcasting_ability: 'spellAbility',
  class: 'className',
  parentClass: 'className',
  savingThrow: 'save',
  saving_throw: 'save',
  savingThrows: 'saves',
  damageTypes: 'damage',
  damage_types: 'damage',
  creature_type: 'creatureType',
  prerequisites: 'prerequisite',
  epithets: 'epithet',
  holySymbol: 'symbol',
  holy_symbol: 'symbol',
  portfolio: 'domains',
  domain: 'domains',
  plane: 'realm',
  home: 'realm',
  followers: 'worshippers',
  worshipers: 'worshippers',
  factionKind: 'kind',
  groupType: 'kind',
  organizationType: 'kind',
  ingredients: 'materials',
  inputs: 'materials',
  input: 'materials',
  requires: 'materials',
  output: 'result',
  yields: 'result',
  produces: 'result',
  creates: 'result',
  workBlocks: 'blocks',
  work: 'blocks',
  craftingTime: 'blocks',
  difficulty: 'complexity',
  examples: 'makes',
  covers: 'makes',
  trade: 'profession',
  craft: 'profession',
  craftingProfession: 'profession',
  minRank: 'rank',
  minimumRank: 'rank',
  mastery: 'rank',
  materialTier: 'tier'
}

/** A field name without case, spaces, underscores or hyphens ("Casting Time", "casting_time" → "castingtime"). */
const fieldKey = (k: string) => k.toLowerCase().replace(/[\s_-]+/g, '')

/**
 * The fields of a bundle's homebrew entry: its `fields`, plus known fields written on the entry
 * itself (`"level": 3`, `"concentration": true`, `"casting_time": "1 action"`, front matter `hit die: d8`).
 * Names are matched without case, spaces, underscores or hyphens; other fields are kept as they are.
 */
/** A list as text: strings, numbers, or `{ name, qty }` objects (a recipe's materials) as "2 iron ingot". */
function listText(v: unknown[]): string {
  const parts = v.map((x) => {
    if (typeof x === 'string' || typeof x === 'number') return String(x).trim()
    if (!x || typeof x !== 'object') return ''
    const o = x as Record<string, unknown>
    const name = typeof o.name === 'string' ? o.name.trim() : typeof o.item === 'string' ? o.item.trim() : ''
    const qty = o.qty ?? o.quantity ?? o.count ?? o.amount
    return name ? `${typeof qty === 'number' || (typeof qty === 'string' && qty.trim()) ? `${String(qty).trim()} ` : ''}${name}` : ''
  })
  return parts.every((p) => p) ? parts.join(', ') : ''
}

export function homebrewFieldsFrom(type: WikiType, entry: Record<string, unknown>, fields: Record<string, string>): Record<string, string> {
  const keys = type in HOMEBREW_FIELD_KEYS ? HOMEBREW_FIELD_KEYS[type as keyof typeof HOMEBREW_FIELD_KEYS] : WORLD_FIELD_KEYS[type]
  if (!keys) return fields
  const known = new Map<string, string>([...Object.entries(FIELD_ALIASES).map(([a, k]) => [fieldKey(a), k] as const), ...keys.map((k) => [fieldKey(k), k] as const)])
  const canonical = (raw: string) => {
    const k = known.get(fieldKey(raw))
    return k && keys.includes(k) ? k : null
  }
  const out: Record<string, string> = {}
  for (const [raw, v] of Object.entries(fields)) {
    const k = canonical(raw) ?? raw
    if (!out[k]) out[k] = v
  }
  for (const [raw, v] of Object.entries(entry)) {
    const k = canonical(raw)
    if (!k || out[k]) continue
    const text = typeof v === 'boolean' ? (v ? 'yes' : '') : typeof v === 'number' ? String(v) : typeof v === 'string' ? v.trim() : Array.isArray(v) ? listText(v) : ''
    if (text) out[k] = text.slice(0, 400)
  }
  return out
}

type Fields = Record<string, string>
const field = (f: Fields, k: string) => (f[k] ?? '').trim()
/** "yes", "true", "x", "✓" … count as on. */
export const isOn = (v: string | undefined) => /^(y|yes|true|1|x|on|✓|✔)$/i.test((v ?? '').trim())
const list = (v: string) =>
  v
    .split(/[,;/]|\band\b/i)
    .map((s) => s.trim())
    .filter(Boolean)

/* --------------------------------- spells -------------------------------- */

/** A homebrew spell is referred to (on characters, concentration, lore) as "wiki:<page id>". */
export const homebrewSpellRef = (pageId: string) => `wiki:${pageId}`
export function parseHomebrewSpellRef(ref: string | null | undefined): string | null {
  const m = /^wiki:([A-Za-z0-9-]{1,80})$/.exec(ref ?? '')
  return m ? m[1]! : null
}

export interface HomebrewSpell {
  id: string
  name: string
  /** 0 = cantrip. */
  level: number
  school: string
  castingTime: string
  range: string
  components: string
  duration: string
  concentration: boolean
  ritual: boolean
  classes: string[]
  /** Damage types it deals, lower case. */
  damage: string[]
  save: string
}

/** "Cantrip", "0", "3", "3rd", "Level 3", "3rd-level" → 0–9. */
export function parseSpellLevel(v: string): number {
  if (/cantrip/i.test(v)) return 0
  const m = /(\d)/.exec(v)
  return m ? Math.min(9, Number(m[1])) : 1
}

export function homebrewSpell(page: Pick<WikiPageRecord, 'id' | 'title' | 'data'>): HomebrewSpell {
  const f = page.data.fields
  const duration = field(f, 'duration')
  return {
    id: page.id,
    name: page.title.trim() || 'Untitled spell',
    level: parseSpellLevel(field(f, 'level')),
    school: field(f, 'school'),
    castingTime: field(f, 'castingTime'),
    range: field(f, 'range'),
    components: field(f, 'components'),
    duration,
    concentration: isOn(f.concentration) || /^concentration/i.test(duration),
    ritual: isOn(f.ritual),
    classes: list(field(f, 'classes')),
    damage: list(field(f, 'damage').toLowerCase()),
    save: field(f, 'save')
  }
}

/**
 * A homebrew spell in the SRD shape, so the compendium filters and lore matching (school, damage
 * types) work on it. `desc` is the page's text plus "<type> damage" for each damage type.
 */
export function homebrewSpellAsSrd(page: Pick<WikiPageRecord, 'id' | 'title' | 'data'>, text = ''): SrdSpell {
  const s = homebrewSpell(page)
  return {
    slug: page.id.toLowerCase(),
    name: s.name,
    level: s.level,
    school: s.school,
    castingTime: s.castingTime,
    range: s.range,
    components: s.components,
    duration: s.duration,
    concentration: s.concentration,
    ritual: s.ritual,
    classes: s.classes,
    desc: [text, ...s.damage.map((d) => `Deals ${d} damage.`)].filter(Boolean).join('\n\n'),
    higherLevel: ''
  }
}

/* --------------------------------- items --------------------------------- */

/**
 * A world item page in the shape of an SRD magic item, so the compendium can list, filter and group it with the SRD's
 * (`slug` = the page id). Attunement "no" / "none" counts as none.
 */
export function homebrewItemAsSrd(page: Pick<WikiPageRecord, 'id' | 'title' | 'data'>, text = ''): SrdMagicItem {
  const f = page.data.fields
  const category = (f.itemType ?? '').trim() || 'Wondrous Item'
  const rarity = (f.rarity ?? '').trim()
  const rawAttune = (f.attunement ?? '').trim()
  const attunement = /^(no|none|n\/a|-|—)?$/i.test(rawAttune) ? '' : rawAttune
  const value = (f.value ?? '').trim()
  return {
    slug: page.id.toLowerCase(),
    name: page.title.trim(),
    category,
    rarity,
    attunement,
    subtitle: [category, rarity.toLowerCase()].filter(Boolean).join(', ') + (attunement ? ' (requires attunement)' : ''),
    desc: text,
    variants: [],
    ...(value ? { price: value } : {})
  }
}

/* -------------------------------- classes -------------------------------- */

/** How a class (or a subclass of a non-caster) gains spell slots. */
export type CasterProgression = 'full' | 'half' | 'halfUp' | 'third' | 'pact' | 'none'

export const CASTER_LABELS: Record<CasterProgression, string> = {
  full: 'Full caster',
  half: 'Half caster',
  halfUp: 'Half caster (rounded up)',
  third: 'Third caster',
  pact: 'Pact magic',
  none: 'None'
}

/** Reads a caster field written as a label or loosely ("half, rounded up", "1/3", "warlock-style"). */
export function parseCasterProgression(v: string): CasterProgression {
  const t = v.toLowerCase()
  if (!t.trim() || /^(no|none|non|—|-)/.test(t.trim())) return 'none'
  if (/pact|warlock/.test(t)) return 'pact'
  if (/third|1\/3/.test(t)) return 'third'
  if (/half|1\/2/.test(t)) return /up|artificer/.test(t) ? 'halfUp' : 'half'
  if (/full|wizard|cleric/.test(t)) return 'full'
  return 'none'
}

/** "d10", "1d10", "10" → 10; null when unreadable. */
export function parseHitDie(v: string): number | null {
  const m = /(?:^|d)\s*(4|6|8|10|12|20)\b/i.exec(v.trim())
  return m ? Number(m[1]) : null
}

export interface HomebrewCaster {
  name: string
  progression: CasterProgression
  /** Classes only. */
  hitDie: number | null
  /** Subclasses: the class they belong to ('' = any). */
  className: string
  kind: 'class' | 'subclass'
}

/** The world's homebrew classes and subclasses as the slot and hit dice tables read them. */
export function homebrewCasters(pages: Pick<WikiPageRecord, 'type' | 'title' | 'data'>[]): HomebrewCaster[] {
  const out: HomebrewCaster[] = []
  for (const p of pages) {
    if (p.type !== 'class' && p.type !== 'subclass') continue
    const name = p.title.trim()
    if (!name) continue
    const f = p.data.fields
    out.push({
      name,
      progression: parseCasterProgression(field(f, 'caster')),
      hitDie: p.type === 'class' ? parseHitDie(field(f, 'hitDie')) : null,
      className: p.type === 'subclass' ? field(f, 'className') : '',
      kind: p.type
    })
  }
  return out
}

/** Whether a class string names one of the world's homebrew classes or subclasses. */
export function namesHomebrew(classes: string, casters: HomebrewCaster[]): boolean {
  return casters.some((c) => mentionsName(c.name, classes))
}

/** Homebrew class name → hit die, for `hitDieFor`'s `extra`. */
export function homebrewHitDice(casters: HomebrewCaster[]): Record<string, number> {
  return Object.fromEntries(casters.filter((c) => c.kind === 'class' && c.hitDie).map((c) => [c.name, c.hitDie!]))
}

/* -------------------------------- species -------------------------------- */

export interface HomebrewSpecies {
  name: string
  size: string
  /** Walking speed in feet (null when not given). */
  speed: number | null
  darkvision: string
}

export function homebrewSpecies(page: Pick<WikiPageRecord, 'title' | 'data'>): HomebrewSpecies {
  const f = page.data.fields
  const sp = /(\d{1,3})/.exec(field(f, 'speed'))
  return { name: page.title.trim(), size: field(f, 'size'), speed: sp ? Number(sp[1]) : null, darkvision: field(f, 'darkvision') }
}

const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

/** Whether `text` names `name` as whole words (case-insensitive): "Fighter (Rune Knight) 3" names "Rune Knight". */
export function mentionsName(name: string, text: string): boolean {
  const n = name.trim().toLowerCase()
  return !!n && new RegExp(`(^|[^a-z0-9])${escape(n)}($|[^a-z0-9])`).test(text.toLowerCase())
}
