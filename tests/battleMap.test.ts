import Database from 'better-sqlite3'
import { drizzle } from 'drizzle-orm/better-sqlite3'
import { afterEach, describe, expect, it } from 'vitest'
import type { WorldDb } from '../src/main/db/client'
import { runMigrations } from '../src/main/db/migrate'
import * as repo from '../src/main/db/repo'
import * as schema from '../src/main/db/schema'
import * as timeline from '../src/main/db/timeline'
import { buildCampaignPackage, importCampaignPackage } from '../src/main/services/campaignPackage'
import type { CharacterRecord, Combatant, CreatureRecord, EncounterRecord, MapRecord, MapStateRecord } from '../src/shared/domain'
import { blankCombatant } from '../src/renderer/lib/encounter'
import {
  areaFromDrag,
  areaGeometry,
  areaLabel,
  battleEncounter,
  hexCentreAt,
  runningEncounter,
  setOutPositions,
  sizeSquares,
  snapToken,
  squarePx,
  tokenSquares,
  visionReveals,
  withTokensSetOut,
  type BattleArea
} from '../src/renderer/lib/battleMap'
import { isFogged } from '../src/renderer/lib/fog'
import { buildPlayerFrame, DEFAULT_PLAYER_SETTINGS, type FrameInputs } from '../src/renderer/lib/playerFrame'

const map = {
  id: 'm1', name: 'Crypt', imagePath: 'maps/c.png', width: 1000, height: 800, layer: null,
  gridType: 'square', gridVisible: true, gridSize: 50, gridOffsetX: 0, gridOffsetY: 0, gridColor: '#fff', gridOpacity: 0.3,
  distancePerCell: 5, distanceUnit: 'ft'
} as unknown as MapRecord
const hexMap = { ...map, id: 'h1', gridType: 'hex' } as MapRecord

describe('token sizes', () => {
  it('reads creature sizes as squares', () => {
    expect(sizeSquares('Tiny')).toBe(0.5)
    expect(sizeSquares('Medium or Small')).toBe(1)
    expect(sizeSquares('Large')).toBe(2)
    expect(sizeSquares('huge')).toBe(3)
    expect(sizeSquares('Gargantuan')).toBe(4)
    expect(sizeSquares('Colossal')).toBe(6)
    expect(sizeSquares('')).toBe(1)
    const ogre = blankCombatant({ name: 'Ogre', kind: 'creature' })
    expect(tokenSquares(ogre, { size: 'Large' })).toBe(2)
    expect(tokenSquares({ ...ogre, token: { mapId: 'm1', x: 0, y: 0, squares: 3 } }, { size: 'Large' })).toBe(3)
    expect(tokenSquares(blankCombatant({ name: 'Mira', kind: 'pc' }), { size: 'Large' })).toBe(1)
  })

  it('a square is 5 ft of the map scale, or a cell on maps without a battle scale', () => {
    expect(squarePx(map)).toBe(50)
    expect(squarePx({ ...map, distancePerCell: 10 })).toBe(25)
    expect(squarePx({ ...map, distancePerCell: 1, distanceUnit: 'mi' })).toBe(50)
  })
})

describe('snapping', () => {
  it('odd footprints sit on cell centres, even ones on grid corners', () => {
    expect(snapToken(map, 1, { x: 61, y: 140 })).toEqual({ x: 75, y: 125 })
    expect(snapToken(map, 2, { x: 61, y: 140 })).toEqual({ x: 50, y: 150 })
    expect(snapToken(map, 3, { x: 61, y: 140 })).toEqual({ x: 75, y: 125 })
    expect(snapToken({ ...map, gridOffsetX: 10 }, 1, { x: 61, y: 140 })).toEqual({ x: 85, y: 125 })
    expect(snapToken({ ...map, gridType: 'none' }, 1, { x: 61, y: 140 })).toEqual({ x: 61, y: 140 })
  })

  it('hex tokens snap to the nearest hex centre', () => {
    const c = hexCentreAt(hexMap, { x: 52, y: 3 })
    expect(c).toEqual({ x: 50, y: 0 })
    const r = 50 / Math.sqrt(3)
    const next = snapToken(hexMap, 1, { x: 30, y: 1.5 * r - 2 })
    expect(next.x).toBeCloseTo(25)
    expect(next.y).toBeCloseTo(1.5 * r)
  })
})

