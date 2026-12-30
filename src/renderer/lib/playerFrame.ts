/**
 * Builds the player-safe frame sent to the Player View window. Pure: everything DM-only
 * (hidden pins, fogged pins, hidden combatants, exact monster HP, notes) is filtered here.
 */
import type {
  TrackerRecord,
  CampaignInfo,
  Combatant,
  FogShape,
  CharacterRecord,
  CreatureRecord,
  EncounterRecord,
  HandoutRecord,
  KnowledgeRecord,
  MapLayer,
  MapRecord,
  MapStateRecord,
  PinRecord,
  QuestRecord,
  QuestStatus,
  WikiPageRecord,
  WikiType
} from '@shared/domain'
import { formatDate, harptos, minutesToDate, normalizeCalendar, partOfDay, formatTime } from '@shared/calendar'
import {
  BLANK_FRAME,
  healthOf,
  type PlayerArea,
  type PlayerBattleToken,
  type PlayerBoardScene,
  type PlayerCombatant,
  type PlayerFrame,
  type PlayerInitiative,
  type PlayerKnownEntry,
  type PlayerMapScene,
  type PlayerPartyMember,
  type PlayerQuest,
  type PlayerRoll,
  type PlayerScene
} from '@shared/playerView'
import { isFogged } from './fog'
import { mediaOf, PLAYING, type MediaClock } from './mapMedia'
import { sortByInitiative } from './encounter'
import { pinShownAt } from './mapLayers'
import { buildingFloors, floorLabel, partyFloorId } from '@shared/floors'
import { areaGeometry, areaLabel, runningEncounter, sideOf, tokenPx, tokenSquares, tokensOn, visionReveals, type BattleArea } from './battleMap'
import { pxPerFoot } from '@shared/tracker'
import { cachedSightScene, characterDarkFt, circleSight, inSight, partySight, sightFog, usesSight, type Eye, type SightRings } from './vision'
import type { Vec } from './mapMath'

export type PlayerSceneMode = 'map' | 'board' | 'handout' | 'blank'

/** Sections of the quest board. */
export interface BoardSettings {
  quests: boolean
  /** Completed and failed quests too. */
  finished: boolean
  places: boolean
  people: boolean
  lore: boolean
}

export interface PlayerViewSettings {
  mode: PlayerSceneMode
  /** Map shown in map mode; null = follow the DM's active map. */
  mapId: string | null
  /** Frame the DM's current zoom/pan instead of the whole map. */
  followView: boolean
  showPinLabels: boolean
  showInitiative: boolean
  showClock: boolean
  /** Party HP and conditions bar along the bottom. */
  showParty: boolean
  board: BoardSettings
  handoutId: string | null
  blankMessage: string
  /** Tokens of the running encounter on the map. */
  showTokens: boolean
  /** Where the initiative strip sits: beside the scene or along the bottom. */
  initiativeAt: 'side' | 'bottom'
  /** Bigger initiative strip for a TV across the room. */
  initiativeLarge: boolean
  /** Pan to whoever's turn it is (to their token, when players can see it). */
  followTurn: boolean
  /** Squares across the screen while panning to the active token (without "Match my zoom and pan"). */
  followSquares: number
  /** Fog cut away within this many feet of the party's tokens; null = off. */
  visionFt: number | null
  /** What the party saw stays revealed: the DM map adds it to the fog as tokens move on. */
  visionKeep: boolean
  /**
   * Phase 26: `sight` = what they can see (walls, closed doors and darkness stop it; `visionFt` on
   * maps with no walls in daylight); `radius` (or missing) = within `visionFt` of each eye.
   */
  visionMode?: 'radius' | 'sight'
  /** The party's light in the dark, in feet (bright plus dim); 0 or missing = none. */
  partyLightFt?: number
  /** Explored areas the party can't see right now are darkened on the table's screen. */
  dimUnseen?: boolean
  /** Creatures (battle tokens that aren't PCs, and tracker tokens) show only where the party sees now. */
  hideUnseen?: boolean
  /** Phase 24: name the floor of a building on the Player View ("Cellar"). */
  showFloorName?: boolean
  /** Phase 25: video maps and animated GIFs move on the table's screen (off = their still frame). */
  animateMaps?: boolean
}

export const DEFAULT_BOARD: BoardSettings = { quests: true, finished: false, places: true, people: true, lore: true }

