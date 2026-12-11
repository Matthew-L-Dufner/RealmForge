/** Rows of the shop counter: what a shop has for sale in this campaign and at what price. Pure. */
import type { LootItemRecord, ShopItem, ShopStateRecord, WikiPageRecord } from '@shared/domain'
import { askingPrice, offerPrice, parsePriceCp, priceLevelMultiplier, stockLeft } from '@shared/economy'

export interface CounterRow {
  item: ShopItem
  /** Bought from the party (not on the shop page). */
  fromParty: boolean
  /** List price in copper; null when the price text can't be read (the DM types one). */
  baseCp: number | null
  /** Price per item with the shop's price level, attitude and the haggle result. */
  askCp: number | null
  /** null = unlimited. */
  left: number | null
}

export function counterRows(page: WikiPageRecord, state: ShopStateRecord, hagglePct = 0): CounterRow[] {
  const level = priceLevelMultiplier(page.data.fields.prices)
  const row = (item: ShopItem, fromParty: boolean): CounterRow => {
    const baseCp = parsePriceCp(item.price)
    return {
      item,
      fromParty,
      baseCp,
      askCp: baseCp === null ? null : askingPrice(baseCp, level, state.attitudePct, hagglePct),
      left: fromParty ? stockLeft(item.qty, 0) : stockLeft(item.qty, state.sold[item.id] ?? 0)
    }
  }
  return [
    ...(page.data.inventory ?? []).filter((i) => i.name.trim()).map((i) => row(i, false)),
    ...state.extra.map((i) => row(i, true))
  ]
}

/** What the shop pays per item for a piece of party loot (sell haggle: positive = more for the party). */
export function sellOffer(item: LootItemRecord, state: ShopStateRecord, hagglePct = 0): number {
  return offerPrice(Math.round(item.valueGp * 100), state.buyPct, hagglePct)
}
