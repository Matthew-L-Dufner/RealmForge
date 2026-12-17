/** Pure treasure & XP helpers (no DOM/React): coins, splitting, attunement and level thresholds. */
import { COIN_KINDS, emptyCoins, type CoinKind, type Coins, type GameRules, type LootItemRecord } from '@shared/domain'
import { COIN_CP, coinsToCp } from '@shared/economy'
import { XP_FOR_LEVEL_35 } from './rules35'

export { COIN_CP, coinsToCp }

export const COIN_META: Record<CoinKind, { label: string; color: string }> = {
  pp: { label: 'Platinum', color: '#c8d3e6' },
  gp: { label: 'Gold', color: '#f5b544' },
  ep: { label: 'Electrum', color: '#9fc6b8' },
  sp: { label: 'Silver', color: '#aeb4c2' },
  cp: { label: 'Copper', color: '#d08a57' }
}

export function coinsToGp(c: Coins): number {
  return coinsToCp(c) / 100
}

export function addCoins(a: Coins, b: Coins, sign: 1 | -1 = 1): Coins {
  const out = emptyCoins()
  for (const k of COIN_KINDS) out[k] = (a[k] ?? 0) + sign * (b[k] ?? 0)
  return out
}

export function scaleCoins(c: Coins, n: number): Coins {
  const out = emptyCoins()
  for (const k of COIN_KINDS) out[k] = (c[k] ?? 0) * n
  return out
}

export function isZero(c: Coins): boolean {
  return COIN_KINDS.every((k) => !c[k])
}

/** True if `have` holds at least as many of each coin as `need`. */
export function canAfford(have: Coins, need: Coins): boolean {
  return COIN_KINDS.every((k) => (have[k] ?? 0) >= (need[k] ?? 0))
}

/** "1,250 gp" style formatting of a gp value. */
export function formatGp(gp: number): string {
  const rounded = Math.round(gp * 100) / 100
  return `${rounded.toLocaleString('en-US', { maximumFractionDigits: 2 })} gp`
}

export function formatCoins(c: Coins): string {
  const parts = COIN_KINDS.filter((k) => c[k]).map((k) => `${c[k]!.toLocaleString('en-US')} ${k}`)
  return parts.length ? parts.join(', ') : '0 gp'
}

/** Next smaller coin each one breaks into (and how many). Electrum breaks into silver. */
const BREAK_DOWN: Partial<Record<CoinKind, [CoinKind, number]>> = {
  pp: ['gp', 10],
  gp: ['sp', 10],
  ep: ['sp', 5],
  sp: ['cp', 10]
}

/**
 * Splits coins evenly between `ways` shares. Coins that don't divide evenly are broken into
 * smaller coins (pp→gp→sp→cp) when `breakDown` is set; whatever is left stays as the remainder.
 */
export function splitCoins(total: Coins, ways: number, breakDown = true): { share: Coins; remainder: Coins } {
  const share = emptyCoins()
  const remainder = emptyCoins()
  if (ways < 1) return { share, remainder: { ...emptyCoins(), ...total } }
  const pool = { ...emptyCoins(), ...total }
  for (const k of COIN_KINDS) {
    const amount = Math.max(0, Math.floor(pool[k]))
    share[k] = Math.floor(amount / ways)
    const left = amount - share[k] * ways
    const down = BREAK_DOWN[k]
    if (left > 0 && breakDown && down) pool[down[0]] += left * down[1]
    else remainder[k] = left
  }
  return { share, remainder }
}

/* ---------------------------------- Items --------------------------------- */

export const MAX_ATTUNEMENT = 3

export function itemsValueGp(items: Pick<LootItemRecord, 'qty' | 'valueGp'>[]): number {
  return items.reduce((sum, i) => sum + Math.max(0, i.qty) * Math.max(0, i.valueGp), 0)
}

export function attunedCount(items: Pick<LootItemRecord, 'ownerId' | 'attuned'>[], ownerId: string): number {
  return items.filter((i) => i.ownerId === ownerId && i.attuned).length
}

/** Parses "250 gp", "5 sp", "1,200", "2.5" into gp. */
export function parseGp(text: string): number | null {
  const m = /^\s*([\d,]*\.?\d+)\s*(pp|gp|ep|sp|cp)?\s*$/i.exec(text)
  if (!m) return null
  const n = Number(m[1]!.replace(/,/g, ''))
  if (!Number.isFinite(n)) return null
  const unit = (m[2]?.toLowerCase() ?? 'gp') as CoinKind
  return (n * COIN_CP[unit]) / 100
}

/* ----------------------------------- XP ---------------------------------- */

/** XP needed to reach each level (index 0 = level 1). Same in the 2014 and 2024 rules. */
export const XP_FOR_LEVEL = [
  0, 300, 900, 2700, 6500, 14000, 23000, 34000, 48000, 64000, 85000, 100000, 120000, 140000, 165000, 195000, 225000,
  265000, 305000, 355000
] as const

/** XP thresholds for levels 1–20 under the campaign's rules (3.5e uses its own table). */
export function xpTable(rules?: GameRules | null): readonly number[] {
  return rules === '3.5e' ? XP_FOR_LEVEL_35 : XP_FOR_LEVEL
}

export function levelForXp(xp: number, rules?: GameRules | null): number {
  let level = 1
  xpTable(rules).forEach((min, i) => xp >= min && (level = i + 1))
  return level
}

/** XP at which `level` + 1 starts; null at level 20. */
export function xpForNextLevel(level: number, rules?: GameRules | null): number | null {
  return level >= 20 ? null : xpTable(rules)[Math.max(1, level)]!
}

/** 0–1 progress from the current level's threshold towards the next. */
export function levelProgress(xp: number, level: number, rules?: GameRules | null): number {
  const next = xpForNextLevel(level, rules)
  if (next === null) return 1
  const cur = xpTable(rules)[Math.max(0, Math.min(19, level - 1))]!
  return Math.max(0, Math.min(1, (xp - cur) / (next - cur)))
}
