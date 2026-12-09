import { describe, expect, it } from 'vitest'
import {
  DiceSyntaxError,
  diceStats,
  formatRoll,
  parseDice,
  roll,
  toNotation,
  validateDice,
  type Rng
} from '../src/renderer/lib/diceEngine'

/** RNG that yields die faces in order for the given number of sides. */
function seq(sides: number, faces: number[]): Rng {
  let i = 0
  return () => {
    const face = faces[i++ % faces.length]!
    return (face - 1 + 0.5) / sides
  }
}

describe('parseDice', () => {
  it('parses basic dice and constants', () => {
    expect(toNotation(parseDice('d20').terms)).toBe('1d20')
    expect(toNotation(parseDice('3d6 + 2').terms)).toBe('3d6+2')
    expect(toNotation(parseDice('2d6+1d4-2').terms)).toBe('2d6+1d4-2')
    expect(toNotation(parseDice('D%').terms)).toBe('1d%')
    expect(toNotation(parseDice('4dF').terms)).toBe('4dF')
    expect(toNotation(parseDice('-1d4+3').terms)).toBe('-1d4+3')
  })

  it('parses keep/drop/explode modifiers', () => {
    expect(toNotation(parseDice('2d20kh1').terms)).toBe('2d20kh1')
    expect(toNotation(parseDice('4d6k3').terms)).toBe('4d6kh3')
    expect(toNotation(parseDice('2d20kl1').terms)).toBe('2d20kl1')
    expect(toNotation(parseDice('4d6dl1').terms)).toBe('4d6dl1')
    expect(toNotation(parseDice('3d8dh').terms)).toBe('3d8dh1')
    expect(toNotation(parseDice('3d6!').terms)).toBe('3d6!')
  })

  it('applies advantage / disadvantage keywords', () => {
    expect(toNotation(parseDice('adv').terms)).toBe('2d20kh1')
    expect(toNotation(parseDice('d20+5 adv').terms)).toBe('2d20kh1+5')
    expect(toNotation(parseDice('dis + 3').terms)).toBe('2d20kl1+3')
    expect(toNotation(parseDice('advantage 1d20+2').terms)).toBe('2d20kh1+2')
    expect(parseDice('adv').mode).toBe('advantage')
    // advantage + disadvantage cancel
    expect(toNotation(parseDice('d20 adv dis').terms)).toBe('1d20')
  })

  it('rejects invalid expressions', () => {
    for (const bad of ['', '2d', 'd20+', 'abc', '1d20*2', '0d6', `${10_000}d6`, '1d0', '2d6kh1dl1', '1d1!']) {
      expect(() => parseDice(bad), bad).toThrow(DiceSyntaxError)
    }
    expect(validateDice('2d6+')).toMatch(/operator/)
    expect(validateDice('2d6+3')).toBeNull()
  })
})

describe('roll', () => {
  it('sums dice and constants', () => {
    const r = roll('2d6+3', { rng: seq(6, [4, 5]) })
    expect(r.total).toBe(12)
    expect(formatRoll(r)).toBe('2d6 [4, 5] + 3 = 12')
  })

  it('handles subtraction', () => {
    const r = roll('1d8-1d4-1', { rng: seq(8, [8]) })
    // rng face 8 of 8 → for d4 the same rng value maps to face 4
    expect(r.total).toBe(8 - 4 - 1)
  })

  it('keeps highest for advantage (2d20kh1+5)', () => {
    const r = roll('2d20kh1+5', { rng: seq(20, [7, 17]) })
    expect(r.total).toBe(22)
    expect(formatRoll(r)).toBe('2d20kh1 [(7), 17] + 5 = 22')
  })

  it('keeps lowest for disadvantage via option', () => {
    const r = roll('1d20+2', { rng: seq(20, [7, 17]), mode: 'disadvantage' })
    expect(r.notation).toBe('2d20kl1+2')
    expect(r.total).toBe(9)
  })

  it('drops lowest for 4d6dl1 stat rolls', () => {
    const r = roll('4d6dl1', { rng: seq(6, [1, 6, 3, 5]) })
    expect(r.total).toBe(14)
  })

  it('explodes on max faces', () => {
    const r = roll('1d6!', { rng: seq(6, [6, 6, 2]) })
    expect(r.total).toBe(14)
    const t = r.terms[0]
    expect(t?.kind === 'dice' && t.rolls.length).toBe(3)
  })

  it('flags natural 20 and natural 1 criticals', () => {
    expect(roll('d20+4', { rng: seq(20, [20]) }).critical).toBe('success')
    expect(roll('d20+4', { rng: seq(20, [1]) }).critical).toBe('failure')
    expect(roll('adv', { rng: seq(20, [1, 20]) }).critical).toBe('success')
    expect(roll('d20+4', { rng: seq(20, [10]) }).critical).toBeNull()
    expect(roll('2d6', { rng: seq(6, [6]) }).critical).toBeNull()
  })

  it('stays within bounds with the default RNG', () => {
    for (let i = 0; i < 500; i++) {
      const r = roll('3d6+1')
      expect(r.total).toBeGreaterThanOrEqual(4)
      expect(r.total).toBeLessThanOrEqual(19)
    }
    for (let i = 0; i < 200; i++) {
      const r = roll('4dF')
      expect(r.total).toBeGreaterThanOrEqual(-4)
      expect(r.total).toBeLessThanOrEqual(4)
    }
  })
})

describe('diceStats', () => {
  it('computes min/max/average', () => {
    expect(diceStats('2d6+3')).toEqual({ min: 5, max: 15, average: 10 })
    expect(diceStats('4d6dl1')).toEqual({ min: 3, max: 18, average: 10.5 })
    expect(diceStats('1d20-1d4')).toEqual({ min: -3, max: 19, average: 8 })
  })
})