export const DEFAULT_PLAYER_SETTINGS: PlayerViewSettings = {
  mode: 'map',
  mapId: null,
  followView: false,
  showPinLabels: true,
  showInitiative: true,
  showClock: true,
  showParty: true,
  board: DEFAULT_BOARD,
  handoutId: null,
  blankMessage: '',
  showTokens: true,
  initiativeAt: 'side',
  initiativeLarge: false,
  followTurn: false,
  followSquares: 16,
  visionFt: null,
  visionKeep: false,
  visionMode: 'radius',
  partyLightFt: 0,
  dimUnseen: false,
  hideUnseen: true,
  showFloorName: false,
  animateMaps: true
}

export interface ViewRect {
  x: number
  y: number
  width: number
  height: number
  /** Map layer the DM's zoom shows (markers of other layers stay off the Player View while it follows the DM). */
  layer?: MapLayer | null
}

export interface FrameInputs {
  settings: PlayerViewSettings
  activeMapId: string | null
  maps: MapRecord[]
  /** Pins loaded for the active map (the map store only holds the active map's pins). */
  pins: PinRecord[]
  mapStates: Record<string, MapStateRecord>
  dmViews: Record<string, ViewRect>
  handouts: HandoutRecord[]
  encounters: EncounterRecord[]
  party: CharacterRecord[]
  campaign: CampaignInfo | null
  /** NPC & monster tracker tokens of the campaign (all maps). */
  trackers?: TrackerRecord[]
  /** Quests of the campaign; only those shared with the players reach the board. */
  quests?: QuestRecord[]
  /** What the party knows (wiki pages and NPCs). */
  knowledge?: KnowledgeRecord[]
  wiki?: WikiPageRecord[]
  creatures?: CreatureRecord[]
  /** The death saves house rule keeps death saving throws secret: they stay off the party bar. */
  hideDeathSaves?: boolean
  /** The encounter chosen on the Combat page (its tokens show while it runs). */
  selectedEncounterId?: string | null
  /** Spell areas the DM put on maps; only those marked shown reach the players. */
  areas?: BattleArea[]
  /** The ruler the DM shares with the players. */
  measure?: { mapId: string; points: number[]; label: string } | null
  /** Players' latest rolls (rolled in the DM's app) for the roll feed. */
  rolls?: PlayerRoll[]
  /** Phase 25: each moving map's loop clock (a pause by the DM); missing = playing from the shared epoch. */
  mediaClocks?: Record<string, MediaClock>
}

/**
 * The running encounter's tokens on this map that players may see: never a hidden combatant
 * or a hidden token, and never one under the fog (a PC's own token shows, like the party
 * token). Players get the player label, a health word, conditions and a ring on whoever's turn
 * it is; the portrait only for PCs and creatures the DM shows. No HP, AC, stats or notes.
 */
export function battleTokens(
  inp: Pick<FrameInputs, 'encounters' | 'party' | 'creatures' | 'selectedEncounterId'>,
  map: MapRecord,
  fog: FogShape[] | null,
  /** Phase 26: with *Hide creatures out of sight*, whether the party sees a point right now. */
  seen?: ((p: Vec) => boolean) | null
): PlayerBattleToken[] {
  const enc = runningEncounter(inp.encounters, inp.selectedEncounterId)
  if (!enc) return []
  const creatures = new Map((inp.creatures ?? []).map((c) => [c.id, c]))
  const out: PlayerBattleToken[] = []
  for (const c of tokensOn(enc, map.id)) {
    if (c.hidden || c.token.hidden) continue
    if (c.kind !== 'pc' && fog && isFogged(fog, c.token)) continue
    if (c.kind !== 'pc' && seen && !seen(c.token)) continue
    const pc = c.kind === 'pc' ? inp.party.find((p) => p.id === c.refId) : undefined
    const creature = c.kind === 'creature' && c.refId ? creatures.get(c.refId) : undefined
    const cur = pc ? pc.hpCurrent : c.hpCurrent
    const max = pc ? pc.hpMax : c.hpMax
    out.push({
      id: c.id,
      x: c.token.x,
      y: c.token.y,
      size: tokenPx(map, tokenSquares(c, creature?.stats ?? c.stats)),
      label: pc?.name ?? playerName(c),
      side: sideOf(c),
      portraitPath: pc ? (pc.portraitPath ?? null) : c.token.portrait ? (creature?.portraitPath ?? null) : null,
      health: c.defeated ? 'down' : healthOf(cur, max),
      conditions: c.conditions.map((k) => k.name),
      defeated: c.defeated,
      current: c.id === enc.turnId
    })
  }
  return out
}

