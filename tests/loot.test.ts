import { describe, expect, it } from 'vitest'
import { emptyCoins } from '../src/shared/domain'
import { addCoins, attunedCount, coinsToGp, formatCoins, itemsValueGp, levelForXp, levelProgress, parseGp, splitCoins, xpForNextLevel } from '../src/renderer/lib/loot'

const coins = (p: Partial<ReturnType<typeof emptyCoins>>) => ({ ...emptyCoins(), ...p })

describe('coins', () => {
  it('converts and adds', () => {
    expect(coinsToGp(coins({ pp: 1, gp: 2, ep: 2, sp: 5, cp: 50 }))).toBe(14)
    expect(addCoins(coins({ gp: 5 }), coins({ gp: 2, sp: 1 }), -1)).toEqual(coins({ gp: 3, sp: -1 }))
    expect(formatCoins(coins({ gp: 1250, cp: 3 }))).toBe('1,250 gp, 3 cp')
  })

  it('splits evenly, breaking leftovers into smaller coins', () => {
    const { share, remainder } = splitCoins(coins({ gp: 10, sp: 1 }), 3)
    // 10 gp → 3 each + 1 gp = 10 sp; 11 sp → 3 each + 2 sp = 20 cp → 6 each + 2 cp left.
    expect(share).toEqual(coins({ gp: 3, sp: 3, cp: 6 }))
    expect(remainder).toEqual(coins({ cp: 2 }))
    expect(splitCoins(coins({ gp: 10 }), 3, false).remainder).toEqual(coins({ gp: 1 }))
  })

  it('parses prices', () => {
    expect(parseGp('250 gp')).toBe(250)
    expect(parseGp('5 sp')).toBe(0.5)
    expect(parseGp('1,200')).toBe(1200)
    expect(parseGp('lots')).toBeNull()
  })
})

describe('items & XP', () => {
  it('totals value and counts attunement', () => {
    expect(itemsValueGp([{ qty: 2, valueGp: 50 }, { qty: 1, valueGp: 0.5 }])).toBe(100.5)
    expect(attunedCount([{ ownerId: 'a', attuned: true }, { ownerId: 'a', attuned: false }, { ownerId: 'b', attuned: true }], 'a')).toBe(1)
  })

  it('maps XP to levels', () => {
    expect(levelForXp(0)).toBe(1)
    expect(levelForXp(299)).toBe(1)
    expect(levelForXp(300)).toBe(2)
    expect(levelForXp(400000)).toBe(20)
    expect(xpForNextLevel(1)).toBe(300)
    expect(xpForNextLevel(20)).toBeNull()
    expect(levelProgress(600, 2)).toBeCloseTo(0.5)
  })
})
