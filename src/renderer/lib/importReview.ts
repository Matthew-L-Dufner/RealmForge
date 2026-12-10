/**
 * The import review screen works on flat rows: one per bundle entry, with a kind the DM can
 * change (a "lore" guess can become an NPC), a name, an include checkbox and the body text.
 * `fromReview()` turns the rows back into a bundle, converting entries whose kind changed.
 */
import { emptyRoleplay, type WikiType } from '@shared/domain'
import {
  emptyBundle,
  type BundleCreature,
  type BundleMap,
  type BundleQuest,
  type BundleTable,
  type BundleWikiPage,
  type ImportBundle
} from '@shared/importBundle'
import type { AnalysisNote } from './docAnalyzer'

export const REVIEW_KINDS = ['location', 'faction', 'lore', 'shop', 'item', 'npc', 'monster', 'quest', 'table', 'map'] as const
export type ReviewKind = (typeof REVIEW_KINDS)[number]

export const REVIEW_KIND_LABEL: Record<ReviewKind, string> = {
  location: 'Location',
  faction: 'Faction',
  lore: 'Lore',
  shop: 'Shop',
  item: 'Magic item',
  npc: 'NPC',
  monster: 'Monster',
  quest: 'Quest',
  table: 'Random table',
  map: 'Map'
}

/** Kinds a row can be switched to (tables and maps have their own structure). */
export function kindOptions(kind: ReviewKind): ReviewKind[] {
  if (kind === 'table' || kind === 'map') return [kind]
  return REVIEW_KINDS.filter((k) => k !== 'table' && k !== 'map')
}

export interface ReviewItem {
  uid: string
  kind: ReviewKind
  name: string
  include: boolean
  /** Markdown body: page content / creature or quest notes / table description. */
  text: string
  confidence: AnalysisNote['confidence'] | null
  reason: string
  /** Something with this name already exists in the world (unchecked by default). */
  exists: boolean
  source: { wiki?: BundleWikiPage; creature?: BundleCreature; quest?: BundleQuest; table?: BundleTable; map?: BundleMap }
}

export interface ExistingNames {
  wiki: Set<string>
  creature: Set<string>
  quest: Set<string>
  table: Set<string>
  map: Set<string>
}

const norm = (s: string) => s.trim().toLowerCase()

export function toReview(bundle: ImportBundle, notes: AnalysisNote[], existing: ExistingNames): ReviewItem[] {
  let n = 0
  const uid = () => `r${++n}`
  const note = (name: string) => notes.find((x) => x.name === name)
  const row = (kind: ReviewKind, name: string, text: string, exists: boolean, source: ReviewItem['source']): ReviewItem => {
    const hint = note(name)
    return { uid: uid(), kind, name, include: !exists, text, confidence: hint?.confidence ?? null, reason: hint?.reason ?? '', exists, source }
  }
  return [
    ...bundle.creatures.map((c) => row(c.kind, c.name, c.notes, existing.creature.has(norm(c.name)), { creature: c })),
    ...bundle.quests.map((q) => row('quest', q.title, q.notes, existing.quest.has(norm(q.title)), { quest: q })),
    ...bundle.wiki.map((w) => row(w.type, w.title, w.content, existing.wiki.has(norm(w.title)), { wiki: w })),
    ...bundle.tables.map((t) => row('table', t.name, t.description, existing.table.has(norm(t.name)), { table: t })),
    ...bundle.maps.map((m) => row('map', m.name, '', existing.map.has(norm(m.name)), { map: m }))
  ]
}

const firstLine = (text: string) => {
  const flat = text.replace(/[#>*_[\]]/g, '').replace(/\s+/g, ' ').trim()
  const m = /^(.{10,}?[.!?])(\s|$)/.exec(flat)
  return (m ? m[1]! : flat).slice(0, 200)
}

/** Builds the bundle to import from the checked rows. */
export function fromReview(items: ReviewItem[], name: string): ImportBundle {
  const out = emptyBundle(name)
  for (const it of items) {
    if (!it.include || !it.name.trim()) continue
    const title = it.name.trim()
    const { wiki, creature, quest, table, map } = it.source
    switch (it.kind) {
      case 'location':
      case 'faction':
      case 'lore':
      case 'shop':
      case 'item': {
        const type: WikiType = it.kind
        out.wiki.push({
          title,
          type,
          parent: wiki?.parent ?? null,
          fields: wiki && wiki.type === type ? wiki.fields : {},
          tags: wiki?.tags ?? creature?.tags ?? [],
          content: it.text,
          inventory: type === 'shop' ? (wiki?.inventory ?? []) : []
        })
        break
      }
      case 'npc':
      case 'monster':
        out.creatures.push({
          name: title,
          kind: it.kind,
          roleplay: creature?.roleplay ?? emptyRoleplay(),
          stats: creature?.stats ?? null,
          notes: it.text,
          tags: creature?.tags ?? wiki?.tags ?? []
        })
        break
      case 'quest':
        out.quests.push({
          title,
          status: quest?.status ?? 'rumor',
          summary: quest?.summary || firstLine(it.text),
          giver: quest?.giver ?? null,
          stages: quest?.stages ?? [],
          rewards: quest?.rewards ?? '',
          xp: quest?.xp ?? null,
          notes: it.text
        })
        break
      case 'table':
        if (table) out.tables.push({ ...table, name: title, description: it.text })
        break
      case 'map':
        if (map) out.maps.push({ ...map, name: title })
        break
    }
  }
  return out
}

/** One-line summary of a row for the review list. */
export function reviewSummary(it: ReviewItem): string {
  const { creature, quest, table, map, wiki } = it.source
  if ((it.kind === 'npc' || it.kind === 'monster') && creature?.stats) {
    const s = creature.stats
    return `CR ${s.cr} · AC ${s.ac} · HP ${s.hp} · ${s.actions.length} action${s.actions.length === 1 ? '' : 's'}`
  }
  if (it.kind === 'npc' && creature?.roleplay.role) return creature.roleplay.role
  if (it.kind === 'quest' && quest) return [quest.giver && `from ${quest.giver}`, quest.stages.length && `${quest.stages.length} stages`, quest.xp && `${quest.xp} XP`].filter(Boolean).join(' · ')
  if (it.kind === 'table' && table) return `${table.dice || 'd' + table.entries.reduce((s, e) => s + e.weight, 0)} · ${table.entries.length} entries`
  if (it.kind === 'map' && map) return `${map.pins.length} pins · ${map.zones.length} zones`
  if (it.kind === 'shop' && wiki?.inventory.length) return `${wiki.inventory.length} items for sale`
  if (it.kind === 'item' && wiki?.fields.rarity) return [wiki.fields.itemType, wiki.fields.rarity].filter(Boolean).join(', ')
  return firstLine(it.text)
}
