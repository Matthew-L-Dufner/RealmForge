import { useMemo } from 'react'
import { activeRules, type ActiveRules } from '@shared/houseRules'
import { useHouseRules } from './codexStores'
import { useActiveCampaign, useWorld } from './worldStore'

/** The house rules in effect for the open campaign (none switched off, edition filtered). */
export function useActiveRules(): ActiveRules {
  const rules = useHouseRules((s) => s.items)
  const campaign = useActiveCampaign()
  const edition = campaign?.rules ?? '5.5e'
  const off = campaign?.houseRulesOff
  return useMemo(() => activeRules(rules, edition, off ?? []), [rules, edition, off])
}

/** Same, outside React (store actions, keyboard handlers). */
export function currentRules(): ActiveRules {
  const session = useWorld.getState().session
  const campaign = session?.campaigns.find((c) => c.id === session.activeCampaignId)
  return activeRules(useHouseRules.getState().items, campaign?.rules ?? '5.5e', campaign?.houseRulesOff ?? [])
}
