import { create } from 'zustand'
import type { ShopBuyInput, ShopSellInput, ShopStatePatch, ShopStateRecord, ShopTradeResult, ShopTransactionRecord } from '@shared/domain'
import { formatCp } from '@shared/economy'
import { errorMessage } from '../lib/utils'
import { useLoot, useParty } from './codexStores'
import { logToLiveSession } from './sessionLogStore'
import { blockedInPast } from './pastLock'
import { useUi } from './uiStore'
import { useWorld } from './worldStore'

/** The shop open in the shop counter drawer: its campaign state and trade ledger. */
interface ShopCounterState {
  shopId: string | null
  state: ShopStateRecord | null
  ledger: ShopTransactionRecord[]
  busy: boolean
  open(shopId: string): Promise<void>
  reset(): void
  updateSettings(patch: ShopStatePatch): Promise<void>
  restock(): Promise<void>
  buy(input: ShopBuyInput, shopName: string): Promise<boolean>
  sell(input: ShopSellInput, shopName: string): Promise<boolean>
  undo(id: string): Promise<void>
  /** A trade made elsewhere (a player's purchase): the counter shows it if that shop is open. */
  noteTrade(res: ShopTradeResult): void
}

const toast = (m: string, tone: 'info' | 'success' | 'error' = 'success') => useUi.getState().toast(m, tone)

/** Pending edits to purses, loot and the stash must reach Main before it trades with them. */
export async function flushPurses() {
  await Promise.all([useParty.getState().flush(), useLoot.getState().flush(), useWorld.getState().flushCampaign()])
}

/** Puts a trade Main applied into the stores (no save: Main already wrote it). */
export function applyTradeResult(res: ShopTradeResult) {
  for (const c of res.characters) useParty.getState().upsert(c)
  for (const l of res.loot.upserted) useLoot.getState().upsert(l)
  for (const id of res.loot.removed) useLoot.getState().drop(id)
  if (res.stashCoins) {
    const id = useWorld.getState().session?.activeCampaignId
    if (id) useWorld.getState().applyCampaign(id, { stashCoins: res.stashCoins })
  }
}

const buyerName = (id: string | null) => (id ? (useParty.getState().items.find((p) => p.id === id)?.name ?? 'Someone') : 'The party')

export const useShopCounter = create<ShopCounterState>((set, get) => {
  const run = async <T>(fn: () => Promise<T>): Promise<T | null> => {
    set({ busy: true })
    try {
      return await fn()
    } catch (err) {
      toast(errorMessage(err), 'error')
      return null
    } finally {
      set({ busy: false })
    }
  }
  const showTrade = (res: ShopTradeResult) => {
    if (get().shopId !== res.state.shopId) return
    const ledger = res.transaction.undone
      ? get().ledger.map((t) => (t.id === res.transaction.id ? res.transaction : t))
      : [res.transaction, ...get().ledger.filter((t) => t.id !== res.transaction.id)]
    set({ state: res.state, ledger })
  }
  const afterTrade = (res: ShopTradeResult) => {
    applyTradeResult(res)
    const ledger = res.transaction.undone
      ? get().ledger.map((t) => (t.id === res.transaction.id ? res.transaction : t))
      : [res.transaction, ...get().ledger]
    set({ state: res.state, ledger })
  }

  return {
    shopId: null,
    state: null,
    ledger: [],
    busy: false,
    open: async (shopId) => {
      set({ shopId, state: null, ledger: [] })
      await run(async () => {
        const [state, ledger] = await Promise.all([window.api.shops.state(shopId), window.api.shops.transactions(shopId)])
        if (get().shopId === shopId) set({ state, ledger })
      })
    },
    reset: () => set({ shopId: null, state: null, ledger: [] }),
    noteTrade: showTrade,
    updateSettings: async (patch) => {
      if (blockedInPast()) return
      const { shopId, state } = get()
      if (!shopId || !state) return
      set({ state: { ...state, ...patch } })
      const next = await run(() => window.api.shops.update(shopId, patch))
      if (next && get().shopId === shopId) set({ state: next })
    },
    restock: async () => {
      if (blockedInPast()) return
      const shopId = get().shopId
      if (!shopId) return
      const next = await run(() => window.api.shops.restock(shopId))
      if (next) {
        set({ state: next })
        toast('Restocked')
      }
    },
    buy: async (input, shopName) => {
      if (blockedInPast()) return false
      const res = await run(async () => {
        await flushPurses()
        return window.api.shops.buy(input)
      })
      if (!res) return false
      afterTrade(res)
      const t = res.transaction
      const text = `${buyerName(t.characterId)} bought ${t.qty > 1 ? `${t.qty} × ` : ''}${t.itemName} at ${shopName} for ${formatCp(t.totalCp)}`
      toast(text)
      logToLiveSession('loot', text)
      return true
    },
    sell: async (input, shopName) => {
      if (blockedInPast()) return false
      const res = await run(async () => {
        await flushPurses()
        return window.api.shops.sell(input)
      })
      if (!res) return false
      afterTrade(res)
      const t = res.transaction
      const text = `${buyerName(t.characterId)} sold ${t.qty > 1 ? `${t.qty} × ` : ''}${t.itemName} to ${shopName} for ${formatCp(t.totalCp)}`
      toast(text)
      logToLiveSession('loot', text)
      return true
    },
    undo: async (id) => {
      if (blockedInPast()) return
      const res = await run(async () => {
        await flushPurses()
        return window.api.shops.undo(id)
      })
      if (!res) return
      afterTrade(res)
      toast(`Undid: ${res.transaction.kind === 'buy' ? 'bought' : 'sold'} ${res.transaction.itemName}`, 'info')
    }
  }
})
