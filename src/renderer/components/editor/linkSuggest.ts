import { create } from 'zustand'
import type { WikiType } from '@shared/domain'
import type { EntityRef } from '@shared/richtext'
import type { EntityEntry } from '../../stores/entityIndex'

export type LinkItem =
  | { type: 'entity'; entry: EntityEntry }
  | { type: 'create'; target: 'wiki'; wikiType: WikiType; title: string; label: string }
  | { type: 'create'; target: 'npc'; title: string; label: string }

export interface LinkAttrs extends EntityRef {
  label: string
}

interface LinkSuggestState {
  open: boolean
  items: LinkItem[]
  index: number
  rect: DOMRect | null
  choose: ((item: LinkItem) => void) | null
  move(delta: number): void
}

/** State of the `[[` autocomplete popup, driven by the TipTap suggestion plugin. */
export const useLinkSuggest = create<LinkSuggestState>((set, get) => ({
  open: false,
  items: [],
  index: 0,
  rect: null,
  choose: null,
  move: (delta) => {
    const n = get().items.length
    if (n === 0) return
    set({ index: (get().index + delta + n) % n })
  }
}))
