import { describe, expect, it } from 'vitest'
import type { SrdMonster } from '../src/shared/statblock'
import { ABILITIES } from '../src/shared/statblock'
import srd51 from '../src/renderer/data/srd-5.1.json'
import srd52 from '../src/renderer/data/srd-5.2.json'
import { crInfo } from '../src/renderer/lib/dnd'

describe.each([
  ['SRD 5.1', srd51 as SrdMonster[], 334],
  ['SRD 5.2', srd52 as SrdMonster[], 341]
])('%s bundle', (_name, list, count) => {
  it('contains every monster with a valid stat block', () => {
    expect(list).toHaveLength(count)
    const slugs = new Set(list.map((m) => m.slug))
    expect(slugs.size).toBe(list.length)
    for (const m of list) {
      expect(m.name).toBeTruthy()
      expect(m.stats.ac).toBeGreaterThan(0)
      expect(m.stats.hp).toBeGreaterThan(0)
      for (const a of ABILITIES) expect(m.stats.abilities[a]).toBeGreaterThan(0)
      expect(crInfo(m.stats.cr), `${m.name} CR ${m.stats.cr}`).not.toBeNull()
      const { actions, traits, reactions, bonusActions } = m.stats
      expect(actions.length + traits.length + reactions.length + bonusActions.length, m.name).toBeGreaterThan(0)
    }
  })

  it('converts a known monster', () => {
    const aboleth = list.find((m) => m.slug === 'aboleth')!
    expect(aboleth.stats).toMatchObject({ size: 'Large', cr: '10', speed: '10 ft., swim 40 ft.' })
    expect(aboleth.stats.saves.con).toBe(6)
    expect(aboleth.stats.skills).toContain('Perception +10')
    expect(aboleth.stats.legendaryActions.length).toBeGreaterThan(0)
  })
})
