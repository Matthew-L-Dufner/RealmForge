/**
 * The bundled SRD compendium: spells and magic items for SRD 5.1 (2014) and 5.2 (2024), built
 * by `scripts/build-compendium.mjs` (CC-BY-4.0), and for SRD 3.5, built by
 * `scripts/build-srd35.mjs` (Open Game Content, OGL 1.0a). See `renderer/data/SRD-NOTICE.md`.
 *
 * Compendium entries are linkable like world entries, as `EntityRef { kind: 'compendium', id }`
 * with ids such as "spell:5.2:fireball" or "item:5.1:bag-of-holding". The data ships with every
 * install, so links to it stay valid in exported campaigns.
 */

export type SrdEdition = '5.1' | '5.2' | '3.5'
export const SRD_EDITIONS: SrdEdition[] = ['5.2', '5.1', '3.5']

export interface SrdSpell {
  slug: string
  name: string
  /** 0 = cantrip. */
  level: number
  school: string
  castingTime: string
  range: string
  /** "V, S, M (a pinch of sulfur)" */
  components: string
  duration: string
  concentration: boolean
  ritual: boolean
  classes: string[]
  /** Paragraphs separated by blank lines; markdown tables and `#####` headings may appear. */
  desc: string
  higherLevel: string
  /* SRD 3.5 only (`level` is then the lowest class level). */
  /** Level per class, e.g. { Sorcerer: 3, Wizard: 3 }. */
  classLevels?: Record<string, number>
  /** The level line as printed, e.g. "Brd 1, Clr 1, Healing 1". */
  levelText?: string
  /** Domains with their level, e.g. ["Healing 1"]. */
  domains?: string[]
  /** School with subschool and descriptors, e.g. "Evocation [Fire]". */
  schoolText?: string
  /** "Target", "Area", "Effect" or a combination; `target` is its text. */
  targetLabel?: string
  target?: string
  /** Saving throw and spell resistance lines. */
  save?: string
  sr?: string
}

export interface SrdMagicItem {
  slug: string
  name: string
  /** Wondrous Item, Armor, Weapon, Potion, Ring, Rod, Scroll, Staff, Wand, Ammunition. */
  category: string
  /** Common, Uncommon, Rare, Very Rare, Legendary, Artifact, Varies, or a combined text. */
  rarity: string
  /** "" or e.g. "requires attunement by a cleric". */
  attunement: string
  /** The item line, e.g. "Wondrous item, rare (requires attunement)". */
  subtitle: string
  desc: string
  /** Slugs of the specific items of a generic one ("Armor, +1" for "Armor, +1, +2, or +3"). */
  variants: string[]
  /* SRD 3.5 only (no rarity or attunement). */
  /** "Moderate conjuration" */
  aura?: string
  casterLevel?: number
  /** Creation requirements, e.g. "Craft Wondrous Item, secret chest." */
  construction?: string
  /** Market price as printed ("2,500 gp", "+1 bonus") and in gp (0 when it varies). */
  price?: string
  priceGp?: number
  weight?: string
}

export interface Compendium {
  edition: SrdEdition
  spells: SrdSpell[]
  items: SrdMagicItem[]
}

export type CompendiumKind = 'spell' | 'item'

export interface CompendiumKey {
  type: CompendiumKind
  edition: SrdEdition
  slug: string
}

export const compendiumId = (type: CompendiumKind, edition: SrdEdition, slug: string) => `${type}:${edition}:${slug}`

export function parseCompendiumId(id: string): CompendiumKey | null {
  const m = /^(spell|item):(5\.1|5\.2|3\.5):([a-z0-9-]{1,120})$/.exec(id)
  return m ? { type: m[1] as CompendiumKind, edition: m[2] as SrdEdition, slug: m[3]! } : null
}

/** SRD edition for a campaign's rules setting (5.5e → SRD 5.2, 5e → SRD 5.1, 3.5e → SRD 3.5). */
export const editionForRules = (rules: string | null | undefined): SrdEdition => (rules === '3.5e' ? '3.5' : rules === '5e' ? '5.1' : '5.2')

export const SPELL_SCHOOLS = ['Abjuration', 'Conjuration', 'Divination', 'Enchantment', 'Evocation', 'Illusion', 'Necromancy', 'Transmutation'] as const

/** Rarity tier for sorting and filtering (combined texts such as "Uncommon (+1), Rare (+2)…" sort by their first tier). */
export const RARITY_ORDER = ['Common', 'Uncommon', 'Rare', 'Very Rare', 'Legendary', 'Artifact', 'Varies'] as const
export type RarityTier = (typeof RARITY_ORDER)[number]

export function rarityTier(rarity: string): RarityTier {
  const r = rarity.toLowerCase()
  if (r.startsWith('very rare')) return 'Very Rare'
  for (const t of RARITY_ORDER) if (r.startsWith(t.toLowerCase())) return t
  return 'Varies'
}

/**
 * Suggested value in gp of a magic item by rarity, from the SRD 5.2 "Magic Item Rarity" table
 * (Common 100 … Legendary 200,000). Artifacts and items of varying rarity have none (0).
 */
export const RARITY_VALUE_GP: Record<RarityTier, number> = {
  Common: 100,
  Uncommon: 400,
  Rare: 4000,
  'Very Rare': 40000,
  Legendary: 200000,
  Artifact: 0,
  Varies: 0
}

/** "Cantrip" / "1st-level" style label: "Level 3 Evocation" (5.2), "3rd-level evocation" (5.1) or "Evocation [Fire] · Sor/Wiz 3" (3.5). */
export function spellLevelLabel(s: Pick<SrdSpell, 'level' | 'school'> & Partial<Pick<SrdSpell, 'levelText' | 'schoolText'>>, edition: SrdEdition): string {
  if (edition === '3.5') return `${s.schoolText || s.school} · ${s.levelText || `level ${s.level}`}`
  if (s.level === 0) return edition === '5.2' ? `${s.school} Cantrip` : `${s.school} cantrip`
  if (edition === '5.2') return `Level ${s.level} ${s.school}`
  const suffix = s.level === 1 ? 'st' : s.level === 2 ? 'nd' : s.level === 3 ? 'rd' : 'th'
  return `${s.level}${suffix}-level ${s.school.toLowerCase()}`
}
