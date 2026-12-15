/**
 * The bundled SRD compendium: spells and magic items for SRD 5.1 (2014) and 5.2 (2024), built
 * by `scripts/build-compendium.mjs` (CC-BY-4.0, see `renderer/data/SRD-NOTICE.md`).
 *
 * Compendium entries are linkable like world entries, as `EntityRef { kind: 'compendium', id }`
 * with ids such as "spell:5.2:fireball" or "item:5.1:bag-of-holding". The data ships with every
 * install, so links to it stay valid in exported campaigns.
 */

export type SrdEdition = '5.1' | '5.2'
export const SRD_EDITIONS: SrdEdition[] = ['5.2', '5.1']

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
  const m = /^(spell|item):(5\.1|5\.2):([a-z0-9-]{1,120})$/.exec(id)
  return m ? { type: m[1] as CompendiumKind, edition: m[2] as SrdEdition, slug: m[3]! } : null
}

/** SRD edition for a campaign's rules setting (5.5e → SRD 5.2; 5e and 3.5e → SRD 5.1). */
export const editionForRules = (rules: string | null | undefined): SrdEdition => (rules && rules !== '5.5e' ? '5.1' : '5.2')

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

/** "Cantrip" / "1st-level" style label: "Level 3 Evocation" (5.2) or "3rd-level evocation" (5.1). */
export function spellLevelLabel(s: Pick<SrdSpell, 'level' | 'school'>, edition: SrdEdition): string {
  if (s.level === 0) return edition === '5.2' ? `${s.school} Cantrip` : `${s.school} cantrip`
  if (edition === '5.2') return `Level ${s.level} ${s.school}`
  const suffix = s.level === 1 ? 'st' : s.level === 2 ? 'nd' : s.level === 3 ? 'rd' : 'th'
  return `${s.level}${suffix}-level ${s.school.toLowerCase()}`
}