describe('setting tokens out', () => {
  it('puts the party near the party token and enemies further in, without overlaps', () => {
    const pos = setOutPositions(
      map,
      [
        { id: 'pc1', side: 'party', squares: 1 },
        { id: 'pc2', side: 'party', squares: 1 },
        { id: 'ogre', side: 'enemy', squares: 2 },
        { id: 'gob', side: 'enemy', squares: 1 }
      ],
      { x: 100, y: 400 },
      [{ x: 125, y: 425, squares: 1 }]
    )
    expect(pos.size).toBe(4)
    const all = [...pos.values(), { x: 125, y: 425 }]
    const pc1 = pos.get('pc1')!
    expect(Math.hypot(pc1.x - 100, pc1.y - 400)).toBeLessThan(60)
    // Enemies sit towards the middle of the map, about six squares away.
    const ogre = pos.get('ogre')!
    expect(ogre.x).toBeGreaterThan(300)
    // On the grid: a Large token on a corner, the others on cell centres.
    expect(ogre.x % 50).toBe(0)
    expect(pc1.x % 50).toBe(25)
    for (let i = 0; i < all.length; i++)
      for (let j = i + 1; j < all.length; j++) expect(Math.max(Math.abs(all[i]!.x - all[j]!.x), Math.abs(all[i]!.y - all[j]!.y))).toBeGreaterThanOrEqual(50)
    // Inside the map.
    for (const p of pos.values()) expect(p.x > 0 && p.x < 1000 && p.y > 0 && p.y < 800).toBe(true)
  })

  it('sets out only the combatants not yet on this map', () => {
    const a = { ...blankCombatant({ name: 'Mira', kind: 'pc' }), id: 'a', token: { mapId: 'm1', x: 75, y: 75 } }
    const b = { ...blankCombatant({ name: 'Goblin 1', kind: 'creature' }), id: 'b', token: { mapId: 'old', x: 5, y: 5, hidden: true } }
    const c = { ...blankCombatant({ name: 'Goblin 2', kind: 'creature' }), id: 'c' }
    const r = withTokensSetOut(map, [a, b, c], { x: 80, y: 80 }, () => null)
    expect(r.placed).toBe(2)
    expect(r.combatants[0]!.token).toEqual(a.token)
    expect(r.combatants[1]!.token).toMatchObject({ mapId: 'm1', hidden: true })
    expect(r.combatants[2]!.token?.mapId).toBe('m1')
    // The party token's square stays free.
    const pc = { ...blankCombatant({ name: 'Mira', kind: 'pc' }), id: 'p' }
    const around = withTokensSetOut(map, [pc], { x: 140, y: 280 }, () => null, undefined, [{ x: 140, y: 280 }])
    const t = around.combatants[0]!.token!
    expect(Math.max(Math.abs(t.x - 140), Math.abs(t.y - 280))).toBeGreaterThanOrEqual(50)
    expect(Math.hypot(t.x - 140, t.y - 280)).toBeLessThan(80)
  })
})

describe('areas and vision', () => {
  const area = (over: Partial<BattleArea>): BattleArea => ({
    id: 'x', mapId: 'm1', shape: 'circle', x: 100, y: 100, angle: 0, sizeFt: 20, widthFt: 5, color: '#f00', label: '', shown: true, ...over
  })

  it('draws circles, cones, lines and cubes in map pixels', () => {
    expect(areaGeometry(area({}), map)).toEqual({ kind: 'circle', x: 100, y: 100, radius: 200 })
    const cone = areaGeometry(area({ shape: 'cone', sizeFt: 15 }), map)
    expect(cone.kind === 'poly' && cone.points.map((n) => Math.round(n))).toEqual([100, 100, 250, 175, 250, 25])
    const line = areaGeometry(area({ shape: 'line', sizeFt: 30, angle: Math.PI / 2 }), map)
    expect(line.kind === 'poly' && line.points.map((n) => Math.round(n))).toEqual([75, 100, 75, 400, 125, 400, 125, 100])
    const cube = areaGeometry(area({ shape: 'cube', sizeFt: 10 }), map)
    expect(cube.kind === 'poly' && cube.points.map((n) => Math.round(n))).toEqual([100, 150, 200, 150, 200, 50, 100, 50])
    expect(areaLabel(area({}))).toBe('20-ft radius')
    expect(areaLabel(area({ shape: 'line', sizeFt: 60, widthFt: 10 }))).toBe('60-ft line, 10 ft wide')
    expect(areaLabel(area({ label: 'Web' }))).toBe('Web')
    expect(areaFromDrag(map, { x: 0, y: 0 }, { x: 0, y: 160 })).toEqual({ angle: Math.PI / 2, sizeFt: 15 })
    expect(areaFromDrag(map, { x: 0, y: 0 }, { x: 3, y: 0 }).sizeFt).toBe(5)
  })

  it('vision reveals circles of the radius in feet', () => {
    const v = visionReveals(map, [{ x: 100, y: 100 }], 30)
    expect(v).toEqual([{ mode: 'reveal', type: 'stroke', points: [100, 100], radius: 300 }])
    expect(isFogged(v, { x: 350, y: 100 })).toBe(false)
    expect(isFogged(v, { x: 450, y: 100 })).toBe(true)
    expect(visionReveals(map, [{ x: 1, y: 1 }], 0)).toEqual([])
  })
})

