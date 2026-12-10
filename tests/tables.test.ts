import { describe, expect, it } from 'vitest'
import type { RandomTableRecord } from '../src/shared/domain'
import { formatRange, parseTableText, rangeMismatch, rollTable, tableFinder, tableRanges } from '../src/renderer/lib/tables'

const table = (name: string, lines: [number, string][], dice = ''): RandomTableRecord => ({
  id: name,
  worldId: 'w',
  name,
  folder: '',
  description: '',
  dice,
  entries: lines.map(([weight, text], i) => ({ id: `${name}${i}`, weight, text })),
  createdAt: 0,
  updatedAt: 0
})

/** rng returning values in sequence. */
const seq = (...vals: number[]) => {
  let i = 0
  return () => vals[i++ % vals.length]!
}

describe('ranges', () => {
  it('lays weights out on the die', () => {
    const t = table('T', [[3, 'A'], [2, 'B'], [1, 'C']])
    expect(tableRanges(t).map(formatRange)).toEqual(['1–3', '4–5', '6'])
    expect(rangeMismatch(t)).toBeNull()
    const two = table('2d6', [[1, 'low'], [10, 'mid']], '2d6')
    expect(tableRanges(two).map(formatRange)).toEqual(['2', '3–12'])
    expect(rangeMismatch(table('x', [[3, 'A']], '1d6'))).toMatch(/cover 3 of the 6/)
  })
})

describe('paste import', () => {
  it('reads ranges, CSV and plain lines', () => {
    const { entries, dice } = parseTableText('d100 | Encounter\n01-40 Goblins\n41–90: Wolves\n91,"Ogre, angry"\n92-00 Dragon')
    expect(dice).toBe('1d100')
    expect(entries.map((e) => [e.weight, e.text])).toEqual([
      [40, 'Goblins'],
      [50, 'Wolves'],
      [1, 'Ogre, angry'],
      [9, 'Dragon']
    ])
    expect(parseTableText('Rain\n\n- Fog\nSnow').entries.map((e) => [e.weight, e.text])).toEqual([
      [1, 'Rain'],
      [1, 'Fog'],
      [1, 'Snow']
    ])
  })
})

describe('rolling', () => {
  it('picks the entry whose range contains the roll and resolves inline dice', () => {
    const t = table('Loot', [[1, 'Nothing'], [1, '{2d6} gold']])
    const r = rollTable(t, () => undefined, seq(0.99, 0.5, 0.5))
    expect(r.roll).toBe(2)
    expect(r.text).toBe('8 gold')
    expect(r.details).toEqual(['2d6: 8'])
  })

  it('rolls nested tables by name and stops cycles', () => {
    const weather = table('Weather', [[1, 'Rain']])
    const loop = table('Loop', [[1, 'again {@Loop}']])
    const main = table('Main', [[1, 'A storm: {@weather}! {@Missing}']])
    const find = tableFinder([weather, loop, main])
    expect(rollTable(main, find, seq(0)).text).toBe('A storm: Rain! [no table “Missing”]')
    expect(rollTable(loop, find, seq(0)).text).toBe('again [Loop: too deep]')
  })

  it('handles empty tables', () => {
    expect(rollTable(table('E', []), () => undefined).text).toBe('(empty table)')
  })
})
