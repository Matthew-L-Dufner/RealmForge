/**
 * Compendium helpers: SRD description text → blocks (paragraphs, headings, tables), dice in
 * spell text, and the spell / magic item filters of the Compendium page.
 */
import { compendiumId, RARITY_VALUE_GP, rarityTier, type Compendium, type SrdEdition, type SrdMagicItem, type SrdSpell } from '@shared/compendium'
import type { ImportBundle } from '@shared/importBundle'
import { matchesQuery } from './entities'

export type TextBlock = { type: 'p'; text: string } | { type: 'h'; text: string } | { type: 'table'; head: string[]; rows: string[][] }

const cells = (line: string) =>
  line
    .trim()
    .replace(/^\|/, '')
    .replace(/\|$/, '')
    .split('|')
    .map((c) => c.trim())

/** Splits SRD text into paragraphs, `#` headings and `| a | b |` tables. */
export function textBlocks(text: string): TextBlock[] {
  const out: TextBlock[] = []
  for (const para of text.split(/\n\s*\n/)) {
    const lines = para.split('\n').map((l) => l.trim()).filter(Boolean)
    if (!lines.length) continue
    if (lines.every((l) => l.startsWith('|'))) {
      const rows = lines.filter((l) => !/^\|?\s*:?-{2,}/.test(l)).map(cells)
      const [head = [], ...body] = rows
      out.push({ type: 'table', head, rows: body })
      continue
    }
    const h = /^#{1,6}\s+(.*)$/.exec(lines[0]!)
    if (h) {
      out.push({ type: 'h', text: h[1]!.trim() })
      if (lines.length > 1) out.push({ type: 'p', text: lines.slice(1).join(' ') })
      continue
    }
    out.push({ type: 'p', text: lines.join(' ') })
  }
  return out
}

export type DiceSegment = { text: string } | { text: string; roll: string }

/** Dice in prose ("8d6", "1d10 + 4", "4d4 acid damage") become rollable segments. */
export function splitDice(text: string): DiceSegment[] {
  const out: DiceSegment[] = []
  let last = 0
  for (const m of text.matchAll(/\b(\d{1,3}d(?:4|6|8|10|12|20|100))(\s*[+−-]\s*\d{1,3}\b(?!d))?/g)) {
    const idx = m.index ?? 0
    if (idx > last) out.push({ text: text.slice(last, idx) })
    out.push({ text: m[0], roll: m[0].replace(/\s+/g, '').replace('−', '-') })
    last = idx + m[0].length
  }
  if (last < text.length) out.push({ text: text.slice(last) })
  return out
}

/** Spell filters of the Compendium page. */
export interface SpellFilter {
  query: string
  level: number | null
  school: string
  className: string
  concentration: boolean
  ritual: boolean
}

/** A spell's level for a class (3.5 spells differ by class, e.g. Cure Light Wounds is Rgr 2); its lowest level otherwise. */
export const spellLevelFor = (s: SrdSpell, className: string): number => (className ? s.classLevels?.[className] : undefined) ?? s.level

export function filterSpells(spells: SrdSpell[], f: SpellFilter): SrdSpell[] {
  const q = f.query.trim()
  return spells.filter(
    (s) =>
      (f.level === null || spellLevelFor(s, f.className) === f.level) &&
      (!f.school || s.school === f.school) &&
      (!f.className || s.classes.includes(f.className)) &&
      (!f.concentration || s.concentration) &&
      (!f.ritual || s.ritual) &&
      (!q || matchesQuery(`${s.name} ${s.schoolText ?? s.school} ${s.classes.join(' ')} ${s.domains?.join(' ') ?? ''}`, q))
  )
}

export interface ItemFilter {
  query: string
  rarity: string
  category: string
  attunement: '' | 'yes' | 'no'
}

export function filterItems(items: SrdMagicItem[], f: ItemFilter): SrdMagicItem[] {
  const q = f.query.trim()
  return items.filter(
    (i) =>
      (!f.rarity || rarityTier(i.rarity) === f.rarity) &&
      (!f.category || i.category === f.category) &&
      (!f.attunement || (f.attunement === 'yes') === !!i.attunement) &&
      (!q || matchesQuery(`${i.name} ${i.category} ${i.rarity} ${i.aura ?? ''}`, q))
  )
}

/** Every class that has at least one spell, sorted. */
export const spellClasses = (spells: SrdSpell[]) => [...new Set(spells.flatMap((s) => s.classes))].sort()

/** Spells grouped by level (cantrips first; by `className`'s level when given), names sorted. */
export function groupByLevel(spells: SrdSpell[], className = ''): [number, SrdSpell[]][] {
  const by = new Map<number, SrdSpell[]>()
  for (const s of spells) {
    const level = spellLevelFor(s, className)
    by.set(level, [...(by.get(level) ?? []), s])
  }
  return [...by.entries()].sort(([a], [b]) => a - b)
}

/* ----------------------------- items → wiki/loot ----------------------------- */

/** Wiki "Magic Item" type options (see `WIKI_TYPES.item` in lib/wiki); ammunition is listed as a weapon. */
const ITEM_TYPE_OPTION: Record<string, string> = { Ammunition: 'Weapon' }
const WIKI_RARITIES = new Set(['Common', 'Uncommon', 'Rare', 'Very Rare', 'Legendary', 'Artifact'])

