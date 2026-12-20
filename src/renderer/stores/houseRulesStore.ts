import { useMemo } from 'react'
import { activeRules, type ActiveRules } from '@shared/houseRules'
import { useHouseRules } from './codexStores'
import { currentGameRules, useActiveCampaign, useGameRules, useWorld } from './worldStore'

/**
 * The house rules in effect for the open campaign (none switched off, edition filtered); with no
 * campaign, the world's rules for its default game rules.
 */
export function useActiveRules(): ActiveRules {
  const rules = useHouseRules((s) => s.items)
  const campaign = useActiveCampaign()
  const edition = useGameRules()
  const off = campaign?.houseRulesOff
  return useMemo(() => activeRules(rules, edition, off ?? []), [rules, edition, off])
}

/** Same, outside React (store actions, keyboard handlers). */
export function currentRules(): ActiveRules {
  const session = useWorld.getState().session
  const campaign = session?.campaigns.find((c) => c.id === session.activeCampaignId)
  return activeRules(useHouseRules.getState().items, currentGameRules(), campaign?.houseRulesOff ?? [])
}
