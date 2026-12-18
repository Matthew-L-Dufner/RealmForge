import { BookMarked, Castle, Gem, Landmark, Store, type LucideIcon } from 'lucide-react'
import type { WikiType } from '@shared/domain'

export interface WikiFieldDef {
  key: string
  label: string
  placeholder?: string
  /** Renders a select with these options (plus the current custom value). */
  options?: readonly string[]
}

export interface WikiTypeMeta {
  label: string
  plural: string
  icon: LucideIcon
  color: string
  fields: WikiFieldDef[]
}

export const ITEM_RARITIES = ['Common', 'Uncommon', 'Rare', 'Very Rare', 'Legendary', 'Artifact'] as const

export const WIKI_META: Record<WikiType, WikiTypeMeta> = {
  location: {
    label: 'Location',
    plural: 'Locations',
    icon: Castle,
    color: '#60a5fa',
    fields: [
      {
        key: 'kind',
        label: 'Kind',
        options: ['Region', 'City', 'Town', 'Village', 'Dungeon', 'Wilderness', 'Landmark', 'Building', 'Plane']
      },
      { key: 'region', label: 'Region', placeholder: 'Sword Coast' },
      { key: 'population', label: 'Population', placeholder: '~1,200' },
      { key: 'ruler', label: 'Ruled by', placeholder: 'Lord Neverember' }
    ]
  },
  faction: {
    label: 'Faction',
    plural: 'Factions',
    icon: Landmark,
    color: '#f472b6',
    fields: [
      { key: 'leader', label: 'Leader' },
      { key: 'headquarters', label: 'Headquarters' },
      { key: 'alignment', label: 'Alignment' },
      { key: 'goals', label: 'Goals', placeholder: 'What do they want?' },
      { key: 'subclasses', label: 'Subclasses', placeholder: 'Faction subclasses, comma separated (renown)' }
    ]
  },
  lore: {
    label: 'Lore',
    plural: 'Lore',
    icon: BookMarked,
    color: '#a78bfa',
    fields: [
      { key: 'category', label: 'Category', options: ['History', 'Religion', 'Legend', 'Culture', 'Magic', 'Prophecy'] },
      { key: 'era', label: 'Era / date' }
    ]
  },
  shop: {
    label: 'Shop',
    plural: 'Shops',
    icon: Store,
    color: '#34d399',
    fields: [
      { key: 'owner', label: 'Shopkeeper' },
      { key: 'location', label: 'Location' },
      { key: 'prices', label: 'Prices', options: ['Cheap (×0.8)', 'Standard', 'Expensive (×1.5)'] }
    ]
  },
  item: {
    label: 'Magic Item',
    plural: 'Magic Items',
    icon: Gem,
    color: '#f5b544',
    fields: [
      {
        key: 'itemType',
        label: 'Type',
        options: ['Armor', 'Potion', 'Ring', 'Rod', 'Scroll', 'Staff', 'Wand', 'Weapon', 'Wondrous Item']
      },
      { key: 'rarity', label: 'Rarity', options: ITEM_RARITIES },
      { key: 'attunement', label: 'Attunement', placeholder: 'Requires attunement by a wizard' },
      { key: 'value', label: 'Value', placeholder: '500 gp' }
    ]
  }
}

/** One-line subtitle for lists, built from the most telling field. */
export function wikiSubtitle(type: WikiType, fields: Record<string, string>): string {
  const pick = (...keys: string[]) =>
    keys
      .map((k) => fields[k]?.trim())
      .filter(Boolean)
      .join(' · ')
  switch (type) {
    case 'location':
      return pick('kind', 'region')
    case 'faction':
      return pick('leader')
    case 'lore':
      return pick('category', 'era')
    case 'shop':
      return pick('owner', 'location')
    case 'item':
      return pick('rarity', 'itemType')
  }
}