/** What players call a combatant: its player label, else its name. */
export const playerName = (c: Pick<Combatant, 'name' | 'playerLabel'>): string => c.playerLabel?.trim() || c.name

/** Where the party is on a map: the party token and the PCs' tokens players can see (vision comes from these). */
export function partyEyes(inp: Pick<FrameInputs, 'encounters' | 'mapStates' | 'selectedEncounterId'>, mapId: string): { x: number; y: number }[] {
  const pts: { x: number; y: number }[] = []
  const st = inp.mapStates[mapId]
  if (st && st.partyX !== null && st.partyY !== null) pts.push({ x: st.partyX, y: st.partyY })
  for (const c of tokensOn(runningEncounter(inp.encounters, inp.selectedEncounterId), mapId)) {
    if (c.kind === 'pc' && !c.hidden && !c.token.hidden) pts.push({ x: c.token.x, y: c.token.y })
  }
  return pts
}

function playerAreas(inp: FrameInputs, map: MapRecord): PlayerArea[] {
  return (inp.areas ?? [])
    .filter((a) => a.mapId === map.id && a.shown)
    .map((a) => ({ ...areaGeometry(a, map), id: a.id, color: a.color, label: areaLabel(a), labelX: a.x, labelY: a.y }))
}

/** What partyVision needs. */
export type VisionInputs = Pick<FrameInputs, 'settings' | 'encounters' | 'mapStates' | 'selectedEncounterId' | 'party' | 'wiki' | 'campaign'>

/**
 * Phase 26: the party's eyes on a map with how far each sees in the dark: a PC token as far as its
 * own range (`token.sightFt`), else the greater of its darkvision and the party's light; the party
 * token as far as the best darkvision in the party or the party's light.
 */
export function visionEyes(inp: Omit<VisionInputs, 'campaign'>, mapId: string): Eye[] {
  const light = Math.max(0, inp.settings.partyLightFt ?? 0)
  const dark = new Map(inp.party.map((pc) => [pc.id, characterDarkFt(pc, inp.wiki)]))
  const best = Math.max(0, ...dark.values())
  const out: Eye[] = []
  const st = inp.mapStates[mapId]
  if (st && st.partyX !== null && st.partyY !== null) out.push({ x: st.partyX, y: st.partyY, darkFt: Math.max(best, light) })
  for (const c of tokensOn(runningEncounter(inp.encounters, inp.selectedEncounterId), mapId)) {
    if (c.kind !== 'pc' || c.hidden || c.token.hidden) continue
    const own = c.token.sightFt
    const darkFt = own != null && Number.isFinite(own) && own >= 0 ? own : Math.max((c.refId && dark.get(c.refId)) || 0, light)
    out.push({ x: c.token.x, y: c.token.y, darkFt })
  }
  return out
}

/** What the party sees on a map, for the fog, the DM's outline, dimming and hiding creatures. */
export interface PartyVision {
  /** Fog edits after the DM's own: circles (by distance) or the sight area. */
  reveals: FogShape[]
  /** Sight rings when worked out by walls and light; null in distance mode. */
  sight: SightRings | null
  /** Does the party see this point right now? */
  sees: (p: Vec) => boolean
  /** The rings players' screens dim outside (worked out on demand: distance mode makes circles). */
  rings: () => SightRings
}

/**
 * The party's vision on a map, or null when it is off (no fog, vision off, or no one of the party on the map). In *What they can
 * see* mode, walls, closed doors and darkness stop sight; a map with no walls in daylight falls back
 * to the distance, so it is never revealed whole.
 */
export function partyVision(inp: VisionInputs, map: MapRecord): PartyVision | null {
  const state = inp.mapStates[map.id]
  const s = inp.settings
  if (!state?.fogEnabled || s.visionFt == null) return null
  const eyes = visionEyes(inp, map.id)
  // No one of the party on this map: the DM's own fog edits are all there is.
  if (eyes.length === 0) return null
  const time = inp.campaign?.gameTime ?? null
  if (s.visionMode === 'sight' && usesSight(map, time)) {
    const rings = partySight(eyes, cachedSightScene(map, state.doors, state.lights, time))
    const fog = sightFog(rings)
    return { reveals: fog ? [fog] : [], sight: rings, sees: (p) => inSight(rings, p), rings: () => rings }
  }
  const feet = s.visionFt
  const r = feet * pxPerFoot(map)
  return {
    reveals: visionReveals(map, eyes, feet),
    sight: null,
    sees: (p) => eyes.some((e) => Math.hypot(e.x - p.x, e.y - p.y) <= r),
    rings: () => circleSight(eyes, r)
  }
}

