import { describe, expect, it } from 'vitest'
import {
  abilityMod,
  applyHpChange,
  crInfo,
  crValue,
  exhaustionEffect,
  fmtMod,
  levelFromClasses,
  parseHpInput,
  splitRollable
} from '../src/renderer/lib/dnd'

describe('dnd helpers', () => {
  it('computes ability modifiers', () => {
    expect([1, 8, 9, 10, 11, 12, 20, 30].map(abilityMod)).toEqual([-5, -1, -1, 0, 0, 1, 5, 10])
    expect(fmtMod(3)).toBe('+3')
    expect(fmtMod(0)).toBe('+0')
    expect(fmtMod(-2)).toBe('−2')
  })

  it('maps CR to XP and proficiency', () => {
    expect(crValue('1/4')).toBe(0.25)
    expect(crValue('abc')).toBeNaN()
    expect(crInfo('1/4')).toEqual({ xp: 50, pb: 2 })
    expect(crInfo('0.5')).toEqual({ xp: 100, pb: 2 })
    expect(crInfo('10')).toEqual({ xp: 5900, pb: 4 })
    expect(crInfo('31')).toBeNull()
  })

  it('parses quick HP input', () => {
    expect(parseHpInput('-14')).toEqual({ kind: 'damage', amount: 14 })
    expect(parseHpInput('14')).toEqual({ kind: 'damage', amount: 14 })
    expect(parseHpInput('+8')).toEqual({ kind: 'heal', amount: 8 })
    expect(parseHpInput(' - 7 - 7 ')).toEqual({ kind: 'damage', amount: 14 })
    expect(parseHpInput('-3+5')).toEqual({ kind: 'heal', amount: 2 })
    expect(parseHpInput('t5')).toEqual({ kind: 'temp', amount: 5 })
    expect(parseHpInput('=30')).toEqual({ kind: 'set', amount: 30 })
    expect(parseHpInput('')).toBeNull()
    expect(parseHpInput('2d6')).toBeNull()
  })

  it('applies HP changes with temp HP rules', () => {
    const s = { hpCurrent: 20, hpMax: 30, hpTemp: 5 }
    expect(applyHpChange(s, { kind: 'damage', amount: 8 })).toEqual({ hpCurrent: 17, hpTemp: 0 })
    expect(applyHpChange(s, { kind: 'damage', amount: 3 })).toEqual({ hpCurrent: 20, hpTemp: 2 })
    expect(applyHpChange(s, { kind: 'damage', amount: 100 })).toEqual({ hpCurrent: 0, hpTemp: 0 })
    expect(applyHpChange(s, { kind: 'heal', amount: 100 })).toEqual({ hpCurrent: 30, hpTemp: 5 })
    expect(applyHpChange(s, { kind: 'temp', amount: 3 })).toEqual({ hpCurrent: 20, hpTemp: 5 })
    expect(applyHpChange(s, { kind: 'temp', amount: 9 })).toEqual({ hpCurrent: 20, hpTemp: 9 })
    expect(applyHpChange(s, { kind: 'set', amount: 99 })).toEqual({ hpCurrent: 30, hpTemp: 5 })
  })

  it('derives level from the class string', () => {
    expect(levelFromClasses('Wizard 5')).toBe(5)
    expect(levelFromClasses('Fighter 3 / Rogue 2')).toBe(5)
    expect(levelFromClasses('Ranger')).toBeNull()
    expect(levelFromClasses('Bard 99')).toBeNull()
  })

  it('describes exhaustion (2024 rules)', () => {
    expect(exhaustionEffect(0)).toBe('No exhaustion')
    expect(exhaustionEffect(2)).toBe('−4 to d20 tests, −10 ft. speed')
    expect(exhaustionEffect(6)).toMatch(/death/)
  })

  it('finds rollable attack bonuses and damage in stat block text', () => {
    const rolls = (t: string) => splitRollable(t).flatMap((s) => ('roll' in s ? [s.roll] : []))
    expect(rolls('Melee Weapon Attack: +9 to hit, reach 10 ft., one target. Hit: 12 (2d6 + 5) bludgeoning damage.')).toEqual([
      '1d20+9',
      '2d6+5'
    ])
    expect(rolls('Melee Attack Roll: +4, reach 5 ft. Hit: 5 (1d6 + 2) Slashing damage, plus 2 (1d4) Slashing.')).toEqual([
      '1d20+4',
      '1d6+2',
      '1d4'
    ])
    const text = 'Hit: 12 (2d6 + 5) damage.'
    expect(
      splitRollable(text)
        .map((s) => s.text)
        .join('')
    ).toBe(text)
    expect(rolls('The aboleth can breathe air and water.')).toEqual([])
  })
})
