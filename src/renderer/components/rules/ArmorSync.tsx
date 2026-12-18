import { useEffect } from 'react'
import { armorClass } from '../../lib/houseRules'
import { useHouseRules, useParty } from '../../stores/codexStores'
import { useActiveRules } from '../../stores/houseRulesStore'
import { usePastLock } from '../../stores/pastLock'
import { useActiveCampaign } from '../../stores/worldStore'

/**
 * Keeps the AC of characters whose sheet works it out from their armor in step with the house
 * rules and game rules: a rule imported, edited or switched off for the campaign changes their AC
 * without the DM opening each sheet. Waits for both lists to load; does nothing in the past view.
 * Renders nothing.
 */
export function ArmorSync() {
  const pcs = useParty((s) => s.items)
  const partyLoaded = useParty((s) => s.loaded)
  const rulesLoaded = useHouseRules((s) => s.loaded)
  const ready = partyLoaded && rulesLoaded
  const rules = useActiveRules()
  const edition = useActiveCampaign()?.rules ?? '5.5e'
  const past = usePastLock((s) => !!s.view)
  useEffect(() => {
    if (!ready || past) return
    for (const pc of pcs) {
      if (!pc.sheet.armor.auto) continue
      const ac = armorClass(pc, edition, rules).ac
      if (ac !== pc.ac) useParty.getState().update(pc.id, { ac })
    }
  }, [pcs, rules, edition, ready, past])
  return null
}