/* ----------------------------- the player frame ----------------------------- */

const state: MapStateRecord = {
  mapId: 'm1', campaignId: 'c1', fogEnabled: true,
  fog: [{ mode: 'reveal', type: 'rect', points: [0, 0, 500, 800] }],
  partyX: 100, partyY: 100, doors: {}, lights: {}, updatedAt: 0
}
const pc = { id: 'pc1', name: 'Mira', hpCurrent: 7, hpMax: 20, hpTemp: 0, portraitPath: 'tokens/mira.png', notes: 'PC SECRET' } as unknown as CharacterRecord
const creature = { id: 'cr1', name: 'Ghoul', portraitPath: 'tokens/ghoul.png', stats: { size: 'Large' }, notes: 'CREATURE SECRET' } as unknown as CreatureRecord
const tok = (x: number, y: number, extra: object = {}) => ({ token: { mapId: 'm1', x, y, ...extra } })
const combatants: Combatant[] = [
  { ...blankCombatant({ name: 'PC', kind: 'pc' }), id: 'a', refId: 'pc1', initiative: 18, ...tok(125, 125) },
  { ...blankCombatant({ name: 'Ghoul 1', kind: 'creature' }), id: 'b', refId: 'cr1', initiative: 15, hpMax: 40, hpCurrent: 15, notes: 'ROW SECRET', playerLabel: 'Pale thing', conditions: [{ name: 'Prone', rounds: 1 }], ...tok(300, 300) },
  { ...blankCombatant({ name: 'Ghoul 2', kind: 'creature' }), id: 'c', refId: 'cr1', initiative: 12, hidden: true, ...tok(325, 325) },
  { ...blankCombatant({ name: 'Lurker', kind: 'creature' }), id: 'd', initiative: 10, ...tok(350, 350, { hidden: true }) },
  { ...blankCombatant({ name: 'Far ghoul', kind: 'creature' }), id: 'e', initiative: 8, ...tok(800, 300) },
  { ...blankCombatant({ name: 'Ghoul 3', kind: 'creature' }), id: 'f', refId: 'cr1', initiative: 5, defeated: true, hpCurrent: 0, ...tok(275, 225, { portrait: true }) },
  { ...blankCombatant({ name: 'Elsewhere', kind: 'creature' }), id: 'g', initiative: 4, token: { mapId: 'm2', x: 10, y: 10 } }
]
const enc = { id: 'e1', name: 'Crypt fight', status: 'running', round: 2, turnId: 'b', combatants } as unknown as EncounterRecord

function inputs(over: Partial<FrameInputs> = {}): FrameInputs {
  return {
    settings: DEFAULT_PLAYER_SETTINGS, activeMapId: 'm1', maps: [map], pins: [],
    mapStates: { m1: state }, dmViews: {}, handouts: [], encounters: [enc], party: [pc], creatures: [creature], campaign: null, ...over
  }
}