/** True for generic items whose rarity depends on the variant ("Uncommon (+1), Rare (+2), or Very Rare (+3)"). */
export const variesInRarity = (rarity: string) => /,|\bor\b|varies/i.test(rarity)

/** Suggested value in gp of one item: its 3.5 market price, else by rarity (0 for artifacts and items whose rarity or price varies). */
export function itemValueGp(item: Pick<SrdMagicItem, 'rarity' | 'priceGp'>): number {
  if (typeof item.priceGp === 'number') return item.priceGp
  return variesInRarity(item.rarity) ? 0 : RARITY_VALUE_GP[rarityTier(item.rarity)]
}

/** An item's weight in pounds from text such as "4 lb", "1/2 lb." or "1 lb. each" (0 when none). */
export function itemWeightLb(weight: string | undefined): number {
  const m = /(\d+(?:\.\d+)?)(?:\s*\/\s*(\d+))?\s*(?:lb|pound)/i.exec(weight ?? '')
  if (!m) return 0
  const n = Number(m[1]) / (m[2] ? Number(m[2]) || 1 : 1)
  return Number.isFinite(n) ? Math.round(n * 100) / 100 : 0
}

/** Field values for a wiki page of type "item" made from a compendium item. */
export function itemPageFields(item: SrdMagicItem): Record<string, string> {
  const tier = rarityTier(item.rarity)
  const value = itemValueGp(item)
  return {
    itemType: ITEM_TYPE_OPTION[item.category] ?? item.category,
    rarity: !variesInRarity(item.rarity) && WIKI_RARITIES.has(tier) ? tier : '',
    attunement: item.attunement ? item.attunement.charAt(0).toUpperCase() + item.attunement.slice(1) : '',
    value: value ? `${value.toLocaleString('en-US')} gp` : ''
  }
}

/** Markdown marks (`*`, `_`, `~`, `[[`) in SRD prose would turn into formatting: escape them away. */
const plain = (s: string) => s.replace(/\*/g, '∗').replace(/~~/g, '~').replace(/\[\[/g, '[').replace(/\]\]/g, ']').replace(/(^|\s)_+|_+(\s|$)/g, '$1$2')

/** The token `itemPageMarkdown` puts where the link back to the compendium entry goes. */
export const COMPENDIUM_LINK_TOKEN = '__compendium__'

/**
 * Markdown (for `markdownToDoc`) of a wiki page made from a compendium item: its rarity line,
 * description (tables become bullet lists), and a `[[__compendium__]]` link the caller resolves to
 * the compendium entry.
 */
export function itemPageMarkdown(item: SrdMagicItem, edition: SrdEdition): string {
  const out: string[] = []
  if (edition === '3.5') {
    const line = [item.category, item.aura, item.casterLevel ? `CL ${item.casterLevel}` : ''].filter(Boolean).join(' · ')
    out.push(`*${plain(line)}*`)
  } else {
    const line = [item.category, item.rarity && item.rarity.toLowerCase() !== 'varies' ? item.rarity.toLowerCase() : 'rarity varies'].join(', ')
    out.push(`*${plain(line)}${item.attunement ? ` (${plain(item.attunement)})` : ''}*`)
  }
  for (const b of textBlocks(item.desc)) {
    if (b.type === 'p') out.push(plain(b.text))
    else if (b.type === 'h') out.push(`### ${plain(b.text)}`)
    else {
      const head = b.head.filter(Boolean)
      if (head.length) out.push(`**${plain(head.join(' · '))}**`)
      out.push(b.rows.map((r) => `- ${plain(r.filter(Boolean).join(' — '))}`).join('\n'))
    }
  }
  if (item.construction) out.push(`**Construction:** ${plain(item.construction)}`)
  if (item.price) out.push(`**Price:** ${plain(item.price)}${item.weight ? ` · **Weight:** ${plain(item.weight)}` : ''}`)
  out.push(`From the System Reference Document ${edition}: [[${COMPENDIUM_LINK_TOKEN}]]`)
  return out.join('\n\n')
}

/* ------------------------------ bundle spells ------------------------------ */

const spellKey = (name: string) => name.toLowerCase().replace(/[’']/g, '').replace(/[^a-z0-9]+/g, ' ').trim()

/** Finds a compendium spell by name (case, apostrophes and punctuation ignored). */
export function findSpellByName(c: Compendium, name: string): SrdSpell | undefined {
  const key = spellKey(name)
  return key ? c.spells.find((s) => spellKey(s.name) === key) : undefined
}

/**
 * Gives bundle characters' spells their compendium id, level and concentration when the name is
 * an SRD spell of `compendium`'s edition. Returns a new bundle (the same one when nothing changes).
 */
export function fillCharacterSpells(bundle: ImportBundle, compendium: Compendium): ImportBundle {
  if (!bundle.characters.some((c) => c.spells.some((s) => !s.ref))) return bundle
  return {
    ...bundle,
    characters: bundle.characters.map((c) => ({
      ...c,
      spells: c.spells.map((s) => {
        if (s.ref) return s
        const hit = findSpellByName(compendium, s.name)
        if (!hit) return s
        return {
          ...s,
          name: hit.name,
          ref: compendiumId('spell', compendium.edition, hit.slug),
          level: s.level ?? hit.level,
          concentration: s.concentration ?? hit.concentration
        }
      })
    }))
  }
}