/** A map's fog as players see it: the DM's edits, then the party's vision cut away (null = fog off). */
function playerFog(inp: FrameInputs, map: MapRecord, vision = partyVision(inp, map)): FogShape[] | null {
  const state = inp.mapStates[map.id]
  if (!state?.fogEnabled) return null
  // Vision goes after the DM's own edits, so it always shows what they see.
  return [...state.fog, ...(vision?.reveals ?? [])]
}

/** With *Hide creatures out of sight* on and vision on: whether the party sees a point now. */
function seenTest(inp: FrameInputs, vision: PartyVision | null): ((p: Vec) => boolean) | null {
  return vision && inp.settings.hideUnseen !== false ? vision.sees : null
}

/**
 * The map the Player View shows: the chosen one, else the DM's. Phase 24: in a building, while
 * following turns it goes to the floor of the active combatant's token when players can see that
 * token there; a view pinned to one of the building's floors shows the floor the party is on.
 */
export function playerMapId(inp: FrameInputs): string | null {
  const base = inp.settings.mapId ?? inp.activeMapId
  if (!base) return null
  const floors = buildingFloors(inp.maps, base)
  if (floors.length === 0) return base
  const s = inp.settings
  if (s.followTurn && s.showTokens) {
    const enc = runningEncounter(inp.encounters, inp.selectedEncounterId)
    const cur = enc?.combatants.find((c) => c.id === enc.turnId)
    const floor = cur?.token ? floors.find((f) => f.id === cur.token!.mapId) : undefined
    // Only when the token shows there: a monster's floor under the fog stays unknown.
    const vision = floor ? partyVision(inp, floor) : null
    if (floor && battleTokens(inp, floor, playerFog(inp, floor, vision), seenTest(inp, vision)).some((t) => t.current)) return floor.id
  }
  if (s.mapId) return partyFloorId(floors, inp.mapStates) ?? base
  return base
}

function mapScene(inp: FrameInputs): PlayerScene {
  const mapId = playerMapId(inp)
  const map = inp.maps.find((m) => m.id === mapId)
  if (!map) return { kind: 'blank', message: inp.settings.blankMessage }
  const state = inp.mapStates[map.id]
  const s = inp.settings
  const vision = partyVision(inp, map)
  const fogShapes = playerFog(inp, map, vision)
  const fogOn = fogShapes !== null
  const fog = fogShapes ?? []
  const seen = seenTest(inp, vision)
  const dmView = inp.dmViews[map.id]
  const combat = s.showTokens ? battleTokens(inp, map, fogOn ? fog : null, seen) : []
  let view: ViewRect | null = s.followView ? (dmView ?? null) : null
  const turn = s.followTurn ? combat.find((t) => t.current) : undefined
  if (turn) {
    // Pan to the active token: the DM's zoom while following it, else a fixed number of squares across.
    const width = view?.width ?? Math.max(1, s.followSquares) * tokenPx(map, 1)
    const height = view?.height ?? width * (9 / 16)
    view = { x: turn.x - width / 2, y: turn.y - height / 2, width, height, layer: view?.layer ?? null }
  }
  // Markers show at the layer the players see: the DM's while following them, else the map's own.
  const layer = view?.layer ?? map.layer ?? null
  const pins = inp.pins
    .filter((p) => p.mapId === map.id && p.playerVisible && !(fogOn && isFogged(fog, p)) && pinShownAt(p, map, layer))
    .map((p) => ({ id: p.id, x: p.x, y: p.y, title: p.title, category: p.category }))
  const tokens = (inp.trackers ?? [])
    .filter((t) => t.mapId === map.id && t.playerVisible && !(fogOn && isFogged(fog, t)) && !(seen && !seen(t)))
    .map((t) => ({ id: t.id, x: t.x, y: t.y, color: t.color, label: t.playerLabel }))
  const party =
    state && state.partyX !== null && state.partyY !== null ? { x: state.partyX, y: state.partyY } : null
  return {
    kind: 'map',
    mapId: map.id,
    name: map.name,
    imagePath: map.imagePath,
    width: map.width,
    height: map.height,
    grid: {
      gridType: map.gridType,
      gridVisible: map.gridVisible,
      gridSize: map.gridSize,
      gridOffsetX: map.gridOffsetX,
      gridOffsetY: map.gridOffsetY,
      gridColor: map.gridColor,
      gridOpacity: map.gridOpacity
    },
    fog: { enabled: fogOn, shapes: fog },
    pins,
    showPinLabels: inp.settings.showPinLabels,
    party,
    tokens,
    combat,
    areas: playerAreas(inp, map),
    measure: inp.measure && inp.measure.mapId === map.id && inp.measure.points.length >= 4 ? { points: inp.measure.points, label: inp.measure.label } : null,
    view: view ? { x: view.x, y: view.y, width: view.width, height: view.height } : null,
    floor: s.showFloorName && map.floor != null ? floorLabel(map) : null,
    // Phase 26: only the shape of what they see now (for dimming), never walls, doors, lights or ranges.
    sight: s.dimUnseen && vision ? vision.rings() : null,
    ...playerMedia(inp, map)
  }
}