describe('battle map on the player frame', () => {
  it('shows only tokens players may see, with labels instead of names and no DM data', () => {
    const f = buildPlayerFrame(inputs())
    if (f.scene.kind !== 'map') throw new Error('map scene expected')
    expect(f.scene.combat.map((t) => t.id)).toEqual(['a', 'b', 'f'])
    const [mira, ghoul, dead] = f.scene.combat
    expect(mira).toMatchObject({ label: 'Mira', side: 'party', portraitPath: 'tokens/mira.png', health: 'bloodied', size: 50, current: false })
    expect(ghoul).toMatchObject({ label: 'Pale thing', side: 'enemy', portraitPath: null, health: 'bloodied', conditions: ['Prone'], size: 100, current: true })
    expect(dead).toMatchObject({ defeated: true, health: 'down', portraitPath: 'tokens/ghoul.png' })
    const json = JSON.stringify(f)
    for (const secret of ['SECRET', 'Ghoul 1', 'Ghoul 2', 'hpMax', '"ac"', '"stats"', 'notes']) expect(json).not.toContain(secret)
    // A hidden token, one under the fog or on another map stays off the map (the combatant may still be in initiative).
    const onMap = JSON.stringify(f.scene.combat)
    for (const name of ['Lurker', 'Far ghoul', 'Elsewhere']) expect(onMap).not.toContain(name)
    // The initiative strip uses the player label too.
    expect(f.initiative?.combatants.map((c) => c.name)).toEqual(['Mira', 'Pale thing', 'Lurker', 'Far ghoul', 'Ghoul 3', 'Elsewhere'])
    expect(f.initiative).toMatchObject({ at: 'side', large: false })
  })

  it('a PC token shows under the fog; tokens are off when the setting is', () => {
    const fogged = inputs({ encounters: [{ ...enc, combatants: [{ ...combatants[0]!, token: { mapId: 'm1', x: 900, y: 700 } }] }] })
    const f = buildPlayerFrame(fogged)
    expect(f.scene.kind === 'map' && f.scene.combat.map((t) => t.id)).toEqual(['a'])
    const off = buildPlayerFrame(inputs({ settings: { ...DEFAULT_PLAYER_SETTINGS, showTokens: false } }))
    expect(off.scene.kind === 'map' && off.scene.combat).toEqual([])
    // Only a running fight reaches the players.
    const planned = buildPlayerFrame(inputs({ encounters: [{ ...enc, status: 'planned' }] }))
    expect(planned.scene.kind === 'map' && planned.scene.combat).toEqual([])
  })

  it('vision reveals fog around the party, so tokens there show', () => {
    const near = { ...combatants[4]!, token: { mapId: 'm1', x: 700, y: 120 } }
    const withPc = [{ ...combatants[0]!, token: { mapId: 'm1', x: 650, y: 100 } }, near]
    const base = inputs({ encounters: [{ ...enc, combatants: withPc, turnId: null }] })
    expect((buildPlayerFrame(base).scene as { combat: unknown[] }).combat).toHaveLength(1)
    const seen = buildPlayerFrame({ ...base, settings: { ...DEFAULT_PLAYER_SETTINGS, visionFt: 30 } })
    if (seen.scene.kind !== 'map') throw new Error('map scene expected')
    expect(seen.scene.combat.map((t) => t.id)).toEqual(['a', 'e'])
    // The party token and the PC token both see.
    expect(seen.scene.fog.shapes.slice(-2)).toEqual([
      { mode: 'reveal', type: 'stroke', points: [100, 100], radius: 300 },
      { mode: 'reveal', type: 'stroke', points: [650, 100], radius: 300 }
    ])
  })

  it('pans to the active token only when players can see it', () => {
    const follow = { ...DEFAULT_PLAYER_SETTINGS, followTurn: true, followSquares: 16 }
    const f = buildPlayerFrame(inputs({ settings: follow }))
    expect(f.scene.kind === 'map' && f.scene.view).toEqual({ x: 300 - 400, y: 300 - 225, width: 800, height: 450 })
    const hiddenTurn = buildPlayerFrame(inputs({ settings: follow, encounters: [{ ...enc, turnId: 'c' }] }))
    expect(hiddenTurn.scene.kind === 'map' && hiddenTurn.scene.view).toBeNull()
    expect(hiddenTurn.initiative?.combatants.some((c) => c.current)).toBe(false)
    // With "Match my zoom and pan" the DM's zoom is kept.
    const dm = buildPlayerFrame(inputs({ settings: { ...follow, followView: true }, dmViews: { m1: { x: 0, y: 0, width: 200, height: 100 } } }))
    expect(dm.scene.kind === 'map' && dm.scene.view).toEqual({ x: 200, y: 250, width: 200, height: 100 })
  })

  it('areas and the ruler reach players only when shown, on their map', () => {
    const areas: BattleArea[] = [
      { id: 'a1', mapId: 'm1', shape: 'circle', x: 100, y: 100, angle: 0, sizeFt: 20, widthFt: 5, color: '#f00', label: '', shown: true },
      { id: 'a2', mapId: 'm1', shape: 'cone', x: 100, y: 100, angle: 0, sizeFt: 15, widthFt: 5, color: '#f00', label: 'Secret plan', shown: false },
      { id: 'a3', mapId: 'm2', shape: 'cube', x: 100, y: 100, angle: 0, sizeFt: 10, widthFt: 5, color: '#f00', label: '', shown: true }
    ]
    const f = buildPlayerFrame(inputs({ areas, measure: { mapId: 'm1', points: [0, 0, 100, 0], label: '10 ft' } }))
    if (f.scene.kind !== 'map') throw new Error('map scene expected')
    expect(f.scene.areas).toEqual([{ kind: 'circle', x: 100, y: 100, radius: 200, id: 'a1', color: '#f00', label: '20-ft radius', labelX: 100, labelY: 100 }])
    expect(f.scene.measure).toEqual({ points: [0, 0, 100, 0], label: '10 ft' })
    expect(JSON.stringify(f)).not.toContain('Secret plan')
    const other = buildPlayerFrame(inputs({ measure: { mapId: 'm2', points: [0, 0, 100, 0], label: '10 ft' } }))
    expect(other.scene.kind === 'map' && other.scene.measure).toBeNull()
  })

  it('the DM map shows the running fight, or the chosen planned one', () => {
    const planned = { ...enc, id: 'p', status: 'planned' } as EncounterRecord
    const done = { ...enc, id: 'd', status: 'finished' } as EncounterRecord
    expect(battleEncounter([planned, enc], 'p')?.id).toBe('e1')
    expect(battleEncounter([planned], 'p')?.id).toBe('p')
    expect(battleEncounter([done], 'd')).toBeUndefined()
    const second = { ...enc, id: 'e2' } as EncounterRecord
    expect(runningEncounter([enc, second], 'e2')?.id).toBe('e2')
    expect(runningEncounter([enc, second], null)?.id).toBe('e1')
  })
})

