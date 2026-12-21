import { Award, BookMarked, Castle, Footprints, Gem, GitBranch, Hammer, Landmark, Store, Sun, Swords, WandSparkles, type LucideIcon } from 'lucide-react'
import { SPELL_SCHOOLS } from '@shared/compendium'
import type { WikiType } from '@shared/domain'
import { CASTER_LABELS, homebrewSpell, isOn } from '@shared/homebrew'

export interface WikiFieldDef {
  key: string
  label: string
  placeholder?: string
  /** Suggestions (a datalist; any text is kept). */
  options?: readonly string[]
  /** `toggle`: a switch that stores "yes" or "". */
  kind?: 'text' | 'toggle'
  /** Spans both columns of the field grid. */
  wide?: boolean
}

export interface WikiTypeMeta {
  label: string
  plural: string
  icon: LucideIcon
  color: string
  fields: WikiFieldDef[]
  /** `homebrew`: listed on the Homebrew page (and the compendium) instead of the World Wiki. Magic items are on both. */
  group: 'world' | 'homebrew'
}

export const ITEM_RARITIES = ['Common', 'Uncommon', 'Rare', 'Very Rare', 'Legendary', 'Artifact'] as const

const ABILITY_OPTIONS = ['STR', 'DEX', 'CON', 'INT', 'WIS', 'CHA'] as const

/** Kinds of place, group, lore and deity: the suggestions of each type's kind field (any text is kept). */
export const LOCATION_KINDS = ['Region', 'City', 'Town', 'Village', 'Dungeon', 'Wilderness', 'Landmark', 'Building', 'Plane'] as const
export const FACTION_KINDS = [
  'Religious organization',
  'Guild',
  'Noble house',
  'Government',
  'Military order',
  'Knightly order',
  'Arcane order',
  'Criminal organization',
  'Secret society',
  'Cult',
  'Mercenary company',
  'Merchant company',
  'Adventuring company',
  'Tribe or clan'
] as const
export const LORE_CATEGORIES = ['History', 'Religion', 'Legend', 'Culture', 'Magic', 'Prophecy'] as const
export const DEITY_RANKS = ['Greater deity', 'Lesser deity', 'Demigod', 'Saint', 'Primordial', 'Patron'] as const
const CASTER_OPTIONS = Object.values(CASTER_LABELS)