/** Phase 25: how a moving map plays for the players, and its still frame. */
function playerMedia(inp: FrameInputs, map: MapRecord): Pick<PlayerMapScene, 'media' | 'posterPath'> {
  const kind = mediaOf(map)
  if (!kind) return { media: null, posterPath: null }
  const clock = inp.mediaClocks?.[map.id] ?? PLAYING
  return {
    media: { kind, epoch: clock.epoch, pausedAt: clock.pausedAt, still: inp.settings.animateMaps === false },
    posterPath: map.media === 'video' ? map.posterPath : null
  }
}

export function playerInitiative(
  enc: EncounterRecord | undefined,
  party: CharacterRecord[],
  layout: Pick<PlayerViewSettings, 'initiativeAt' | 'initiativeLarge'> = DEFAULT_PLAYER_SETTINGS
): PlayerInitiative | null {
  if (!enc || enc.status !== 'running' || enc.round < 1) return null
  const combatants: PlayerCombatant[] = sortByInitiative(enc.combatants)
    .filter((c) => !c.hidden)
    .map((c) => {
      const pc = c.kind === 'pc' ? party.find((p) => p.id === c.refId) : undefined
      const cur = pc ? pc.hpCurrent : c.hpCurrent
      const max = pc ? pc.hpMax : c.hpMax
      const temp = pc ? pc.hpTemp : c.hpTemp
      return {
        id: c.id,
        name: pc?.name ?? playerName(c),
        side: sideOf(c),
        current: c.id === enc.turnId,
        hp: c.kind === 'pc' ? { current: cur, max, temp } : null,
        health: c.defeated ? 'down' : healthOf(cur, max),
        conditions: c.conditions.map((k) => k.name)
      }
    })
  return { name: enc.name, round: enc.round, combatants, at: layout.initiativeAt === 'bottom' ? 'bottom' : 'side', large: !!layout.initiativeLarge }
}

export function playerClock(campaign: CampaignInfo | null): string | null {
  if (!campaign) return null
  const cal = normalizeCalendar(campaign.calendar ?? harptos())
  const d = minutesToDate(cal, campaign.gameTime ?? cal.start)
  return `${formatDate(cal, d, { weekday: true })} · ${formatTime(d.minuteOfDay)} · ${partOfDay(d.minuteOfDay).label}`
}

/** The party bar: every PC's exact HP, conditions (with exhaustion) and concentration. */
export function playerParty(party: CharacterRecord[], opts: { deathSaves?: boolean } = {}): PlayerPartyMember[] {
  return party.map((c) => {
    const ds = c.sheet?.deathSaves
    return {
      id: c.id,
      name: c.name,
      portraitPath: c.portraitPath ?? null,
      hp: { current: c.hpCurrent, max: c.hpMax, temp: c.hpTemp },
      health: healthOf(c.hpCurrent, c.hpMax),
      conditions: [...(c.conditions ?? []), ...((c.exhaustion ?? 0) > 0 ? [`Exhaustion ${c.exhaustion}`] : [])],
      concentration: c.spellcasting?.concentration?.name ?? null,
      deathSaves: opts.deathSaves !== false && ds && c.hpMax > 0 && c.hpCurrent <= 0 ? { success: ds.success, fail: ds.fail, stable: ds.stable } : null
    }
  })
}

