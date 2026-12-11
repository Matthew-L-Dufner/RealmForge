/**
 * Builds the player-safe frame sent to the Player View window. Pure: everything DM-only
 * (hidden pins, fogged pins, hidden combatants, exact monster HP, notes) is filtered here.
 */
import type { TrackerRecord, CampaignInfo, CharacterRecord, EncounterRecord, HandoutRecord, MapRecord, MapStateRecord, PinRecord } from '@shared/domain'
import { formatDate, harptos, minutesToDate, normalizeCalendar, partOfDay, formatTime } from '@shared/calendar'
import { BLANK_FRAME, healthOf, type PlayerCombatant, type PlayerFrame, type PlayerInitiative, type PlayerScene } from '@shared/playerView'
import { isFogged } from './fog'
import { sortByInitiative } from './encounter'

export type PlayerSceneMode = 'map' | 'handout' | 'blank'

export interface PlayerViewSettings {
  mode: PlayerSceneMode
  /** Map shown in map mode; null = follow the DM's active map. */
  mapId: string | null
  /** Frame the DM's current zoom/pan instead of the whole map. */
  followView: boolean
  showPinLabels: boolean
  showInitiative: boolean
  showClock: boolean
  handoutId: string | null
  blankMessage: string
}

export const DEFAULT_PLAYER_SETTINGS: PlayerViewSettings = {
  mode: 'map',
  mapId: null,
  followView: false,
  showPinLabels: true,
  showInitiative: true,
  showClock: true,
  handoutId: null,
  blankMessage: ''
}

export interface ViewRect {
  x: number
  y: number
  width: number
  height: number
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
}

function mapScene(inp: FrameInputs): PlayerScene {
  const mapId = inp.settings.mapId ?? inp.activeMapId
  const map = inp.maps.find((m) => m.id === mapId)
  if (!map) return { kind: 'blank', message: inp.settings.blankMessage }
  const state = inp.mapStates[map.id]
  const fogOn = !!state?.fogEnabled
  const fog = fogOn ? state!.fog : []
  const pins = inp.pins
    .filter((p) => p.mapId === map.id && p.playerVisible && !(fogOn && isFogged(fog, p)))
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
    view: inp.settings.followView ? (inp.dmViews[map.id] ?? null) : null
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

export function buildPlayerFrame(inp: FrameInputs): PlayerFrame {
  const s = inp.settings
  let scene: PlayerScene = BLANK_FRAME.scene
  if (s.mode === 'map') scene = mapScene(inp)
  else if (s.mode === 'handout') {
    const h = inp.handouts.find((x) => x.id === s.handoutId)
    scene = h
      ? { kind: 'handout', id: h.id, title: h.title, imagePath: h.kind === 'image' ? h.imagePath : null, text: h.kind === 'text' ? h.text : '' }
      : { kind: 'blank', message: s.blankMessage }
  } else scene = { kind: 'blank', message: s.blankMessage }

  return {
    scene,
    initiative: s.showInitiative ? playerInitiative(inp.encounters.find((e) => e.status === 'running'), inp.party) : null,
    clock: s.showClock ? playerClock(inp.campaign) : null
  }
}
