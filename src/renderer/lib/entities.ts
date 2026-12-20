import { BookOpen, BookMarked, Dices, Hourglass, Map as MapIcon, ScrollText, Shield, Skull, Swords, UserRound, type LucideIcon } from 'lucide-react'
import type { CreatureKind } from '@shared/domain'
import type { EntityKind } from '@shared/richtext'

export const ENTITY_META: Record<EntityKind, { label: string; icon: LucideIcon }> = {
  wiki: { label: 'Wiki', icon: BookOpen },
  creature: { label: 'NPC / Monster', icon: UserRound },
  quest: { label: 'Quest', icon: ScrollText },
  character: { label: 'Player Character', icon: Shield },
  map: { label: 'Map', icon: MapIcon },
  encounter: { label: 'Encounter', icon: Swords },
  table: { label: 'Random Table', icon: Dices },
  compendium: { label: 'Compendium', icon: BookMarked },
  history: { label: 'World History', icon: Hourglass }
}

export const CREATURE_META: Record<CreatureKind, { label: string; plural: string; icon: LucideIcon; color: string }> = {
  npc: { label: 'NPC', plural: 'NPCs', icon: UserRound, color: '#a78bfa' },
  monster: { label: 'Monster', plural: 'Monsters', icon: Skull, color: '#ef4444' }
}

/** Case-insensitive "every token appears" match used by list filters and pickers. */
export function matchesQuery(haystack: string, query: string): boolean {
  const hay = haystack.toLowerCase()
  return query
    .toLowerCase()
    .split(/\s+/)
    .filter(Boolean)
    .every((tok) => hay.includes(tok))
}
