import { describe, expect, it } from 'vitest'
import type { CharacterRecord, Combatant, EncounterRecord, HandoutRecord, MapRecord, ShopStateRecord, WikiPageRecord } from '../src/shared/domain'
import {
  DEFAULT_CONTROLS,
  MAX_SHARED,
  frameAssetPaths,
  normalizeControls,
  readClientMessage,
  readHostMessage,
  readPlayerAction,
  sharedAssetPaths,
  type SharedView
} from '../src/shared/gameProtocol'
import { BLANK_FRAME } from '../src/shared/playerView'
import { emptySheet } from '../src/shared/pcSheet'
import { emptySpellcasting, type Spellcasting } from '../src/shared/spellcasting'
import { detectVideoFormat } from '../src/main/services/imageInfo'
import { DEFAULT_PLAYER_SETTINGS, buildPlayerFrame } from '../src/renderer/lib/playerFrame'
import {
  PLAYER_CONDITIONS,
  changedFields,
  checkCast,
  checkMove,
  conditionsAfter,
  describeAction,
  requestLine,
  slotsAfter,
  undoFieldsOf
} from '../src/renderer/lib/playerActions'
import { buildPlayerSheet } from '../src/renderer/lib/playerSheet'
import { buildSharedViews, shareTarget } from '../src/renderer/lib/sharedViews'

/** Synthetic characters, shops and handouts only. */
const pc = {
  id: 'pc1', campaignId: 'c1', name: 'Brindle', player: 'Sam', species: 'Halfling', classes: 'Wizard 3', level: 3,
  ac: 12, hpMax: 16, hpCurrent: 9, hpTemp: 0, speed: 25, initiativeBonus: 2, passivePerception: 11, passiveInsight: 11,
  passiveInvestigation: 14, spellSaveDc: 13, senses: '', abilities: { str: 8, dex: 14, con: 12, int: 16, wis: 12, cha: 10 },
  xp: 900, coins: { pp: 0, gp: 12, ep: 0, sp: 3, cp: 0 }, inspiration: false, exhaustion: 0, conditions: ['Prone'],
  notes: { type: 'doc', content: [] }, portraitPath: null,
  spellcasting: { ...emptySpellcasting() },
  sheet: { ...emptySheet() },
  overlay: null, sortOrder: 0, createdAt: 0, updatedAt: 0
} as unknown as CharacterRecord

const sc = (over: Partial<Spellcasting> = {}): Spellcasting => ({
  ...emptySpellcasting(),
  slots: [3, 2, 0, 0, 0, 0, 0, 0, 0],
  used: [1, 2, 0, 0, 0, 0, 0, 0, 0],
  spells: [
    { ref: null, name: 'Fire Bolt', level: 0, prepared: true, concentration: false },
    { ref: null, name: 'Shield', level: 1, prepared: true, concentration: false },
    { ref: null, name: 'Web', level: 2, prepared: true, concentration: true }
  ],
  ...over
})

const combatant = (over: Partial<Combatant> = {}): Combatant =>
  ({ id: 'cb1', kind: 'pc', refId: 'pc1', name: 'Brindle', hidden: false, defeated: false, token: { mapId: 'm1', x: 50, y: 50 }, ...over }) as unknown as Combatant
const fight = (c: Combatant, over: Partial<EncounterRecord> = {}): EncounterRecord =>
  ({ id: 'e1', status: 'running', turnId: 'other', combatants: [c], ...over }) as unknown as EncounterRecord

