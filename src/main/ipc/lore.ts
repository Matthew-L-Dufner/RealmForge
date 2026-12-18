import { connection } from '../db/client'
import * as repo from '../db/repo'
import { handle } from './handle'
import type { MainContext } from './context'

/** Lore reactions (world + campaign), the campaign's Lore inbox and the world's house rules. */
export function registerLoreIpc(ctx: MainContext): void {
  const { worlds } = ctx
  const requireCampaign = () => {
    const id = worlds.activeCampaignId
    if (!id) throw new Error('No campaign is open')
    return id
  }

  handle('lore:list', () => repo.listReactions(connection.db, worlds.activeCampaignId))
  handle('lore:create', (_e, input) => repo.createReaction(connection.db, input))
  handle('lore:update', (_e, id, patch) => repo.updateReaction(connection.db, String(id), patch ?? {}))
  handle('lore:delete', (_e, id) => repo.deleteReaction(connection.db, String(id)))
  handle('lore:alerts', () => (worlds.activeCampaignId ? repo.listLoreAlerts(connection.db, worlds.activeCampaignId) : []))
  handle('lore:raise', (_e, alerts) => repo.addLoreAlerts(connection.db, requireCampaign(), Array.isArray(alerts) ? alerts : []))
  handle('lore:dismiss', (_e, ids) =>
    repo.dismissLoreAlerts(connection.db, requireCampaign(), Array.isArray(ids) ? ids.filter((x): x is string => typeof x === 'string') : null)
  )

  // House rules are world content: editable on the World Hub and in the past view.
  handle('houseRules:list', () => repo.listHouseRules(connection.db))
  handle('houseRules:create', (_e, input) => repo.createHouseRule(connection.db, input))
  handle('houseRules:update', (_e, id, patch) => repo.updateHouseRule(connection.db, String(id), patch ?? {}))
  handle('houseRules:delete', (_e, id) => repo.deleteHouseRule(connection.db, String(id)))
}
