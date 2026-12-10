import { describe, expect, it } from 'vitest'
import type { Combatant } from '../src/shared/domain'
import { emptyStatBlock } from '../src/shared/statblock'
import {
  blankCombatant,
  combatantFromStats,
  concentrationDc,
  copyNames,
  encounterDifficulty,
  encounterMultiplier,
  encounterXp,
  nextTurn,
  previousTurn,
  sortByInitiative,
  startCombat,
  tickConditions
} from '../src/renderer/lib/encounter'

const c = (name: string, initiative: number | null, extra: Partial<Combatant> = {}) =>
  blankCombatant({ name, kind: 'custom', initiative, ...extra })

describe('encounter difficulty', () => {
  it('2024: sums the per-character budgets', () => {
    // Four level-3 PCs: low 600, moderate 900, high 1600. Four CR 1/2 (100 XP) = 400 → trivial.
    const d = encounterDifficulty('2024', [3, 3, 3, 3], [100, 100, 100, 100])
    expect(d.thresholds.map((t) => t.xp)).toEqual([600, 900, 1600])
    expect(d.rating).toBe('Trivial')
    const hard = encounterDifficulty('2024', [3, 3, 3, 3], [700, 450, 450])
    expect(hard.rating).toBe('High')
    expect(hard.overBudget).toBe(false)
    expect(encounterDifficulty('2024', [3, 3, 3, 3], [1800]).overBudget).toBe(true)
  })

  it('2014: applies the monster multiplier and party-size shift', () => {
    expect(encounterMultiplier(1, 4)).toBe(1)
    expect(encounterMultiplier(2, 4)).toBe(1.5)
    expect(encounterMultiplier(4, 4)).toBe(2)
    expect(encounterMultiplier(4, 2)).toBe(2.5)
    expect(encounterMultiplier(4, 6)).toBe(1.5)
    expect(encounterMultiplier(20, 1)).toBe(5)
    // DMG example: 4 level-3 PCs vs 5 orcs? Use 4 × 100 XP: 400 × 2 = 800 → Medium (600) but < Hard (900).
    const d = encounterDifficulty('2014', [3, 3, 3, 3], [100, 100, 100, 100])
    expect(d.adjustedXp).toBe(800)
    expect(d.rating).toBe('Medium')
  })

  it('reports no party when there are no PCs', () => {
    expect(encounterDifficulty('2024', [], [200]).rating).toBe('No party')
  })
})

describe('combatants', () => {
  it('builds a combatant from a stat block', () => {
    const stats = { ...emptyStatBlock(), ac: 15, hp: 7, hpFormula: '2d6', cr: '1/4', abilities: { str: 8, dex: 14, con: 10, int: 10, wis: 8, cha: 8 } }
    const g = combatantFromStats('Goblin', stats)
    expect(g).toMatchObject({ name: 'Goblin', ac: 15, hpMax: 7, hpCurrent: 7, initiativeBonus: 2, xp: 50, kind: 'custom' })
    const rolled = combatantFromStats('Goblin', stats, { rollHp: true, rng: () => 0.999, refId: 'x' })
    expect(rolled.hpMax).toBe(12)
    expect(rolled.kind).toBe('creature')
  })

  it('numbers copies after existing ones', () => {
    expect(copyNames('Goblin', 1, [])).toEqual(['Goblin'])
    expect(copyNames('Goblin', 2, [])).toEqual(['Goblin 1', 'Goblin 2'])
    expect(copyNames('Goblin', 2, ['Goblin 1', 'Goblin 2'])).toEqual(['Goblin 3', 'Goblin 4'])
    expect(copyNames('Goblin', 1, ['Goblin'])).toEqual(['Goblin 2'])
  })

  it('counts enemy XP, optionally only defeated ones', () => {
    const list = [c('A', 1, { xp: 50 }), c('B', 1, { xp: 100, defeated: true }), c('Ally', 1, { xp: 200, ally: true }), c('PC', 1, { kind: 'pc', xp: 999 })]
    expect(encounterXp(list)).toBe(150)
    expect(encounterXp(list, true)).toBe(100)
  })

  it('computes the concentration DC', () => {
    expect(concentrationDc(7)).toBe(10)
    expect(concentrationDc(30)).toBe(15)
    expect(concentrationDc(200)).toBe(30)
  })
})

describe('initiative & turns', () => {
  it('sorts by initiative, then bonus, then PCs first; unrolled last', () => {
    const list = [c('Orc', 12, { initiativeBonus: 1 }), c('Late', null), c('Elf', 12, { initiativeBonus: 3 }), c('Bard', 15), c('Pc', 12, { initiativeBonus: 1, kind: 'pc' })]
    expect(sortByInitiative(list).map((x) => x.name)).toEqual(['Bard', 'Elf', 'Pc', 'Orc', 'Late'])
  })

  it('advances turns, wraps rounds, skips the defeated and resets legendary actions', () => {
    const boss = c('Boss', 10, { legendaryMax: 3, legendaryUsed: 2 })
    const list = [c('A', 20), c('Dead', 15, { defeated: true }), boss]
    let s = startCombat(list)
    expect(s.round).toBe(1)
    expect(s.combatants.find((x) => x.name === 'Boss')!.legendaryUsed).toBe(0)
    s = { ...s, combatants: s.combatants.map((x) => (x.name === 'Boss' ? { ...x, legendaryUsed: 3 } : x)) }
    const t1 = nextTurn(s)
    expect(t1.combatants.find((x) => x.id === t1.turnId)!.name).toBe('Boss')
    expect(t1.combatants.find((x) => x.name === 'Boss')!.legendaryUsed).toBe(0)
    const t2 = nextTurn(t1)
    expect(t2.round).toBe(2)
    expect(t2.combatants.find((x) => x.id === t2.turnId)!.name).toBe('A')
    const back = previousTurn(t2)
    expect(back.round).toBe(1)
    expect(back.combatants.find((x) => x.id === back.turnId)!.name).toBe('Boss')
  })

  it('ticks condition timers at the end of the combatant’s own turn', () => {
    expect(tickConditions([{ name: 'Stunned', rounds: 1 }, { name: 'Prone', rounds: null }, { name: 'Blinded', rounds: 3 }])).toEqual({
      kept: [{ name: 'Prone', rounds: null }, { name: 'Blinded', rounds: 2 }],
      expired: ['Stunned']
    })
    const s = startCombat([c('A', 20, { conditions: [{ name: 'Stunned', rounds: 1 }] }), c('B', 5, { conditions: [{ name: 'Poisoned', rounds: 1 }] })])
    const t = nextTurn(s)
    expect(t.expired).toEqual([{ combatant: 'A', condition: 'Stunned' }])
    expect(t.combatants.find((x) => x.name === 'B')!.conditions).toHaveLength(1)
  })
})