describe('what players may send', () => {
  it('reads each action and refuses anything out of range', () => {
    expect(readPlayerAction({ kind: 'hp', change: 'damage', amount: 7, crit: true })).toEqual({ kind: 'hp', change: 'damage', amount: 7, crit: true })
    // A crit only means something for damage.
    expect(readPlayerAction({ kind: 'hp', change: 'heal', amount: 7, crit: true })).toEqual({ kind: 'hp', change: 'heal', amount: 7, crit: false })
    expect(readPlayerAction({ kind: 'hp', change: 'damage', amount: 1e6 })).toBeNull()
    expect(readPlayerAction({ kind: 'hp', change: 'damage', amount: 2.5 })).toBeNull()
    expect(readPlayerAction({ kind: 'hp', change: 'set', amount: 2 })).toBeNull()
    expect(readPlayerAction({ kind: 'move', x: 10, y: 20 })).toEqual({ kind: 'move', x: 10, y: 20 })
    expect(readPlayerAction({ kind: 'move', x: Infinity, y: 0 })).toBeNull()
    expect(readPlayerAction({ kind: 'slot', level: 10, pact: false, spend: true })).toBeNull()
    expect(readPlayerAction({ kind: 'cast', spell: ' Web ', slot: { level: 2, pact: false } })).toEqual({ kind: 'cast', spell: 'Web', slot: { level: 2, pact: false } })
    expect(readPlayerAction({ kind: 'cast', spell: 'Web', slot: { level: 0, pact: false } })).toBeNull()
    expect(readPlayerAction({ kind: 'roll', expr: '1d20+5', label: 'Attack', mode: 'advantage' })).toMatchObject({ mode: 'advantage' })
    expect(readPlayerAction({ kind: 'roll', expr: '1d20', label: 'bad\u0000label' })).toBeNull()
    expect(readPlayerAction({ kind: 'roll', expr: 'x'.repeat(61) })).toBeNull()
    expect(readPlayerAction({ kind: 'buy', share: 's1', itemId: 'i1', qty: 100 })).toBeNull()
    expect(readPlayerAction({ kind: 'buy', share: '../s', itemId: 'i1', qty: 1 })).toBeNull()
    expect(readPlayerAction({ kind: 'setXp', xp: 99999 })).toBeNull()
    expect(readClientMessage({ t: 'act', id: 'a1', action: { kind: 'deathSave' } })).toEqual({ t: 'act', id: 'a1', action: { kind: 'deathSave' } })
    expect(readClientMessage({ t: 'act', id: 'a b', action: { kind: 'deathSave' } })).toBeNull()
  })

  it('reads the DM’s answers, settings and shared items', () => {
    expect(readHostMessage({ t: 'ack', id: 'a1', status: 'done', text: 'HP 9 → 2' })).toEqual({ t: 'ack', id: 'a1', status: 'done', text: 'HP 9 → 2' })
    expect(readHostMessage({ t: 'ack', id: 'a1', status: 'maybe', text: '' })).toBeNull()
    expect(readHostMessage({ t: 'ack', id: 'a1', status: 'done', text: 'x'.repeat(501) })).toBeNull()
    const controls = { ...DEFAULT_CONTROLS, takenOver: true }
    const view: SharedView = { kind: 'handout', id: 'sh1', title: 'Letter', text: 'Dear hero', imagePath: null, videoPath: 'handouts/clip.mp4' }
    expect(readHostMessage({ t: 'frame', frame: BLANK_FRAME, you: null, controls, shared: [view] })).toMatchObject({ controls, shared: [view] })
    expect(readHostMessage({ t: 'frame', frame: BLANK_FRAME, you: null, controls: null, shared: [{ ...view, videoPath: '../world.db' }] })).toBeNull()
    expect(readHostMessage({ t: 'frame', frame: BLANK_FRAME, you: null, controls: null, shared: Array(MAX_SHARED + 1).fill(view) })).toBeNull()
    expect(readHostMessage({ t: 'frame', frame: BLANK_FRAME, you: null, controls: { rules: {} }, shared: [] })).toBeNull()
  })

  it('fills the DM’s settings with defaults', () => {
    expect(normalizeControls(null)).toEqual(DEFAULT_CONTROLS)
    expect(normalizeControls({ rules: { hp: 'off', buy: 'everything' }, moveOnTurn: true })).toEqual({ ...DEFAULT_CONTROLS, rules: { ...DEFAULT_CONTROLS.rules, hp: 'off' }, moveOnTurn: true })
    // Asking first is the default for inspiration and buying; the rest apply.
    expect(DEFAULT_CONTROLS.rules).toMatchObject({ inspiration: 'ask', buy: 'ask', hp: 'apply', move: 'apply' })
  })

  it('lists the files shared items and clip handouts show', () => {
    expect(
      sharedAssetPaths([
        { kind: 'map', id: 'a', title: 'Chart', imagePath: 'maps/chart.png', width: 10, height: 10 },
        { kind: 'handout', id: 'b', title: 'Clip', text: '', imagePath: null, videoPath: 'handouts/c.webm' },
        { kind: 'shop', id: 'c', title: 'Shop', items: [] }
      ]).sort()
    ).toEqual(['handouts/c.webm', 'maps/chart.png'])
    expect(frameAssetPaths({ ...BLANK_FRAME, scene: { kind: 'handout', id: 'h', title: 'Clip', imagePath: null, videoPath: 'handouts/c.mp4', text: '' } })).toEqual(['handouts/c.mp4'])
  })
})