export const WIKI_META: Record<WikiType, WikiTypeMeta> = {
  location: {
    group: 'world',
    label: 'Location',
    plural: 'Locations',
    icon: Castle,
    color: '#60a5fa',
    fields: [
      {
        key: 'kind',
        label: 'Kind',
        options: LOCATION_KINDS
      },
      { key: 'region', label: 'Region', placeholder: 'Sword Coast' },
      { key: 'population', label: 'Population', placeholder: '~1,200' },
      { key: 'ruler', label: 'Ruled by', placeholder: 'Lord Neverember' }
    ]
  },
  faction: {
    group: 'world',
    label: 'Faction',
    plural: 'Factions',
    icon: Landmark,
    color: '#f472b6',
    fields: [
      { key: 'kind', label: 'Kind', options: FACTION_KINDS, placeholder: 'Guild, religious organization…' },
      { key: 'leader', label: 'Leader' },
      { key: 'headquarters', label: 'Headquarters' },
      { key: 'alignment', label: 'Alignment' },
      { key: 'goals', label: 'Goals', placeholder: 'What do they want?' },
      { key: 'subclasses', label: 'Subclasses', placeholder: 'Faction subclasses, comma separated (renown)' }
    ]
  },
  lore: {
    group: 'world',
    label: 'Lore',
    plural: 'Lore',
    icon: BookMarked,
    color: '#a78bfa',
    fields: [
      { key: 'category', label: 'Category', options: LORE_CATEGORIES },
      { key: 'era', label: 'Era / date' }
    ]
  },
  deity: {
    group: 'world',
    label: 'Deity',
    plural: 'Deities',
    icon: Sun,
    color: '#fde047',
    fields: [
      { key: 'epithet', label: 'Known as', placeholder: 'The Lady of Tides' },
      { key: 'rank', label: 'Rank', options: DEITY_RANKS },
      { key: 'alignment', label: 'Alignment' },
      { key: 'domains', label: 'Domains', placeholder: 'Life, Tempest' },
      { key: 'symbol', label: 'Holy symbol', placeholder: 'A silver wave' },
      { key: 'pantheon', label: 'Pantheon' },
      { key: 'realm', label: 'Realm', placeholder: 'Where the deity dwells' },
      { key: 'worshippers', label: 'Worshippers', placeholder: 'Sailors, fishers' }
    ]
  },
  shop: {
    group: 'world',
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
    group: 'world',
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
  },
  spell: {
    label: 'Spell',
    plural: 'Spells',
    icon: WandSparkles,
    color: '#c084fc',
    group: 'homebrew',
    fields: [
      { key: 'level', label: 'Level', options: ['Cantrip', '1', '2', '3', '4', '5', '6', '7', '8', '9'] },
      { key: 'school', label: 'School', options: SPELL_SCHOOLS },
      { key: 'castingTime', label: 'Casting time', placeholder: '1 action', options: ['1 action', '1 bonus action', '1 reaction', '1 minute', '10 minutes', '1 hour'] },
      { key: 'range', label: 'Range', placeholder: '60 feet', options: ['Self', 'Touch', '30 feet', '60 feet', '120 feet'] },
      { key: 'components', label: 'Components', placeholder: 'V, S, M (a sprig of thorn)' },
      { key: 'duration', label: 'Duration', placeholder: 'Up to 1 minute', options: ['Instantaneous', '1 round', 'Up to 1 minute', 'Up to 10 minutes', '1 hour', '8 hours', '24 hours'] },
      { key: 'concentration', label: 'Concentration', kind: 'toggle' },
      { key: 'ritual', label: 'Ritual', kind: 'toggle' },
      { key: 'classes', label: 'Classes', placeholder: 'Druid, Ranger' },
      { key: 'damage', label: 'Damage types', placeholder: 'piercing, poison' },
      { key: 'save', label: 'Saving throw', options: ABILITY_OPTIONS }
    ]
  },
  class: {
    label: 'Class',
    plural: 'Classes',
    icon: Swords,
    color: '#fb923c',
    group: 'homebrew',
    fields: [
      { key: 'hitDie', label: 'Hit die', options: ['d6', 'd8', 'd10', 'd12'] },
      { key: 'caster', label: 'Spell slots', options: CASTER_OPTIONS },
      { key: 'spellAbility', label: 'Spellcasting ability', options: ABILITY_OPTIONS },
      { key: 'primaryAbility', label: 'Primary ability', options: ABILITY_OPTIONS },
      { key: 'saves', label: 'Saving throws', placeholder: 'STR, CON' },
      { key: 'armor', label: 'Armor', placeholder: 'Light and medium armor, shields' },
      { key: 'weapons', label: 'Weapons', placeholder: 'Simple and martial weapons' },
      { key: 'skills', label: 'Skills', placeholder: 'Choose 2 from Athletics, Nature, Survival' }
    ]
  },
  subclass: {
    label: 'Subclass',
    plural: 'Subclasses',
    icon: GitBranch,
    color: '#fdba74',
    group: 'homebrew',
    fields: [
      { key: 'className', label: 'Class', placeholder: 'Fighter' },
      { key: 'gainedAt', label: 'Gained at level', placeholder: '3' },
      { key: 'caster', label: 'Spell slots', options: CASTER_OPTIONS, placeholder: 'Only for a subclass of a class that casts no spells' }
    ]
  },
  species: {
    label: 'Species',
    plural: 'Species',
    icon: Footprints,
    color: '#4ade80',
    group: 'homebrew',
    fields: [
      { key: 'size', label: 'Size', options: ['Tiny', 'Small', 'Medium', 'Small or Medium', 'Large'] },
      { key: 'speed', label: 'Speed', placeholder: '30 feet' },
      { key: 'creatureType', label: 'Creature type', options: ['Humanoid', 'Fey', 'Construct', 'Elemental', 'Plant', 'Undead'] },
      { key: 'darkvision', label: 'Darkvision', placeholder: '60 feet' },
      { key: 'languages', label: 'Languages', placeholder: 'Common and one more' },
      { key: 'abilityScores', label: 'Ability scores', placeholder: '+2 WIS, +1 CON (if your rules give them)' }
    ]
  },
  feat: {
    label: 'Feat',
    plural: 'Feats',
    icon: Award,
    color: '#38bdf8',
    group: 'homebrew',
    fields: [
      { key: 'category', label: 'Category', options: ['Origin', 'General', 'Fighting Style', 'Epic Boon'] },
      { key: 'prerequisite', label: 'Prerequisite', placeholder: 'Level 4+, Wisdom 13+' },
      { key: 'abilityIncrease', label: 'Ability increase', placeholder: '+1 WIS or CON' },
      { key: 'repeatable', label: 'Repeatable', kind: 'toggle' }
    ]
  },
  recipe: {
    label: 'Recipe',
    plural: 'Recipes',
    icon: Hammer,
    color: '#fb923c',
    group: 'homebrew',
    fields: [
      { key: 'profession', label: 'Profession', placeholder: 'Smithing' },
      { key: 'complexity', label: 'Complexity', options: ['Simple', 'Standard', 'Complex'], placeholder: 'A complexity of the crafting rule' },
      { key: 'dc', label: 'DC', placeholder: 'Empty: by material tier and complexity' },
      { key: 'blocks', label: 'Work blocks', placeholder: '6, 12–18, or Common 1, Rare 2' },
      { key: 'materials', label: 'Materials', placeholder: '2 Iron ingot, 1 Leather strip', wide: true },
      { key: 'result', label: 'Result', placeholder: '10 Arrows (empty: one of the page title)' },
      { key: 'makes', label: 'Items it covers', placeholder: 'Longsword, Scimitar, Rapier' },
      { key: 'tier', label: 'Material tier', placeholder: 'Empty: chosen when crafting' },
      { key: 'rank', label: 'Minimum rank', placeholder: '0' }
    ]
  }
}

