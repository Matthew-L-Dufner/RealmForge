import { asc, isNull } from 'drizzle-orm'
import type { CampaignPatch, CampaignSnapshot, MapStateRecord, PastView, PinRecord, ShopStateRecord, ZoneRecord } from '../../shared/domain'
import type { EntityRef } from '../../shared/richtext'
import { markersAt, withVersionDefaults } from '../../shared/markerVersions'
import { mapPins, mapZones, maps } from '../db/schema'
import { harptos, normalizeCalendar } from '../../shared/calendar'
import { normalizeSpellcasting } from '../../shared/spellcasting'
import { normalizeSheet } from '../../shared/pcSheet'
import { normalizeOverlayState } from '../../shared/speciesOverlay'
import { cleanStateMap, MAX_LIGHTS } from '../../shared/walls'
import { connection } from '../db/client'
import * as repo from '../db/repo'
import * as timeline from '../db/timeline'
import { handle, setIpcInterceptor } from './handle'
import type { MainContext } from './context'

interface Past {
  dir: string
  campaignId: string
  view: PastView
  snapshot: CampaignSnapshot
}

/** Campaign data whose writes are refused while the DM views the past. */
const CAMPAIGN_DOMAINS = new Set([
  'quests',
  'characters',
  'encounters',
  'loot',
  'xp',
  'mapState',
  'calendarEvents',
  'shops',
  'trackers',
  'operations',
  'pins',
  'zones',
  'portrait',
  'knowledge',
  'gathering',
  'crafting'
])

/** Other channels that change campaign content. */
const CAMPAIGN_WRITES = new Set(['import:apply', 'timeline:advance', 'lore:raise'])

export const PAST_READ_ONLY = 'You are viewing the past. Return to the present (or revert the campaign to this time) to make changes.'

/** The day the past view shows. */
const pastDay = (s: CampaignSnapshot, campaignId: string) => repo.campaignDay(connection.db, campaignId, s.gameTime)

/** Every pin row of the world with the snapshot's campaign pins. */
const pastPinRows = (s: CampaignSnapshot): PinRecord[] =>
  [
    ...connection.db.select().from(mapPins).where(isNull(mapPins.campaignId)).all().map(withVersionDefaults),
    ...s.pins.map((p) => withVersionDefaults({ ...p, layer: p.layer ?? null }))
  ].sort((a, b) => a.createdAt - b.createdAt)

const pastPins = (s: CampaignSnapshot, campaignId: string): PinRecord[] =>
  markersAt(pastPinRows(s), campaignId, pastDay(s, campaignId), repo.eraSpans(connection.db))

const pastZoneRows = (s: CampaignSnapshot): ZoneRecord[] => [
  ...connection.db.select().from(mapZones).where(isNull(mapZones.campaignId)).orderBy(asc(mapZones.createdAt)).all().map(withVersionDefaults),
  ...s.zones.map((z) => withVersionDefaults({ ...z, resources: z.resources ?? [] }))
]

