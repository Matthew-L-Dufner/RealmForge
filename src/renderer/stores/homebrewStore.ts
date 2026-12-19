import { useMemo } from 'react'
import { parseCompendiumId } from '@shared/compendium'
import type { EntityRef } from '@shared/richtext'
import type { WikiPageRecord } from '@shared/domain'
import { homebrewCasters, homebrewHitDice, homebrewSpell, homebrewSpellRef, parseHomebrewSpellRef, type HomebrewCaster } from '@shared/homebrew'
import type { CharacterSpell } from '@shared/spellcasting'
import { useWiki } from './codexStores'

/** The world's homebrew classes and subclasses (spell slots, hit dice). */
export function useHomebrewCasters(): HomebrewCaster[] {
  const pages = useWiki((s) => s.items)
  return useMemo(() => homebrewCasters(pages), [pages])
}

export const currentHomebrewCasters = (): HomebrewCaster[] => homebrewCasters(useWiki.getState().items)

/** Homebrew class name → hit die (for `hitDieFor`). */
export const currentHomebrewHitDice = (): Record<string, number> => homebrewHitDice(currentHomebrewCasters())

/** A character's copy of a homebrew library spell. */
export function characterSpellFromPage(page: Pick<WikiPageRecord, 'id' | 'title' | 'data'>): CharacterSpell {
  const s = homebrewSpell(page)
  return { ref: homebrewSpellRef(page.id), name: s.name, level: s.level, prepared: true, concentration: s.concentration }
}

/** What a character spell's ref opens: an SRD entry or a homebrew spell page (null for a spell typed by name). */
export function spellTarget(ref: string | null | undefined): EntityRef | null {
  const id = parseHomebrewSpellRef(ref)
  if (id) return { kind: 'wiki', id }
  return ref && parseCompendiumId(ref) ? { kind: 'compendium', id: ref } : null
}
