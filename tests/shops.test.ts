import Database from 'better-sqlite3'
import { drizzle } from 'drizzle-orm/better-sqlite3'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import type { WorldDb } from '../src/main/db/client'
import { bundledMigrations, runMigrations } from '../src/main/db/migrate'
import * as repo from '../src/main/db/repo'
import * as schema from '../src/main/db/schema'
import { emptyCoins, type Coins } from '../src/shared/domain'
import {
  askingPrice,
  coinsToCp,
  cpToCoins,
  formatCp,
  haggleOutcome,
  offerPrice,
  parsePriceCp,
  payFromPurse,
  priceLevelMultiplier,
  restockDue,
  stockLeft
} from '../src/shared/economy'

const coins = (c: Partial<Coins>): Coins => ({ ...emptyCoins(), ...c })

describe('economy helpers', () => {
  it('parses prices the way books write them', () => {
    expect(parsePriceCp('50 gp')).toBe(5000)
    expect(parsePriceCp('5 sp')).toBe(50)
    expect(parsePriceCp('1 gp 5 sp')).toBe(150)
    expect(parsePriceCp('2,500gp each')).toBe(250000)
    expect(parsePriceCp('1/2 gp')).toBe(50)
    expect(parsePriceCp('10')).toBe(1000)
    expect(parsePriceCp('3 days')).toBeNull()
    expect(parsePriceCp('')).toBeNull()
    expect(parsePriceCp('1 pp')).toBe(1000)
  })

  it('formats copper and converts it back to coins', () => {
    expect(formatCp(150)).toBe('1 gp 5 sp')
    expect(formatCp(125000)).toBe('1,250 gp')
    expect(formatCp(0)).toBe('0 gp')
    expect(cpToCoins(1234)).toEqual(coins({ gp: 12, sp: 3, cp: 4 }))
  })

  it('pays with small coins first and gives change', () => {
    const p = payFromPurse(coins({ gp: 1, cp: 3 }), 50)!
    expect(coinsToCp(p.purse)).toBe(53)
    expect(p.purse).toEqual(coins({ sp: 5, cp: 3 }))
    expect(p.delta).toEqual(coins({ gp: -1, sp: 5 }))
    expect(payFromPurse(coins({ sp: 4 }), 50)).toBeNull()
    const exact = payFromPurse(coins({ pp: 1, gp: 5 }), 200)!
    expect(exact.purse).toEqual(coins({ pp: 1, gp: 3 }))
  })

  it('prices with level, attitude, haggling and stock', () => {
    expect(priceLevelMultiplier('Expensive (×1.5)')).toBe(1.5)
    expect(priceLevelMultiplier('Standard')).toBe(1)
    expect(askingPrice(1000, 1.5, 90)).toBe(1350)
    expect(askingPrice(1000, 1, 100, -10)).toBe(900)
    expect(offerPrice(1000, 50)).toBe(500)
    expect(offerPrice(1000, 50, 10)).toBe(550)
    expect(haggleOutcome(25, 15).pct).toBe(-20)
    expect(haggleOutcome(15, 15).pct).toBe(-10)
    expect(haggleOutcome(10, 15).pct).toBe(0)
    expect(haggleOutcome(5, 15).pct).toBe(10)
    expect(stockLeft('', 3)).toBeNull()
    expect(stockLeft('5', 3)).toBe(2)
    expect(stockLeft('2', 3)).toBe(0)
    expect(restockDue(0, 7, 7 * 1440)).toBe(true)
    expect(restockDue(0, 7, 7 * 1440 - 1)).toBe(false)
    expect(restockDue(0, 0, 99999)).toBe(false)
  })
})

let sqlite: Database.Database
let db: WorldDb
let c1: string
let c2: string
let shopId: string

beforeEach(() => {
  sqlite = new Database(':memory:')
  sqlite.pragma('foreign_keys = ON')
  runMigrations(sqlite)
  db = drizzle(sqlite, { schema })
  repo.ensureWorldRow(db, 'Faerûn')
  c1 = repo.createCampaign(db, { name: 'Lost Mine' }).id
  c2 = repo.createCampaign(db, { name: 'Strahd' }).id
  shopId = repo.createWikiPage(db, {
    type: 'shop',
    title: 'Barthen’s Provisions',
    data: {
      fields: {},
      inventory: [
        { id: 'rope', name: 'Rope (50 ft)', price: '1 gp', qty: '2', notes: '' },
        { id: 'ration', name: 'Rations', price: '5 sp', qty: '', notes: '' }
      ]
    }
  }).id
})
afterEach(() => sqlite.close())

