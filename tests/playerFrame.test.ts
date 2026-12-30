import { describe, expect, it } from 'vitest'
import type { CampaignInfo, CharacterRecord, EncounterRecord, HandoutRecord, MapRecord, MapStateRecord, PinRecord } from '../src/shared/domain'
import { blankCombatant } from '../src/renderer/lib/encounter'
import { buildPlayerFrame, DEFAULT_PLAYER_SETTINGS, type FrameInputs } from '../src/renderer/lib/playerFrame'

const map = {
  id: 'm1', name: 'Keep', imagePath: 'maps/k.png', width: 1000, height: 800,
  gridType: 'square', gridVisible: true, gridSize: 50, gridOffsetX: 0, gridOffsetY: 0, gridColor: '#fff', gridOpacity: 0.3
} as unknown as MapRecord
const pin = (id: string, x: number, playerVisible: boolean) =>
  ({ id, mapId: 'm1', x, y: 100, title: id, category: 'location', playerVisible }) as unknown as PinRecord
const state: MapStateRecord = {
  mapId: 'm1', campaignId: 'c1', fogEnabled: true,
  fog: [{ mode: 'reveal', type: 'rect', points: [0, 0, 300, 800] }],
  partyX: 50, partyY: 60, doors: {}, lights: {}, updatedAt: 0
}

function inputs(over: Partial<FrameInputs> = {}): FrameInputs {
  return {
    settings: DEFAULT_PLAYER_SETTINGS, activeMapId: 'm1', maps: [map],
    pins: [pin('seen', 100, true), pin('secret', 120, false), pin('fogged', 700, true)],
    mapStates: { m1: state }, dmViews: { m1: { x: 10, y: 10, width: 100, height: 100 } },
    handouts: [], encounters: [], party: [], campaign: null, ...over
  }
}

describe('player frame', () => {
  it('shows only visible pins outside the fog, plus fog and party', () => {
    const f = buildPlayerFrame(inputs())
    expect(f.scene.kind).toBe('map')
    if (f.scene.kind !== 'map') return
    expect(f.scene.pins.map((p) => p.id)).toEqual(['seen'])
    expect(f.scene.fog.enabled).toBe(true)
    expect(f.scene.party).toEqual({ x: 50, y: 60 })
    expect(f.scene.view).toBeNull()
    expect(buildPlayerFrame(inputs({ settings: { ...DEFAULT_PLAYER_SETTINGS, followView: true } })).scene).toMatchObject({ view: { x: 10 } })
    // Fog off: fogged pins are fine to show, hidden ones never are.
    const open = buildPlayerFrame(inputs({ mapStates: { m1: { ...state, fogEnabled: false } } }))
    expect(open.scene.kind === 'map' && open.scene.pins.map((p) => p.id)).toEqual(['seen', 'fogged'])
  })

  it('handout and blank scenes never carry DM notes', () => {
    const h = { id: 'h1', title: 'Letter', kind: 'text', text: 'Dear hero', notes: 'SECRET', imagePath: null } as unknown as HandoutRecord
    const f = buildPlayerFrame(inputs({ handouts: [h], settings: { ...DEFAULT_PLAYER_SETTINGS, mode: 'handout', handoutId: 'h1' } }))
    expect(f.scene).toEqual({ kind: 'handout', id: 'h1', title: 'Letter', imagePath: null, videoPath: null, text: 'Dear hero' })
    expect(JSON.stringify(f)).not.toContain('SECRET')
    const missing = buildPlayerFrame(inputs({ settings: { ...DEFAULT_PLAYER_SETTINGS, mode: 'handout', handoutId: 'gone' } }))
    expect(missing.scene.kind).toBe('blank')
  })

  it('initiative hides hidden combatants and exact monster HP', () => {
    const pc = { id: 'pc1', name: 'Mira', hpCurrent: 7, hpMax: 20, hpTemp: 2 } as unknown as CharacterRecord
    const a = { ...blankCombatant({ name: 'PC', kind: 'pc' }), id: 'a', refId: 'pc1', initiative: 18 }
    const b = { ...blankCombatant({ name: 'Ogre', kind: 'creature' }), id: 'b', initiative: 12, hpMax: 60, hpCurrent: 25, conditions: [{ name: 'Prone', rounds: null }] }
    const c = { ...blankCombatant({ name: 'Assassin', kind: 'creature' }), id: 'c', initiative: 20, hidden: true }
    const enc = { id: 'e', name: 'Ambush', status: 'running', round: 2, turnId: 'b', combatants: [a, b, c] } as unknown as EncounterRecord
    const f = buildPlayerFrame(inputs({ encounters: [enc], party: [pc] }))
    expect(f.initiative?.combatants.map((x) => x.name)).toEqual(['Mira', 'Ogre'])
    const [mira, ogre] = f.initiative!.combatants
    expect(mira!.hp).toEqual({ current: 7, max: 20, temp: 2 })
    expect(ogre).toMatchObject({ hp: null, health: 'bloodied', current: true, side: 'enemy', conditions: ['Prone'] })
    const off = buildPlayerFrame(inputs({ encounters: [enc], settings: { ...DEFAULT_PLAYER_SETTINGS, showInitiative: false } }))
    expect(off.initiative).toBeNull()
  })

  it('clock reads the campaign calendar', () => {
    const campaign = { calendar: null, gameTime: null } as unknown as CampaignInfo
    expect(buildPlayerFrame(inputs({ campaign })).clock).toMatch(/Hammer 1492 DR · 08:00/)
  })
})

