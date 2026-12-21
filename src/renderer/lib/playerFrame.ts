/**
 * Builds the player-safe frame sent to the Player View window. Pure: everything DM-only
 * (hidden pins, fogged pins, hidden combatants, exact monster HP, notes) is filtered here.
 */
import type {
  TrackerRecord,
  CampaignInfo,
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
  type PlayerBoardScene,
  type PlayerCombatant,
  type PlayerFrame,
  type PlayerInitiative,
  type PlayerKnownEntry,
  type PlayerPartyMember,
  type PlayerQuest,
  type PlayerScene
} from '@shared/playerView'
import { isFogged } from './fog'
import { sortByInitiative } from './encounter'
import { pinShownAt } from './mapLayers'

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
  blankMessage: ''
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
}

function mapScene(inp: FrameInputs): PlayerScene {
  const mapId = inp.settings.mapId ?? inp.activeMapId
  const map = inp.maps.find((m) => m.id === mapId)
  if (!map) return { kind: 'blank', message: inp.settings.blankMessage }
  const state = inp.mapStates[map.id]
  const fogOn = !!state?.fogEnabled
  const fog = fogOn ? state!.fog : []
  const dmView = inp.dmViews[map.id]
  const view = inp.settings.followView ? (dmView ?? null) : null
  // Markers show at the layer the players see: the DM's while following them, else the map's own.
  const layer = view?.layer ?? map.layer ?? null
  const pins = inp.pins
    .filter((p) => p.mapId === map.id && p.playerVisible && !(fogOn && isFogged(fog, p)) && pinShownAt(p, map, layer))
    .map((p) => ({ id: p.id, x: p.x, y: p.y, title: p.title, category: p.category }))
  const tokens = (inp.trackers ?? [])
    .filter((t) => t.mapId === map.id && t.playerVisible && !(fogOn && isFogged(fog, t)))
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
    view: view ? { x: view.x, y: view.y, width: view.width, height: view.height } : null
  }
}

export function playerInitiative(enc: EncounterRecord | undefined, party: CharacterRecord[]): PlayerInitiative | null {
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
        name: pc?.name ?? c.name,
        side: c.kind === 'pc' ? 'party' : c.ally ? 'ally' : 'enemy',
        current: c.id === enc.turnId,
        hp: c.kind === 'pc' ? { current: cur, max, temp } : null,
        health: c.defeated ? 'down' : healthOf(cur, max),
        conditions: c.conditions.map((k) => k.name)
      }
    })
  return { name: enc.name, round: enc.round, combatants }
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
      ? { kind: 'handout', id: h.id, title: h.title, imagePath: h.kind === 'image' ? h.imagePath : null, text: h.text }
      : { kind: 'blank', message: s.blankMessage }
  } else scene = { kind: 'blank', message: s.blankMessage }

  return {
    scene,
    initiative: s.showInitiative ? playerInitiative(inp.encounters.find((e) => e.status === 'running'), inp.party) : null,
    clock: s.showClock ? playerClock(inp.campaign) : null,
    party:
      s.showParty && inp.party.length > 0
        ? playerParty(inp.party, { deathSaves: !inp.hideDeathSaves && inp.campaign?.rules !== '3.5e' })
        : null
  }
}
