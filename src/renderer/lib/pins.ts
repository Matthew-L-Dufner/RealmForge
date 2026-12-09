import { Coins, Flag, MapPin, Skull, Swords, UserRound, type LucideIcon } from 'lucide-react'
import type { PinCategory } from '@shared/domain'

export interface PinCategoryMeta {
  label: string
  color: string
  glyph: string
  icon: LucideIcon
}

export const PIN_META: Record<PinCategory, PinCategoryMeta> = {
  location: { label: 'Location', color: '#60a5fa', glyph: 'L', icon: MapPin },
  quest: { label: 'Quest', color: '#f5b544', glyph: '!', icon: Flag },
  encounter: { label: 'Encounter', color: '#ef4444', glyph: 'E', icon: Swords },
  npc: { label: 'NPC', color: '#a78bfa', glyph: 'N', icon: UserRound },
  shop: { label: 'Shop', color: '#34d399', glyph: '$', icon: Coins },
  trap: { label: 'Trap / Secret', color: '#f472b6', glyph: 'T', icon: Skull }
}

/** Categories that describe the world itself and default to being shared by all campaigns. */
export function isWorldCategory(category: PinCategory): boolean {
  return category === 'location' || category === 'shop' || category === 'npc'
}