import { harptos, gregorian, dateToDay } from '../src/shared/calendar'
import { eventsOn, monthGrid, parseDuration, stepMonth } from '../src/renderer/lib/gameTime'

describe('game time helpers', () => {
  it('parses durations', () => {
    expect(parseDuration('90')).toBe(90)
    expect(parseDuration('45m')).toBe(45)
    expect(parseDuration('2h')).toBe(120)
    expect(parseDuration('1d 4h')).toBe(1440 + 240)
    expect(parseDuration('1h30')).toBe(90)
    expect(parseDuration('3 days')).toBe(4320)
    expect(parseDuration('1 tenday')).toBe(14400)
    expect(parseDuration('soon')).toBeNull()
    expect(parseDuration('')).toBeNull()
    expect(parseDuration('2x')).toBeNull()
  })

  it('lays out month grids', () => {
    const g = gregorian()
    const jan2025 = monthGrid(g, 2025, 0)
    expect(jan2025.columns).toBe(7)
    expect(jan2025.cells).toHaveLength(31)
    // 1 Jan 2025 was a Wednesday.
    expect(g.weekdays[jan2025.lead]).toBe('Wednesday')
    const h = harptos()
    const hammer = monthGrid(h, 1492, 0)
    expect(hammer).toMatchObject({ columns: 10, lead: 0, intercalary: false })
    expect(monthGrid(h, 1492, 1)).toMatchObject({ intercalary: true })
    // Shieldmeet only exists in leap years.
    const shieldIdx = h.months.findIndex((m) => m.name === 'Shieldmeet')
    expect(stepMonth(h, 1493, shieldIdx - 1, 1).monthIndex).toBe(shieldIdx + 1)
    expect(stepMonth(h, 1492, shieldIdx - 1, 1).monthIndex).toBe(shieldIdx)
    expect(stepMonth(h, 1492, 0, -1)).toEqual({ year: 1491, monthIndex: h.months.length - 1 })
  })

  it('finds yearly and one-off events', () => {
    const g = gregorian()
    const bday = { id: 'b', day: dateToDay(g, 2024, 4, 3), yearly: true, title: 'Birthday' }
    const fair = { id: 'f', day: dateToDay(g, 2025, 4, 3), yearly: false, title: 'Fair' }
    const events = [bday, fair] as never[]
    expect(eventsOn(g, events, dateToDay(g, 2025, 4, 3)).map((e: { id: string }) => e.id)).toEqual(['b', 'f'])
    expect(eventsOn(g, events, dateToDay(g, 2026, 4, 3)).map((e: { id: string }) => e.id)).toEqual(['b'])
    expect(eventsOn(g, events, dateToDay(g, 2023, 4, 3))).toEqual([])
  })
})