describe('checking an action against the character', () => {
  it('moves only a visible token in the running fight, on the player’s turn when the DM says so', () => {
    expect(checkMove(fight(combatant()), 'pc1', false)).toEqual({ ok: true })
    expect(checkMove(fight(combatant()), 'pc1', true)).toMatchObject({ ok: false, reason: expect.stringMatching(/your turn/) })
    expect(checkMove(fight(combatant(), { turnId: 'cb1' }), 'pc1', true)).toEqual({ ok: true })
    expect(checkMove(fight(combatant({ token: null })), 'pc1', false).ok).toBe(false)
    expect(checkMove(fight(combatant({ hidden: true })), 'pc1', false).ok).toBe(false)
    expect(checkMove(fight(combatant({ token: { mapId: 'm1', x: 0, y: 0, hidden: true } })), 'pc1', false).ok).toBe(false)
    expect(checkMove(fight(combatant({ defeated: true })), 'pc1', false).ok).toBe(false)
    expect(checkMove(fight(combatant(), { status: 'planned' } as never), 'pc1', false).ok).toBe(false)
    // Someone else's token is never "yours".
    expect(checkMove(fight(combatant({ refId: 'pc2' })), 'pc1', false).ok).toBe(false)
  })

  it('spends and gets back slots within what the character has', () => {
    const s = slotsAfter(sc(), 1, false, true)
    expect(typeof s === 'string' ? s : s.used.slice(0, 2)).toEqual([2, 2])
    expect(slotsAfter(sc(), 2, false, true)).toMatch(/No 2nd-level slot left/)
    expect(slotsAfter(sc({ used: [0, 0, 0, 0, 0, 0, 0, 0, 0] }), 1, false, false)).toMatch(/already there/)
    expect(slotsAfter(sc(), 3, false, true)).toMatch(/no 3rd-level slots/)
    expect(slotsAfter(sc(), 1, true, true)).toMatch(/no pact slots/)
    const pact = slotsAfter(sc({ pact: { level: 3, max: 2, used: 0 } }), 3, true, true)
    expect(typeof pact === 'string' ? pact : pact.pact).toEqual({ level: 3, max: 2, used: 1 })
  })

  it('casts only the character’s own spells with a slot that fits', () => {
    expect(checkCast(sc(), 'fire bolt', null)).toMatchObject({ ok: true, spell: { name: 'Fire Bolt' } })
    expect(checkCast(sc(), 'Fire Bolt', { level: 1, pact: false })).toMatchObject({ ok: false, reason: expect.stringMatching(/cantrip/) })
    expect(checkCast(sc(), 'Shield', { level: 1, pact: false })).toMatchObject({ ok: true })
    expect(checkCast(sc(), 'Web', { level: 1, pact: false })).toMatchObject({ ok: false, reason: expect.stringMatching(/level 2 or higher/) })
    // Every 2nd-level slot is spent.
    expect(checkCast(sc(), 'Web', { level: 2, pact: false }).ok).toBe(false)
    expect(checkCast(sc(), 'Wish', null)).toMatchObject({ ok: false, reason: expect.stringMatching(/isn’t on your spell list/) })
    expect(checkCast(sc({ pact: { level: 2, max: 1, used: 0 } }), 'Web', { level: 9, pact: true })).toMatchObject({ ok: true })
  })

  it('sets the usual conditions, never ones the DM looks after', () => {
    expect(conditionsAfter(['Prone'], 'poisoned', true)).toEqual(['Prone', 'Poisoned'])
    expect(conditionsAfter(['Prone'], 'Prone', false)).toEqual([])
    expect(conditionsAfter([], 'Unconscious', true)).toMatch(/isn’t a condition/)
    expect(conditionsAfter(['Cursed by a hag'], 'Cursed by a hag', false)).toMatch(/Ask the DM/)
    expect(PLAYER_CONDITIONS).not.toContain('Unconscious')
  })

  it('undoes only what the action changed', () => {
    const before = undoFieldsOf(pc)
    const after = undoFieldsOf({ ...pc, hpCurrent: 2, conditions: ['Prone', 'Poisoned'] })
    expect(changedFields(before, after)).toEqual({ hpCurrent: 9, conditions: ['Prone'] })
    expect(changedFields(before, undoFieldsOf(pc))).toEqual({})
  })

  it('says what a player did in plain words', () => {
    expect(requestLine({ characterName: 'Brindle', player: 'Sam', action: { kind: 'hp', change: 'damage', amount: 7, crit: false } })).toBe('Brindle (Sam) takes 7 damage')
    expect(describeAction({ kind: 'buy', share: 's', itemId: 'i', qty: 2 }, { item: 'Rope', shop: 'Hilltop Smithy' })).toBe('asks to buy 2 × Rope from Hilltop Smithy')
    expect(describeAction({ kind: 'cast', spell: 'Web', slot: { level: 3, pact: false } })).toBe('casts Web at level 3')
    expect(describeAction({ kind: 'roll', expr: '1d20+5', label: 'Attack', mode: 'advantage' })).toBe('rolls Attack (1d20+5) with advantage')
  })
})