/** Answers campaign reads from a past snapshot. */
const READS: Record<string, (s: CampaignSnapshot, args: unknown[], campaignId: string) => unknown> = {
  // Snapshots from before Phase 10 have no player_visible column.
  'quests:list': (s) => s.quests.map((q) => ({ ...q, playerVisible: q.playerVisible ?? false })),
  'knowledge:list': (s) => s.knowledge,
  // Snapshots from before Phase 9 have no spellcasting column, those from before Phase 15 no sheet,
  // those from before Phase 17 no overlay.
  'characters:list': (s) =>
    s.characters.map((c) => ({
      ...c,
      spellcasting: normalizeSpellcasting((c as { spellcasting?: unknown }).spellcasting),
      sheet: normalizeSheet((c as { sheet?: unknown }).sheet),
      overlay: normalizeOverlayState((c as { overlay?: unknown }).overlay)
    })),
  'encounters:list': (s) => s.encounters,
  'loot:list': (s) => s.loot,
  // Snapshots from before Phase 12 have no shares column.
  'xp:list': (s) => [...s.xpAwards].map((x) => ({ ...x, shares: x.shares ?? null })).sort((a, b) => b.createdAt - a.createdAt),
  'calendarEvents:list': (s) => s.calendarEvents,
  'trackers:list': (s) => s.trackers,
  'operations:list': (s) => s.operations,
  // Pins and zones: the world's rows with the snapshot's own, the versions in effect on the day viewed.
  // Snapshots from before map layers have no pin layer, from before Phase 18 no zone resources, from before Phase 23 no versions.
  'pins:list': (s, [mapId], campaignId) => pastPins(s, campaignId).filter((p) => p.mapId === mapId),
  'pins:linkingTo': (s, [mapId], campaignId) => pastPins(s, campaignId).filter((p) => p.linkedMapId === mapId),
  'pins:rows': (s, [mapId]) => pastPinRows(s).filter((p) => p.mapId === mapId),
  'pins:forEntity': (s, [ref], campaignId) => {
    const r = ref as EntityRef
    const names = new Map(connection.db.select({ id: maps.id, name: maps.name }).from(maps).all().map((m) => [m.id, m.name]))
    return pastPins(s, campaignId)
      .filter((p) => p.entityKind === r.kind && p.entityId === r.id && names.has(p.mapId))
      .map((pin) => ({ pin, mapName: names.get(pin.mapId)! }))
      .sort((a, b) => a.mapName.localeCompare(b.mapName) || a.pin.title.localeCompare(b.pin.title))
  },
  'zones:list': (s, [mapId], campaignId) =>
    markersAt(pastZoneRows(s).filter((z) => z.mapId === mapId), campaignId, pastDay(s, campaignId), repo.eraSpans(connection.db)),
  'zones:rows': (s, [mapId]) => pastZoneRows(s).filter((z) => z.mapId === mapId),
  'gathering:list': (s) => [...s.finds].sort((a, b) => b.foundAt - a.foundAt || b.createdAt - a.createdAt),
  // Snapshots from before Phase 20 have no crafting projects.
  'crafting:list': (s) => [...(s.crafting ?? [])].sort((a, b) => b.startedAt - a.startedAt || b.createdAt - a.createdAt),
  'mapState:get': (s, [mapId]): MapStateRecord => {
    const found = s.mapStates.find((m) => m.mapId === mapId)
    // Snapshots from before Phase 26 have no door or light states.
    if (found) return { ...found, doors: cleanStateMap(found.doors), lights: cleanStateMap(found.lights, MAX_LIGHTS) }
    return { campaignId: '', mapId: String(mapId), fogEnabled: false, fog: [], partyX: null, partyY: null, doors: {}, lights: {}, updatedAt: 0 }
  },
  'shops:state': (s, [shopId]): ShopStateRecord => {
    const found = s.shopStates.find((x) => x.shopId === shopId)
    // Snapshots from before Phase 16 have no buyPctSet: a rate other than 50 % was set by the DM.
    if (found) return { ...found, buyPctSet: found.buyPctSet ?? found.buyPct !== 50 }
    return {
      campaignId: '',
      shopId: String(shopId),
      attitudePct: 100,
      buyPct: 50,
      buyPctSet: false,
      restockDays: 0,
      lastRestock: null,
      sold: {},
      extra: [],
      updatedAt: 0
    }
  },
  'shops:transactions': (s, [shopId]) =>
    s.shopTransactions
      .filter((t) => t.shopId === shopId)
      .sort((a, b) => b.createdAt - a.createdAt)
      .slice(0, 50)
}

/** Clock and stash changes are timeline state; names, notes, XP mode and rules are settings. */
const isTimelinePatch = (patch: CampaignPatch | undefined) => !!patch && ('gameTime' in patch || 'stashCoins' in patch)