describe('phase 5 migration', () => {
  it('upgrades a Phase 4 database', () => {
    const old = new Database(':memory:')
    old.pragma('foreign_keys = ON')
    const all = bundledMigrations()
    runMigrations(old, all.slice(0, 5))
    expect(runMigrations(old, all)).toEqual(['0005_phase5_shops', '0006_phase6_tracker', '0007_timeline_saves', '0008_saves_portability', '0009_phase9_spellcasting', '0010_phase10_party_knowledge', '0011_phase12_xp_shares', '0012_phase14_lore_reactions', '0013_phase15_house_rules', '0014_phase16_variant_rules', '0015_phase17_species_overlays', '0016_phase18_gathering', '0017_phase19_world_calendar', '0018_phase20_crafting', '0019_map_layers', '0020_marker_versions', '0021_map_floors', '0022_map_media', '0023_wall_vision'])
    const tables = old.prepare("SELECT name FROM sqlite_master WHERE type='table'").all() as { name: string }[]
    expect(tables.map((t) => t.name)).toEqual(expect.arrayContaining(['shop_states', 'shop_transactions']))
    old.close()
  })
})

describe('shops', () => {
  it('have per-campaign state with defaults and clamped settings', () => {
    expect(repo.getShopState(db, c1, shopId)).toMatchObject({ attitudePct: 100, buyPct: 50, restockDays: 0, sold: {}, extra: [] })
    const s = repo.updateShopState(db, c1, shopId, { attitudePct: 9999, buyPct: -5, restockDays: 7 }, 100)
    expect(s).toMatchObject({ attitudePct: 500, buyPct: 0, restockDays: 7, lastRestock: 100 })
    expect(repo.getShopState(db, c2, shopId).attitudePct).toBe(100)
    expect(() => repo.updateShopState(db, c1, 'nope', {}, null)).toThrow(/shop/)
  })

  it('buys from the stash with change, stacks loot and runs stock down', () => {
    repo.updateCampaign(db, c1, { stashCoins: coins({ gp: 5 }) })
    const r = repo.shopBuy(db, c1, { shopId, itemId: 'rope', qty: 1, unitCp: 150, characterId: null }, 0)
    expect(r.stashCoins).toEqual(coins({ gp: 3, sp: 5 }))
    expect(r.loot.upserted[0]).toMatchObject({ name: 'Rope (50 ft)', qty: 1, ownerId: null, valueGp: 1.5 })
    expect(r.state.sold).toEqual({ rope: 1 })
    expect(r.transaction).toMatchObject({ kind: 'buy', qty: 1, totalCp: 150 })

    const r2 = repo.shopBuy(db, c1, { shopId, itemId: 'rope', qty: 1, unitCp: 150, characterId: null }, 0)
    expect(r2.loot.upserted[0]).toMatchObject({ id: r.loot.upserted[0]!.id, qty: 2 })
    expect(() => repo.shopBuy(db, c1, { shopId, itemId: 'rope', qty: 1, unitCp: 100, characterId: null }, 0)).toThrow(/sold out/)
    expect(() => repo.shopBuy(db, c1, { shopId, itemId: 'ration', qty: 100, unitCp: 50, characterId: null }, 0)).toThrow(/Not enough coins/)
    // A failed trade changes nothing.
    expect(repo.getCampaign(db, c1)!.stashCoins).toEqual(coins({ gp: 2 }))
  })

  it('buys for a character from their own purse and keeps campaigns apart', () => {
    const pc = repo.createCharacter(db, c1, { name: 'Lia' })
    repo.updateCharacter(db, pc.id, { coins: coins({ sp: 20 }) })
    const r = repo.shopBuy(db, c1, { shopId, itemId: 'ration', qty: 3, unitCp: 50, characterId: pc.id }, 0)
    expect(r.characters[0]!.coins).toEqual(coins({ sp: 5 }))
    expect(r.loot.upserted[0]!.ownerId).toBe(pc.id)
    expect(repo.listLootItems(db, c2)).toEqual([])
    expect(() => repo.shopBuy(db, c2, { shopId, itemId: 'ration', qty: 1, unitCp: 50, characterId: pc.id }, 0)).toThrow(/not in this campaign/)
  })

  it('sells party loot: coins to the owner, the item goes on the shelf, undo puts it all back', () => {
    const loot = repo.createLootItem(db, c1, { name: 'Silver Chalice', qty: 2, valueGp: 25 })
    const r = repo.shopSell(db, c1, { shopId, lootItemId: loot.id, qty: 2, unitCp: 1250 }, 0)
    expect(r.stashCoins).toEqual(coins({ gp: 25 }))
    expect(r.loot.removed).toEqual([loot.id])
    expect(r.state.extra).toEqual([expect.objectContaining({ name: 'Silver Chalice', qty: '2', price: '25 gp' })])

    // The shop now sells it back.
    const extraId = r.state.extra[0]!.id
    const back = repo.shopBuy(db, c1, { shopId, itemId: extraId, qty: 1, unitCp: 2500, characterId: null }, 0)
    expect(back.state.extra[0]!.qty).toBe('1')
    repo.undoShopTransaction(db, c1, back.transaction.id)

    const u = repo.undoShopTransaction(db, c1, r.transaction.id)
    expect(u.stashCoins).toEqual(emptyCoins())
    expect(u.loot.upserted[0]).toMatchObject({ id: loot.id, name: 'Silver Chalice', qty: 2, valueGp: 25 })
    expect(u.state.extra).toEqual([])
    expect(repo.listShopTransactions(db, c1, shopId).every((t) => t.undone)).toBe(true)
    expect(() => repo.undoShopTransaction(db, c1, r.transaction.id)).toThrow(/already/)
  })

  it('undoes a buy: refund, stock back, loot reduced', () => {
    repo.updateCampaign(db, c1, { stashCoins: coins({ gp: 1 }) })
    const r = repo.shopBuy(db, c1, { shopId, itemId: 'ration', qty: 1, unitCp: 50, characterId: null }, 0)
    const u = repo.undoShopTransaction(db, c1, r.transaction.id)
    expect(u.stashCoins).toEqual(coins({ gp: 1 }))
    expect(u.loot.removed).toEqual([r.loot.upserted[0]!.id])
    expect(u.state.sold).toEqual({ ration: 0 })
  })

  it('restocks when the in-game clock passes the restock period', () => {
    repo.updateCampaign(db, c1, { stashCoins: coins({ gp: 10 }) })
    repo.updateShopState(db, c1, shopId, { restockDays: 7 }, 0)
    repo.shopBuy(db, c1, { shopId, itemId: 'rope', qty: 2, unitCp: 100, characterId: null }, 0)
    expect(repo.getShopState(db, c1, shopId, 6 * 1440).sold).toEqual({ rope: 2 })
    const later = repo.getShopState(db, c1, shopId, 15 * 1440)
    expect(later.sold).toEqual({})
    expect(later.lastRestock).toBe(14 * 1440)
    repo.shopBuy(db, c1, { shopId, itemId: 'rope', qty: 1, unitCp: 100, characterId: null }, 15 * 1440)
    expect(repo.restockShop(db, c1, shopId, 16 * 1440)).toMatchObject({ sold: {}, lastRestock: 16 * 1440 })
  })

  it('cascades with the campaign and the shop page', () => {
    repo.updateCampaign(db, c1, { stashCoins: coins({ gp: 1 }) })
    repo.shopBuy(db, c1, { shopId, itemId: 'ration', qty: 1, unitCp: 50, characterId: null }, 0)
    repo.deleteWikiPage(db, shopId)
    expect(sqlite.prepare('SELECT count(*) AS n FROM shop_states').get()).toEqual({ n: 0 })
    expect(sqlite.prepare('SELECT count(*) AS n FROM shop_transactions').get()).toEqual({ n: 0 })
  })
})

describe('shop counter rows', async () => {
  const { counterRows, sellOffer } = await import('../src/renderer/lib/shopCounter')
  it('prices with the page level, attitude and haggling, and counts stock', () => {
    const page = {
      id: 's',
      type: 'shop',
      title: 'S',
      data: {
        fields: { prices: 'Expensive (×1.5)' },
        inventory: [
          { id: 'a', name: 'Lantern', price: '5 gp', qty: '3', notes: '' },
          { id: 'b', name: 'Mystery box', price: 'ask', qty: '', notes: '' },
          { id: 'c', name: '  ', price: '1 gp', qty: '', notes: '' }
        ]
      }
    } as never
    const state = { attitudePct: 90, buyPct: 50, sold: { a: 1 }, extra: [{ id: 'x', name: 'Chalice', price: '25 gp', qty: '1', notes: '' }] } as never
    const rows = counterRows(page, state, -10)
    expect(rows.map((r) => [r.item.name, r.askCp, r.left, r.fromParty])).toEqual([
      ['Lantern', 608, 2, false],
      ['Mystery box', null, null, false],
      ['Chalice', 3038, 1, true]
    ])
    expect(sellOffer({ valueGp: 25 } as never, state, 10)).toBe(1375)
  })
})
