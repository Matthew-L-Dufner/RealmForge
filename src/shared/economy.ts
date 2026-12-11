/**
 * Coins and shop prices, shared by Main (which applies trades in one transaction) and the
 * renderer (which shows prices). Pure: no Node or DOM imports.
 */
import { COIN_KINDS, emptyCoins, type CoinKind, type Coins } from './domain'

/** Value of each coin in copper. */
export const COIN_CP: Record<CoinKind, number> = { pp: 1000, gp: 100, ep: 50, sp: 10, cp: 1 }

export function coinsToCp(c: Coins): number {
  return COIN_KINDS.reduce((sum, k) => sum + (c[k] ?? 0) * COIN_CP[k], 0)
}

/** Copper → coins as gold, silver and copper (how shops count change). */
export function cpToCoins(cp: number): Coins {
  let left = Math.max(0, Math.round(cp))
  const out = emptyCoins()
  for (const k of ['gp', 'sp', 'cp'] as const) {
    out[k] = Math.floor(left / COIN_CP[k])
    left -= out[k] * COIN_CP[k]
  }
  return out
}

/** "1,250 gp", "2 gp 5 sp", "7 cp". Whole coins only, largest first. */
export function formatCp(cp: number): string {
  const c = cpToCoins(cp)
  const parts = (['gp', 'sp', 'cp'] as const).filter((k) => c[k]).map((k) => `${c[k].toLocaleString('en-US')} ${k}`)
  return parts.length ? parts.join(' ') : '0 gp'
}

/**
 * Reads a price written in a book or a shop list: "50 gp", "5 sp", "1 gp 5 sp", "2,500gp",
 * "1/2 gp", "10" (gp). Text after the price ("each", "per day") is ignored. null when there is no price.
 */
export function parsePriceCp(text: string): number | null {
  const s = text.toLowerCase().replace(/,/g, '')
  const re = /(\d+(?:\.\d+)?(?:\/\d+)?)\s*(pp|gp|ep|sp|cp)?/g
  let total = 0
  let found = false
  for (const m of s.matchAll(re)) {
    const [num, den] = m[1]!.split('/')
    const n = Number(num) / (den ? Number(den) : 1)
    if (!Number.isFinite(n)) continue
    // A bare number only counts as gold when it is the whole price ("10"), not "3 days".
    if (!m[2] && (found || s.trim() !== m[0].trim())) continue
    total += n * COIN_CP[(m[2] ?? 'gp') as CoinKind]
    found = true
  }
  return found ? Math.round(total) : null
}

export interface Payment {
  /** The purse after paying and taking change. */
  purse: Coins
  /** Signed change to the purse (negative = coins handed over), for exact undo. */
  delta: Coins
}

/**
 * Pays `cost` copper from a purse, using the smallest coins first and taking change in
 * gold, silver and copper. null when the purse holds too little.
 */
export function payFromPurse(purse: Coins, cost: number): Payment | null {
  const need = Math.max(0, Math.round(cost))
  const have = { ...emptyCoins(), ...purse }
  if (coinsToCp(have) < need) return null
  const delta = emptyCoins()
  let paid = 0
  for (const k of ['cp', 'sp', 'ep', 'gp', 'pp'] as const) {
    if (paid >= need) break
    const n = Math.min(Math.max(0, have[k]), Math.ceil((need - paid) / COIN_CP[k]))
    delta[k] -= n
    paid += n * COIN_CP[k]
  }
  const change = cpToCoins(paid - need)
  for (const k of COIN_KINDS) delta[k] += change[k]
  return { purse: addDelta(have, delta), delta }
}

export function addDelta(purse: Coins, delta: Coins, sign: 1 | -1 = 1): Coins {
  const out = emptyCoins()
  for (const k of COIN_KINDS) out[k] = (purse[k] ?? 0) + sign * (delta[k] ?? 0)
  return out
}

/** True when every coin count is zero or more. */
export function isValidPurse(c: Coins): boolean {
  return COIN_KINDS.every((k) => (c[k] ?? 0) >= 0)
}

/* --------------------------------- Shops --------------------------------- */

/** Shopkeeper attitude → price multiplier (percent) for what the shop sells. */
export const ATTITUDES = [
  { id: 'friendly', label: 'Friendly', pct: 90 },
  { id: 'indifferent', label: 'Indifferent', pct: 100 },
  { id: 'wary', label: 'Wary', pct: 115 },
  { id: 'hostile', label: 'Hostile', pct: 130 }
] as const

/** The shop page's "Prices" field ("Cheap (×0.8)", "Standard", "Expensive (×1.5)") as a multiplier. */
export function priceLevelMultiplier(field: string | undefined): number {
  const m = /×\s*([\d.]+)/.exec(field ?? '')
  const n = m ? Number(m[1]) : 1
  return Number.isFinite(n) && n > 0 ? n : 1
}

/** Price per item the shop asks, in copper. */
export function askingPrice(baseCp: number, priceLevel: number, attitudePct: number, hagglePct = 0): number {
  return Math.max(0, Math.round((baseCp * priceLevel * attitudePct * (100 + hagglePct)) / 10000))
}

/** Price per item the shop pays for something worth `valueCp`. */
export function offerPrice(valueCp: number, buyPct: number, hagglePct = 0): number {
  return Math.max(0, Math.floor((valueCp * buyPct * (100 + hagglePct)) / 10000))
}

/**
 * Haggling: the character's Persuasion (or Deception, Intimidation) total against the
 * shopkeeper's DC. Returns the change to the price in percent, from the buyer's side:
 * negative = cheaper. When selling, flip the sign.
 */
export function haggleOutcome(total: number, dc: number): { pct: number; label: string } {
  if (total >= dc + 10) return { pct: -20, label: 'A great deal' }
  if (total >= dc) return { pct: -10, label: 'A fair discount' }
  if (total <= dc - 10) return { pct: 10, label: 'The shopkeeper is offended' }
  return { pct: 0, label: 'No deal' }
}

/** Stock left for a shop item: null = unlimited. */
export function stockLeft(baseQty: string, sold: number): number | null {
  const t = baseQty.trim()
  if (!t || t === '∞') return null
  const n = Number.parseInt(t, 10)
  if (!Number.isFinite(n)) return null
  return Math.max(0, n - Math.max(0, sold))
}

/** Is a restock due? `restockDays` 0 = never. Times are in-game minutes. */
export function restockDue(lastRestock: number | null, restockDays: number, now: number): boolean {
  if (restockDays <= 0 || lastRestock === null) return false
  return now - lastRestock >= restockDays * 1440
}