/**
 * Campaign timeline: checkpoints, the read-only past view, reverts and named saves.
 * While the past view is on, Main answers campaign reads from the snapshot and refuses
 * campaign writes, so nothing the DM does can change the present by accident.
 */
let pastShown: () => boolean = () => false

/** The DM is looking at the open campaign's past (players' actions wait for the present). */
export function viewingPast(): boolean {
  return pastShown()
}

export function registerTimelineIpc(ctx: MainContext): void {
  const { worlds } = ctx
  let past: Past | null = null

  const requireCampaign = () => {
    const id = worlds.activeCampaignId
    if (!id) throw new Error('No campaign is open')
    return id
  }
  /** The past view, if it belongs to the open world and campaign. */
  const current = (): Past | null => {
    if (past && (past.dir !== worlds.dir || past.campaignId !== worlds.activeCampaignId)) past = null
    return past
  }
  pastShown = () => current() !== null

  setIpcInterceptor((channel, args) => {
    const p = current()
    if (!p) return undefined
    const read = READS[channel]
    if (read) return { value: read(p.snapshot, args, p.campaignId) }
    const domain = channel.slice(0, channel.indexOf(':'))
    const blocked =
      CAMPAIGN_DOMAINS.has(domain) ||
      CAMPAIGN_WRITES.has(channel) ||
      (channel === 'campaign:update' && isTimelinePatch(args[1] as CampaignPatch | undefined))
    if (blocked) throw new Error(PAST_READ_ONLY)
    return undefined
  })

  handle('timeline:info', () => timeline.timelineInfo(connection.db, requireCampaign()))

  handle('timeline:advance', (_e, from, to) => {
    if (!Number.isFinite(from) || !Number.isFinite(to)) throw new Error('Expected two in-game times')
    const campaignId = requireCampaign()
    if (to > from) timeline.recordCheckpoint(connection.db, campaignId, from)
    return { ...repo.tickTrackers(connection.db, campaignId, from, to), ...repo.tickOverlayClocks(connection.db, campaignId, from, to) }
  })

  handle('timeline:view', (_e, time) => {
    if (!Number.isFinite(time)) throw new Error('Expected an in-game time')
    const campaignId = requireCampaign()
    const campaign = repo.getCampaign(connection.db, campaignId)
    // Present time: what the clock says outside the past view.
    const presentTime =
      current()?.view.presentTime ?? campaign?.gameTime ?? normalizeCalendar(campaign?.calendar ?? harptos()).start
    if (time >= presentTime) {
      past = null
      return null
    }
    const at = timeline.snapshotAt(connection.db, campaignId, time)
    if (!at) {
      past = null
      return null
    }
    const view: PastView = {
      time: at.snapshot.gameTime ?? time,
      presentTime,
      recordedAt: at.recordedAt,
      clamped: at.clamped,
      stashCoins: at.snapshot.stashCoins
    }
    past = { dir: worlds.requireDir(), campaignId, view, snapshot: at.snapshot }
    return view
  })

  handle('timeline:present', () => {
    past = null
  })

  handle('timeline:revert', (_e, time, saveAs) => {
    const campaignId = requireCampaign()
    past = null
    return timeline.revertCampaign(connection.db, campaignId, time, typeof saveAs === 'string' ? saveAs : null)
  })

  handle('timeline:save', (_e, name) => timeline.saveCampaign(connection.db, requireCampaign(), String(name ?? '')))

  handle('timeline:restore', (_e, saveId, saveAs) => {
    const campaignId = requireCampaign()
    past = null
    return timeline.restoreSave(connection.db, campaignId, saveId, typeof saveAs === 'string' ? saveAs : null)
  })

  handle('timeline:renameSave', (_e, saveId, name) => timeline.renameSave(connection.db, requireCampaign(), saveId, name))
  handle('timeline:deleteSave', (_e, saveId) => timeline.deleteSave(connection.db, requireCampaign(), saveId))
}
