import { useEffect } from 'react'
import { homebrewCasters, namesHomebrew } from '@shared/homebrew'
import { spellRulesFor, withAutoSlots, withHomebrewSpells } from '@shared/spellcasting'
import { useParty, useWiki } from '../../stores/codexStores'
import { usePastLock } from '../../stores/pastLock'
import { useActiveCampaign } from '../../stores/worldStore'

/**
 * Keeps characters in step with the homebrew library: their homebrew spells follow the spell pages
 * (name, level, concentration), and automatic spell slots follow a homebrew class or subclass page
 * they name (its spell slot progression). Waits for the lists to load; does nothing in the past
 * view. Renders nothing.
 */
export function HomebrewSync() {
  const pcs = useParty((s) => s.items)
  const partyLoaded = useParty((s) => s.loaded)
  const pages = useWiki((s) => s.items)
  const wikiLoaded = useWiki((s) => s.loaded)
  const rules = spellRulesFor(useActiveCampaign()?.rules)
  const past = usePastLock((s) => !!s.view)
  useEffect(() => {
    if (!partyLoaded || !wikiLoaded || past) return
    const casters = homebrewCasters(pages)
    for (const pc of pcs) {
      let next = withHomebrewSpells(pc.spellcasting, pages)
      // Other characters keep their slots as they are (they follow the class string when it is edited).
      if (namesHomebrew(pc.classes, casters)) next = withAutoSlots(next, pc.classes, pc.level, rules, casters)
      if (next !== pc.spellcasting) useParty.getState().update(pc.id, { spellcasting: next })
    }
  }, [pcs, pages, rules, partyLoaded, wikiLoaded, past])
  return null
}