/** World Wiki types and Homebrew types, in list order (magic items are in both). */
export const WORLD_WIKI_TYPES: WikiType[] = ['location', 'faction', 'lore', 'deity', 'shop', 'item']
export const HOMEBREW_WIKI_TYPES: WikiType[] = ['spell', 'class', 'subclass', 'species', 'feat', 'recipe', 'item']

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
      return pick('kind', 'leader')
    case 'lore':
      return pick('category', 'era')
    case 'deity':
      return pick('epithet', 'domains') || pick('rank', 'pantheon')
    case 'shop':
      return pick('owner', 'location')
    case 'item':
      return pick('rarity', 'itemType')
    case 'spell': {
      const sp = homebrewSpell({ id: '', title: '', data: { fields } })
      return [sp.level === 0 ? 'Cantrip' : `Level ${sp.level}`, sp.school, sp.concentration && 'concentration', sp.ritual && 'ritual'].filter(Boolean).join(' · ')
    }
    case 'class':
      return pick('hitDie', 'caster')
    case 'subclass':
      return pick('className', 'caster')
    case 'species':
      return pick('size', 'speed')
    case 'feat':
      return [fields.category?.trim(), fields.prerequisite?.trim() && `needs ${fields.prerequisite.trim()}`, isOn(fields.repeatable) && 'repeatable'].filter(Boolean).join(' · ')
    case 'recipe':
      return [pick('profession', 'complexity'), fields.blocks?.trim() && `${fields.blocks.trim()} blocks`].filter(Boolean).join(' · ')
  }
}