describe('the player’s own token and turn', () => {
  it('names the token in the running fight and whether it is their turn', () => {
    const opts = { xpMode: 'xp' as const, deathSaves: true }
    expect(buildPlayerSheet(pc, [], { ...opts, encounter: fight(combatant(), { turnId: 'cb1' }) })).toMatchObject({ token: { id: 'cb1', mapId: 'm1' }, myTurn: true })
    expect(buildPlayerSheet(pc, [], { ...opts, encounter: fight(combatant()) })).toMatchObject({ myTurn: false })
    expect(buildPlayerSheet(pc, [], { ...opts, encounter: fight(combatant({ hidden: true })) }).token).toBeNull()
    expect(buildPlayerSheet(pc, [], opts)).toMatchObject({ token: null, myTurn: false })
  })
})

describe('shared items', () => {
  const page = {
    id: 'shop1',
    type: 'shop',
    title: 'Hilltop Smithy',
    content: { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'DM SECRET: the smith is a spy' }] }] },
    data: {
      fields: { prices: 'Expensive (×1.5)', shopkeeper: 'DM SECRET keeper' },
      inventory: [
        { id: 'a', name: 'Lantern', price: '5 gp', qty: '3', notes: 'DM SECRET: cursed' },
        { id: 'b', name: 'Mystery box', price: 'ask', qty: '', notes: '' }
      ]
    }
  } as unknown as WikiPageRecord
  const state = { shopId: 'shop1', attitudePct: 100, buyPct: 37, sold: { a: 1 }, extra: [] } as unknown as ShopStateRecord
  const handouts = [
    { id: 'h1', title: 'Clip', kind: 'video', imagePath: 'handouts/c.mp4', text: 'The bridge falls', notes: 'DM SECRET notes' },
    { id: 'h2', title: 'Letter', kind: 'text', imagePath: null, text: 'Dear hero', notes: 'DM SECRET notes' }
  ] as unknown as HandoutRecord[]
  const maps = [{ id: 'm1', name: 'Mill Ford', imagePath: 'maps/mill.png', width: 800, height: 600 }] as unknown as MapRecord[]

  it('shows the party’s prices and what is left, never page text, notes or the buy rate', () => {
    const views = buildSharedViews({
      refs: [
        { id: 's1', kind: 'shop', refId: 'shop1', characterId: null, at: 0 },
        { id: 's2', kind: 'handout', refId: 'h1', characterId: 'pc1', at: 0 },
        { id: 's3', kind: 'handout', refId: 'h2', characterId: null, at: 0 },
        { id: 's4', kind: 'map', refId: 'm1', characterId: null, at: 0 },
        { id: 's5', kind: 'handout', refId: 'gone', characterId: null, at: 0 }
      ],
      wiki: [page],
      shopStates: { shop1: state },
      handouts,
      maps
    })
    expect(views).toEqual([
      {
        kind: 'shop',
        id: 's1',
        title: 'Hilltop Smithy',
        items: [
          { id: 'a', name: 'Lantern', price: '7 gp 5 sp', priceCp: 750, left: 2 },
          { id: 'b', name: 'Mystery box', price: null, priceCp: null, left: null }
        ]
      },
      { kind: 'handout', id: 's2', title: 'Clip', text: 'The bridge falls', imagePath: null, videoPath: 'handouts/c.mp4' },
      { kind: 'handout', id: 's3', title: 'Letter', text: 'Dear hero', imagePath: null, videoPath: null },
      { kind: 'map', id: 's4', title: 'Mill Ford', imagePath: 'maps/mill.png', width: 800, height: 600 }
    ])
    const text = JSON.stringify(views)
    expect(text).not.toContain('DM SECRET')
    expect(text).not.toContain('37')
  })

  it('leaves a shop out until its campaign state is loaded', () => {
    expect(buildSharedViews({ refs: [{ id: 's1', kind: 'shop', refId: 'shop1', characterId: null, at: 0 }], wiki: [page], shopStates: {}, handouts, maps })).toEqual([])
  })

  it('names who a share is for', () => {
    const names = new Map([['pc1', 'Brindle']])
    expect(shareTarget({ characterId: null }, names)).toBe('Everyone')
    expect(shareTarget({ characterId: 'pc1' }, names)).toBe('Brindle')
  })
})