/* ----------------------- tokens in snapshots and files ----------------------- */

const opened: Database.Database[] = []
afterEach(() => {
  for (const s of opened.splice(0)) s.close()
})

function world(): WorldDb {
  const sqlite = new Database(':memory:')
  sqlite.pragma('foreign_keys = ON')
  runMigrations(sqlite)
  opened.push(sqlite)
  const db = drizzle(sqlite, { schema })
  repo.ensureWorldRow(db, 'Brindle')
  return db
}

const mapInput = (name: string) => ({
  name, parentMapId: null, kind: 'image' as const, imagePath: 'maps/x.png', width: 1000, height: 800, gridType: 'square' as const,
  gridVisible: true, gridSize: 50, gridOffsetX: 0, gridOffsetY: 0, gridColor: '#fff', gridOpacity: 0.2, distancePerCell: 5, distanceUnit: 'ft', vtt: null
})

describe('battle map tokens are saved with the fight', () => {
  it('reverts and exports with the encounter; tokens on deleted maps come off', () => {
    const db = world()
    const campaign = repo.createCampaign(db, { name: 'Hilltop' })
    const cave = repo.insertMap(db, mapInput('Cave'))
    const ford = repo.insertMap(db, mapInput('Mill Ford'))
    repo.insertMap(db, mapInput('Unused'))
    const enc = repo.createEncounter(db, campaign.id, { name: 'Ambush' })
    const placed: Combatant[] = [
      { ...blankCombatant({ name: 'Wolf 1', kind: 'creature' }), id: 'w1', playerLabel: 'Wolf', token: { mapId: cave.id, x: 75, y: 75, hidden: true } },
      { ...blankCombatant({ name: 'Wolf 2', kind: 'creature' }), id: 'w2', token: { mapId: ford.id, x: 125, y: 75 } }
    ]
    repo.updateEncounter(db, enc.id, { combatants: placed })
    repo.updateCampaign(db, campaign.id, { gameTime: 600 })
    timeline.recordCheckpoint(db, campaign.id, 600)
    const save = timeline.saveCampaign(db, campaign.id, 'Set out')

    // The tokens' maps go into a campaign file, the unused map stays out.
    const pkg = buildCampaignPackage(db, '/nowhere', campaign.id)
    expect(pkg.world.maps.map((m) => m.name).sort()).toEqual(['Cave', 'Mill Ford'])
    const copy = importCampaignPackage(db, '/nowhere', pkg)
    const [copied] = repo.listEncounters(db, copy.id)
    expect(copied!.combatants.map((c) => c.token)).toEqual(placed.map((c) => c.token))
    expect(copied!.combatants[0]!.playerLabel).toBe('Wolf')

    // Moving a token and reverting puts it back; a deleted map takes its tokens off on restore.
    repo.updateEncounter(db, enc.id, { combatants: placed.map((c) => ({ ...c, token: { ...c.token!, x: 500 } })) })
    timeline.revertCampaign(db, campaign.id, 600, null)
    expect(repo.listEncounters(db, campaign.id)[0]!.combatants.map((c) => c.token?.x)).toEqual([75, 125])
    repo.deleteMap(db, ford.id)
    timeline.restoreSave(db, campaign.id, save.id, null)
    const after = repo.listEncounters(db, campaign.id)[0]!.combatants
    expect(after[0]!.token).toEqual({ mapId: cave.id, x: 75, y: 75, hidden: true })
    expect(after[1]!.token).toBeNull()
  })
})