import { appendLogToRecap, endPatch, realDuration, startPatch, todayIso } from '../src/renderer/lib/sessions'

describe('session helpers', () => {
  it('starts and ends sessions without losing the first start', () => {
    const s = { startedAt: null, gameStart: null, playedOn: '' } as never
    const p = startPatch(s, new Date(2026, 11, 11, 19, 0).getTime(), 500)
    expect(p).toMatchObject({ status: 'live', gameStart: 500, playedOn: '2026-12-11', endedAt: null })
    const resumed = startPatch({ startedAt: 1, gameStart: 10, playedOn: '2026-01-01' } as never, 99, 600)
    expect(resumed).toMatchObject({ startedAt: 1, gameStart: 10, playedOn: '2026-01-01' })
    expect(endPatch(5, 700)).toEqual({ status: 'done', endedAt: 5, gameEnd: 700 })
    expect(realDuration(0, (3 * 60 + 25) * 60000)).toBe('3 h 25 min')
    expect(todayIso(new Date(2026, 0, 5))).toBe('2026-01-05')
  })

  it('appends the log to the recap as a bullet list', () => {
    const entries = [{ text: 'Combat started: Goblins' }, { text: '  ' }, { text: '+8 hours (long rest)' }] as never[]
    const empty = { type: 'doc', content: [{ type: 'paragraph' }] }
    const doc = appendLogToRecap(empty, entries)!
    expect(doc.content?.map((n) => n.type)).toEqual(['heading', 'bulletList'])
    expect(doc.content?.[1]?.content).toHaveLength(2)
    const kept = appendLogToRecap({ type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Hi' }] }] }, entries)!
    expect(kept.content?.[0]?.type).toBe('paragraph')
    expect(appendLogToRecap(empty, [])).toBe(empty)
  })
})

import { RULE_SECTIONS, searchRules } from '../src/renderer/lib/rulesReference'
import { CONDITIONS } from '../src/renderer/lib/dnd'

describe('rules quick reference', () => {
  it('covers every tracked condition in both editions', () => {
    const conditions = RULE_SECTIONS.find((s) => s.id === 'conditions')!.entries
    for (const name of CONDITIONS.filter((c) => c !== 'Concentrating')) {
      for (const ed of ['2014', '2024'] as const) {
        expect(conditions.some((e) => e.name === name && (!e.edition || e.edition === ed)), `${name} ${ed}`).toBe(true)
      }
    }
  })

  it('searches by words and filters by edition', () => {
    const prone = searchRules('prone')
    expect(prone.flatMap((s) => s.entries.map((e) => e.name))).toContain('Prone')
    const exh24 = searchRules('exhaustion', '2024').find((s) => s.id === 'conditions')!.entries
    expect(exh24.map((e) => e.edition)).toEqual(['2024'])
    expect(searchRules('torch lantern').flatMap((s) => s.entries.map((e) => e.name))).toEqual(['Light sources'])
    expect(searchRules('zzzz')).toEqual([])
    expect(searchRules('', '2014').reduce((n, s) => n + s.entries.length, 0)).toBeLessThan(searchRules('').reduce((n, s) => n + s.entries.length, 0))
  })
})

describe('player frame: tracker tokens', () => {
  it('shows only visible tokens outside the fog, with the player label and nothing DM-only', () => {
    const tok = (id: string, x: number, playerVisible: boolean, mapId = 'm1') =>
      ({ id, mapId, x, y: 100, color: '#f00', name: `DM name ${id}`, playerLabel: id === 'guard' ? 'Guard' : '', playerVisible, notes: 'SECRET', mode: 'patrol', routine: { path: [{ x: 1, y: 2 }] } }) as never
    const f = buildPlayerFrame(inputs({ trackers: [tok('guard', 100, true), tok('spy', 120, false), tok('fogged', 700, true), tok('other', 100, true, 'm2')] }))
    expect(f.scene.kind === 'map' && f.scene.tokens).toEqual([{ id: 'guard', x: 100, y: 100, color: '#f00', label: 'Guard' }])
    expect(JSON.stringify(f)).not.toMatch(/SECRET|DM name|path/)
  })
})