describe('rolls and clips on the table', () => {
  it('puts players’ rolls in the frame without anything else about them', () => {
    const roll = { id: 'r1', who: 'Brindle', label: 'Attack', detail: '1d20 (14) + 5', total: 19, critical: null, secret: 'x' }
    const f = buildPlayerFrame({
      settings: DEFAULT_PLAYER_SETTINGS,
      activeMapId: null,
      maps: [],
      pins: [],
      mapStates: {},
      dmViews: {},
      handouts: [],
      encounters: [],
      party: [],
      campaign: null,
      rolls: [roll as never]
    })
    expect(f.rolls).toEqual([{ id: 'r1', who: 'Brindle', label: 'Attack', detail: '1d20 (14) + 5', total: 19, critical: null }])
  })

  it('takes MP4 and WebM clips by their first bytes', () => {
    const mp4 = Buffer.concat([Buffer.from([0, 0, 0, 0x20]), Buffer.from('ftypisom'), Buffer.alloc(20)])
    const mov = Buffer.concat([Buffer.from([0, 0, 0, 0x14]), Buffer.from('ftypqt  '), Buffer.alloc(20)])
    const webm = Buffer.concat([Buffer.from([0x1a, 0x45, 0xdf, 0xa3, 0x9f, 0x42, 0x82, 0x84]), Buffer.from('webm'), Buffer.alloc(20)])
    const mkv = Buffer.concat([Buffer.from([0x1a, 0x45, 0xdf, 0xa3, 0x9f, 0x42, 0x82, 0x88]), Buffer.from('matroska'), Buffer.alloc(20)])
    expect(detectVideoFormat(mp4)).toBe('mp4')
    expect(detectVideoFormat(webm)).toBe('webm')
    expect(detectVideoFormat(mov)).toBeNull()
    expect(detectVideoFormat(mkv)).toBeNull()
    expect(detectVideoFormat(Buffer.from('<html><script>'))).toBeNull()
  })
})