const QUEST_ORDER: Record<QuestStatus, number> = { active: 0, rumor: 1, 'on-hold': 2, completed: 3, failed: 4 }
const WIKI_LABEL: Record<WikiType, string> = { location: 'Location', shop: 'Shop', faction: 'Faction', lore: 'Lore', deity: 'Deity', item: 'Item', spell: 'Spell', class: 'Class', subclass: 'Subclass', species: 'Species', feat: 'Feat', recipe: 'Recipe' }
const PLACE_TYPES: ReadonlySet<WikiType> = new Set(['location', 'shop'])

/**
 * "What the party knows": quests the DM shared (title, status, summary and stages not marked
 * hidden; the giver only once the party knows that NPC) and the wiki pages and NPCs marked as
 * known, each with the DM's note for the players. DM notes, rewards and page content never go in.
 */
export function boardScene(inp: FrameInputs): PlayerBoardScene {
  const board = inp.settings.board
  const wiki = new Map((inp.wiki ?? []).map((w) => [w.id, w]))
  const creatures = new Map((inp.creatures ?? []).map((c) => [c.id, c]))
  const knowledge = inp.knowledge ?? []
  const knownWiki = new Set(knowledge.filter((k) => k.entityKind === 'wiki').map((k) => k.entityId))
  const knownCreatures = new Set(knowledge.filter((k) => k.entityKind === 'creature').map((k) => k.entityId))

  const quests: PlayerQuest[] = board.quests
    ? (inp.quests ?? [])
        .filter((q) => q.playerVisible && (board.finished || (q.status !== 'completed' && q.status !== 'failed')))
        .sort((a, b) => QUEST_ORDER[a.status] - QUEST_ORDER[b.status] || a.sortOrder - b.sortOrder)
        .map((q) => ({
          id: q.id,
          title: q.title,
          status: q.status,
          summary: q.summary,
          giver: q.giverId && knownCreatures.has(q.giverId) ? (creatures.get(q.giverId)?.name ?? null) : null,
          stages: q.stages.filter((st) => !st.hidden).map((st) => ({ text: st.text, done: st.done }))
        }))
    : []

  const places: PlayerKnownEntry[] = []
  const people: PlayerKnownEntry[] = []
  const lore: PlayerKnownEntry[] = []
  for (const k of knowledge) {
    if (k.entityKind === 'creature') {
      const c = creatures.get(k.entityId)
      if (!c || !board.people) continue
      people.push({ id: k.id, title: c.name, type: c.kind === 'npc' ? 'NPC' : 'Creature', parent: null, note: k.note, portraitPath: c.portraitPath })
      continue
    }
    const page = wiki.get(k.entityId)
    if (!page) continue
    const isPlace = PLACE_TYPES.has(page.type)
    if (isPlace ? !board.places : !board.lore) continue
    const parent = page.parentId && knownWiki.has(page.parentId) ? (wiki.get(page.parentId)?.title ?? null) : null
    ;(isPlace ? places : lore).push({ id: k.id, title: page.title, type: WIKI_LABEL[page.type], parent, note: k.note, portraitPath: null })
  }
  return { kind: 'board', quests, places, people, lore }
}

export function buildPlayerFrame(inp: FrameInputs): PlayerFrame {
  const s = inp.settings
  let scene: PlayerScene = BLANK_FRAME.scene
  if (s.mode === 'map') scene = mapScene(inp)
  else if (s.mode === 'board') scene = boardScene(inp)
  else if (s.mode === 'handout') {
    const h = inp.handouts.find((x) => x.id === s.handoutId)
    scene = h
      ? { kind: 'handout', id: h.id, title: h.title, imagePath: h.kind === 'image' ? h.imagePath : null, videoPath: h.kind === 'video' ? h.imagePath : null, text: h.text }
      : { kind: 'blank', message: s.blankMessage }
  } else scene = { kind: 'blank', message: s.blankMessage }

  return {
    scene,
    initiative: s.showInitiative ? playerInitiative(runningEncounter(inp.encounters, inp.selectedEncounterId), inp.party, s) : null,
    clock: s.showClock ? playerClock(inp.campaign) : null,
    party:
      s.showParty && inp.party.length > 0
        ? playerParty(inp.party, { deathSaves: !inp.hideDeathSaves && inp.campaign?.rules !== '3.5e' })
        : null,
    rolls: (inp.rolls ?? []).slice(0, 8).map((r) => ({ id: r.id, who: r.who, label: r.label, detail: r.detail, total: r.total, critical: r.critical }))
  }
}
