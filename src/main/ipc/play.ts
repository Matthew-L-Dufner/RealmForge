import { connection } from '../db/client'
import * as repo from '../db/repo'
import { handle } from './handle'
import type { MainContext } from './context'

/** Combat encounters, random tables, loot and XP (Phase 3). */
export function registerPlayIpc(ctx: MainContext): void {
  const { worlds } = ctx
  const requireCampaign = () => {
    const id = worlds.activeCampaignId
    if (!id) throw new Error('No campaign is open')
    return id
  }

  handle('encounters:list', () => repo.listEncounters(connection.db, requireCampaign()))
  handle('encounters:create', (_e, input) => repo.createEncounter(connection.db, requireCampaign(), input))
  handle('encounters:update', (_e, id, patch) => repo.updateEncounter(connection.db, id, patch))
  handle('encounters:delete', (_e, id) => repo.deleteEncounter(connection.db, id))

  handle('tables:list', () => repo.listRandomTables(connection.db))
  handle('tables:create', (_e, input) => repo.createRandomTable(connection.db, input))
  handle('tables:update', (_e, id, patch) => repo.updateRandomTable(connection.db, id, patch))
  handle('tables:delete', (_e, id) => repo.deleteRandomTable(connection.db, id))

  const gameTime = (campaignId: string) => repo.getCampaign(connection.db, campaignId)?.gameTime ?? null
  handle('shops:state', (_e, shopId) => {
    const c = requireCampaign()
    return repo.getShopState(connection.db, c, shopId, gameTime(c))
  })
  handle('shops:update', (_e, shopId, patch) => {
    const c = requireCampaign()
    return repo.updateShopState(connection.db, c, shopId, patch, gameTime(c))
  })
  handle('shops:restock', (_e, shopId) => {
    const c = requireCampaign()
    return repo.restockShop(connection.db, c, shopId, gameTime(c))
  })
  handle('shops:transactions', (_e, shopId) => repo.listShopTransactions(connection.db, requireCampaign(), shopId))
  handle('shops:buy', (_e, input) => {
    const c = requireCampaign()
    return repo.shopBuy(connection.db, c, input, gameTime(c))
  })
  handle('shops:sell', (_e, input) => {
    const c = requireCampaign()
    return repo.shopSell(connection.db, c, input, gameTime(c))
  })
  handle('shops:undo', (_e, id) => repo.undoShopTransaction(connection.db, requireCampaign(), id))

  handle('loot:list', () => repo.listLootItems(connection.db, requireCampaign()))
  handle('loot:create', (_e, input) => repo.createLootItem(connection.db, requireCampaign(), input))
  handle('loot:update', (_e, id, patch) => repo.updateLootItem(connection.db, id, patch))
  handle('loot:delete', (_e, id) => repo.deleteLootItem(connection.db, id))

  handle('xp:list', () => repo.listXpAwards(connection.db, requireCampaign()))
  handle('xp:award', (_e, input) => repo.awardXp(connection.db, requireCampaign(), input))
  handle('xp:undo', (_e, id) => repo.undoXpAward(connection.db, id))
}
