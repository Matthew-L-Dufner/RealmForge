import { useEffect } from 'react'
import { characterArmorClass } from '../../lib/speciesOverlays'
import { useHouseRules, useParty } from '../../stores/codexStores'
import { useActiveRules } from '../../stores/houseRulesStore'
import { overlayDefinition, useOverlays } from '../../stores/overlayStore'
import { usePastLock } from '../../stores/pastLock'
import { useActiveCampaign } from '../../stores/worldStore'

/**
 * Keeps the AC of characters whose sheet works it out from their armor in step with the house
 * rules and game rules: a rule imported, edited or switched off for the campaign changes their AC
 * without the DM opening each sheet; so does a species adjustment overlay (natural armor, tiers). Waits for the lists to load; does nothing in the past view.
 * Renders nothing.
 */
export function ArmorSync() {
  const pcs = useParty((s) => s.items)
  const partyLoaded = useParty((s) => s.loaded)
  const rulesLoaded = useHouseRules((s) => s.loaded)
  const overlays = useOverlays((s) => s.items)
  const overlaysLoaded = useOverlays((s) => s.loaded)
  const ready = partyLoaded && rulesLoaded && overlaysLoaded
  const rules = useActiveRules()
  const edition = useActiveCampaign()?.rules ?? '5.5e'
  const past = usePastLock((s) => !!s.view)
  useEffect(() => {
    if (!ready || past) return
    for (const pc of pcs) {
      if (!pc.sheet.armor.auto) continue
      const ac = characterArmorClass(pc, edition, rules, overlayDefinition(overlays, pc.overlay))
      if (ac !== pc.ac) useParty.getState().update(pc.id, { ac })
    }
  }, [pcs, rules, edition, ready, past, overlays])
  return null
}
