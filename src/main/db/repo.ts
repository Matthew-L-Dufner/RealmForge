import { randomUUID } from 'node:crypto'
import { and, asc, desc, eq, isNull, or, sql } from 'drizzle-orm'
import type {
  OperationCreate,
  OperationPatch,
  OperationRecord,
  OperationStep,
  TrackerCreate,
  TrackerPatch,
  TrackerRecord,
  TrackerRoutine,
  TrackerTickResult,
  Backlink,
  CampaignInfo,
  GameRules,
  WorldInfo,
  WorldPatch,
  CampaignPatch,
  EncounterCreate,
  EncounterPatch,
  EncounterRecord,
  LootItemCreate,
  LootItemPatch,
  LootItemRecord,
  ShopBuyInput,
  ShopItem,
  ShopSellInput,
  ShopStatePatch,
  ShopStateRecord,
  ShopTradeResult,
  ShopTransactionRecord,
  Coins,
  RandomTableCreate,
  RandomTablePatch,
  RandomTableRecord,
  XpAwardCreate,
  XpAwardRecord,
  XpAwardResult,
  XpShare,
  CharacterCreate,
  CharacterPatch,
  CharacterRecord,
  CreatureCreate,
  CreaturePatch,
  CreatureRecord,
  PinLocation,
  QuestCreate,
  QuestPatch,
  QuestRecord,
  WikiPageCreate,
  WikiPagePatch,
  WikiPageRecord,
  MapPatch,
  MapRecord,
  PinCreate,
  PinPatch,
  MarkerKind,
  PinRecord,
  ZoneCreate,
  ZonePatch,
  ZoneRecord,
  GatherInput,
  GatherResult,
  GatheringFindRecord,
  ProfessionGain,
  CraftCheck,
  CraftingProjectRecord,
  CraftMaterial,
  CraftOutput,
  CraftResult,
  CraftSalvageInput,
  CraftStartInput,
  CalendarEventCreate,
  CalendarEventPatch,
  CalendarEventRecord,
  FogShape,
  HandoutCreate,
  HandoutPatch,
  HandoutRecord,
  KnowledgeCreate,
  KnowledgePatch,
  KnowledgeRecord,
  LoreAlertCreate,
  LoreAlertRecord,
  LoreReactionCreate,
  LoreReactionPatch,
  LoreReactionRecord,
  MapStatePatch,
  MapStateRecord,
  SessionCreate,
  SessionLogCreate,
  SessionLogPatch,
  SessionLogRecord,
  SessionPatch,
  SessionRecord,
  VttData
} from '../../shared/domain'
import { ATTITUDES, emptyCoins, emptyRoleplay, KNOWLEDGE_KINDS, LORE_CONTEXTS, OPERATION_STATUSES, REACTION_SOURCES, REACTION_TRIGGERS, rulesEdition, GAME_RULES, TRACKER_MODES } from '../../shared/domain'
import { dueSteps, normalizeRoutine, stepTracker } from '../../shared/tracker'
import { campaignCalendar, cleanDayOffset, minutesToDate, normalizeCalendar, sameCalendar, withoutDayOffset, type CalendarConfig } from '../../shared/calendar'
import {
  compareMarkerDates,
  markersAt,
  normalizeMarkerDate,
  routineZones,
  seriesOf,
  seriesVersions,
  splitWindow,
  windowOf,
  type EraSpan,
  type MarkerDate,
  type MarkerPoint
} from '../../shared/markerVersions'
import { addDelta, cpToCoins, isValidPurse, payFromPurse, restockDue, stockLeft } from '../../shared/economy'
import { extractLinks, type EntityKind, type EntityRef, type RichDoc } from '../../shared/richtext'
import { normalizeSpellcasting, spellRulesFor, withAutoSlots } from '../../shared/spellcasting'
import { homebrewCasters } from '../../shared/homebrew'
import { normalizeSheet } from '../../shared/pcSheet'
import { normalizeHistoryDates, type HistoryEventCreate, type HistoryEventPatch, type HistoryEventRecord } from '../../shared/history'
import { defaultCrafting, newCharacterProfession, normalizeZoneResources, type CraftingParams } from '../../shared/professions'
import { layerAfter, normalizeFootprint, normalizeLayerZoom, readMapLayer } from '../../shared/mapLayers'
import { cleanStateMap, FOG_AREA_MAX_RINGS, FOG_RING_MAX_NUMBERS, MAX_LIGHTS, normalizeVtt, readMapLighting } from '../../shared/walls'
import {
  buildingIdOf,
  defaultAlign,
  footprintForFloor,
  freeFloor,
  nextMainFloor,
  normalizeAlign,
  normalizeFloor,
  rebaseAligns,
  type FloorChange
} from '../../shared/floors'
import {
  clockEventText,
  normalizeOverlayState,
  stepOverlayClock,
  validateOverlay,
  type SpeciesOverlayDefinition,
  type SpeciesOverlayRecord
} from '../../shared/speciesOverlay'
import { overflowResult, poolTimeStep } from '../../renderer/lib/speciesOverlays'
import { craftXp, failureReturns } from '../../renderer/lib/crafting'
import {
  abilityScoreMax,
  activeRules,
  noRules,
  HOUSE_RULE_META,
  isHouseRuleKind,
  normalizeEditions,
  normalizeParams,
  type HouseRuleCreate,
  type HouseRulePatch,
  type HouseRuleRecord
} from '../../shared/houseRules'
import type { WorldDb } from './client'
import {
  campaigns,
  characters,
  creatures,
  encounters,
  entityLinks,
  lootItems,
  randomTables,
  xpAwards,
  mapPins,
  mapZones,
  maps,
  quests,
  wikiPages,
  worlds,
  calendarEvents,
  handouts,
  mapStates,
  sessionLog,
  shopStates,
  shopTransactions,
  sessions,
  trackers,
  operations,
  partyKnowledge,
  loreReactions,
  houseRules,
  speciesOverlays,
  loreAlerts,
  gatheringFinds,
  craftingProjects,
  worldEvents
} from './schema'

/* ------------------------------- worlds ------------------------------- */

export function getWorldRow(db: WorldDb) {
  return db.select().from(worlds).limit(1).get()
}

export function ensureWorldRow(db: WorldDb, name: string) {
  const existing = getWorldRow(db)
  if (existing) return existing
  const now = Date.now()
  const row = { id: randomUUID(), name, description: '', createdAt: now, updatedAt: now }
  db.insert(worlds).values(row).run()
  return row
}

export function updateWorldRow(db: WorldDb, patch: WorldPatch) {
  const row = getWorldRow(db)
  if (!row) throw new Error('World row missing')
  if (patch.rules !== undefined && !(GAME_RULES as readonly string[]).includes(patch.rules)) throw new Error(`Unknown game rules: ${patch.rules}`)
  const clean: Partial<typeof worlds.$inferInsert> = {}
  if (patch.name !== undefined) clean.name = patch.name
  if (patch.description !== undefined) clean.description = patch.description
  if (patch.rules !== undefined) clean.rules = patch.rules
  // The world calendar never carries a day offset: each campaign keeps its own today.
  if (patch.calendar !== undefined) clean.calendar = patch.calendar === null ? null : withoutDayOffset(normalizeCalendar(patch.calendar))
  db.update(worlds)
    .set({ ...clean, updatedAt: Date.now() })
    .where(eq(worlds.id, row.id))
    .run()
  return getWorldRow(db)!
}

/** The world row as the renderer sees it (calendar filled in). */
export function worldFields(db: WorldDb): Omit<WorldInfo, 'dir'> {
  const row = getWorldRow(db)
  if (!row) throw new Error('World row missing')
  return { ...row, calendar: withoutDayOffset(normalizeCalendar(row.calendar)) }
}

/* ------------------------------ campaigns ----------------------------- */

type CampaignRow = typeof campaigns.$inferSelect

/** A campaign row as the app sees it: the calendar it reads dates in (its own or the world's, with its today). */
function campaignInfo(row: CampaignRow, worldCalendar: CalendarConfig | null): CampaignInfo {
  const { calendar, dayOffset, ...rest } = row
  return { ...rest, calendar: campaignCalendar(worldCalendar, calendar, dayOffset), ownCalendar: calendar !== null }
}

/** Most recently played first, then newest. */
export function listCampaigns(db: WorldDb): CampaignInfo[] {
  const worldCalendar = getWorldRow(db)?.calendar ?? null
  return db
    .select()
    .from(campaigns)
    .orderBy(desc(sql`coalesce(${campaigns.lastOpenedAt}, 0)`), desc(campaigns.createdAt))
    .all()
    .map((r) => campaignInfo(r, worldCalendar))
}

export function getCampaign(db: WorldDb, id: string): CampaignInfo | undefined {
  const row = db.select().from(campaigns).where(eq(campaigns.id, id)).get()
  return row ? campaignInfo(row, getWorldRow(db)?.calendar ?? null) : undefined
}

export function createCampaign(db: WorldDb, input: { name: string; description?: string; rules?: GameRules }): CampaignInfo {
  const world = getWorldRow(db)
  if (!world) throw new Error('World row missing')
  const name = input.name.trim()
  if (!name) throw new Error('Campaign name is required')
  const now = Date.now()
  const rules = input.rules && (GAME_RULES as readonly string[]).includes(input.rules) ? input.rules : world.rules
  const row = {
    id: randomUUID(),
    worldId: world.id,
    name,
    description: input.description ?? '',
    rules,
    lastOpenedAt: null,
    createdAt: now,
    updatedAt: now
  }
  db.insert(campaigns).values(row).run()
  return getCampaign(db, row.id)!
}

/**
 * Edits a campaign. `calendar` is the calendar as the campaign reads it: its day offset is the
 * campaign's own, the rest goes to the campaign's own calendar or, when it follows the world's,
 * to the world calendar (every campaign that follows it changes with it). `ownCalendar` starts
 * the campaign on a copy of the world calendar, or sends it back to the world's.
 */
export function updateCampaign(db: WorldDb, id: string, patch: CampaignPatch): CampaignInfo {
  if (patch.name !== undefined && !patch.name.trim()) throw new Error('Campaign name is required')
  if (patch.rules !== undefined && !(GAME_RULES as readonly string[]).includes(patch.rules)) throw new Error(`Unknown game rules: ${patch.rules}`)
  const current = db.select().from(campaigns).where(eq(campaigns.id, id)).get()
  if (!current) throw new Error(`Campaign ${id} not found`)
  const world = getWorldRow(db)
  const { calendar, ownCalendar, ...rest } = patch
  const clean: Partial<typeof campaigns.$inferInsert> = { ...rest }
  let own = current.calendar
  if (ownCalendar !== undefined) own = ownCalendar ? (own ?? withoutDayOffset(normalizeCalendar(world?.calendar ?? null))) : null
  if (calendar !== undefined && calendar !== null) {
    const next = normalizeCalendar(calendar)
    clean.dayOffset = cleanDayOffset(next.dayOffset)
    if (own) own = withoutDayOffset(next)
    else if (world && !sameCalendar(world.calendar, next)) updateWorldRow(db, { calendar: next })
  }
  if (own !== current.calendar) clean.calendar = own
  if (patch.houseRulesOff !== undefined) {
    clean.houseRulesOff = Array.isArray(patch.houseRulesOff) ? [...new Set(patch.houseRulesOff.filter((x) => typeof x === 'string'))].slice(0, 500) : []
  }
  if (patch.gameTime !== undefined) {
    const t = Number(patch.gameTime)
    clean.gameTime = patch.gameTime === null || !Number.isFinite(t) ? null : Math.max(0, Math.round(t))
  }
  db.update(campaigns)
    .set({ ...clean, updatedAt: Date.now() })
    .where(eq(campaigns.id, id))
    .run()
  const row = getCampaign(db, id)
  if (!row) throw new Error(`Campaign ${id} not found`)
  return row
}

export function touchCampaign(db: WorldDb, id: string): CampaignInfo {
  db.update(campaigns).set({ lastOpenedAt: Date.now() }).where(eq(campaigns.id, id)).run()
  const row = getCampaign(db, id)
  if (!row) throw new Error(`Campaign ${id} not found`)
  return row
}

/** Deletes a campaign and its campaign-only pins/zones. World content is untouched. */
export function deleteCampaign(db: WorldDb, id: string): void {
  db.transaction((tx) => {
    // Shared pins may point at this campaign's quests/characters; unlink them first.
    for (const [kind, table] of [
      ['quest', quests],
      ['character', characters],
      ['encounter', encounters]
    ] as const) {
      const ids = tx.select({ id: table.id }).from(table).where(eq(table.campaignId, id)).all()
      for (const { id: entityId } of ids) {
        tx.update(mapPins)
          .set({ entityKind: null, entityId: null })
          .where(and(eq(mapPins.entityKind, kind), eq(mapPins.entityId, entityId)))
          .run()
        tx.delete(entityLinks)
          .where(and(eq(entityLinks.toKind, kind), eq(entityLinks.toId, entityId)))
          .run()
      }
    }
    tx.delete(campaigns).where(eq(campaigns.id, id)).run()
  })
}

/* -------------------------------- maps ------------------------------- */

export type MapInsert = Omit<
  MapRecord,
  | 'id'
  | 'createdAt'
  | 'updatedAt'
  | 'sortOrder'
  | 'worldId'
  | 'layer'
  | 'footprint'
  | 'layerZoom'
  | 'floor'
  | 'floorOf'
  | 'floorName'
  | 'floorAlign'
  | 'media'
  | 'posterPath'
  | 'lighting'
  | 'wallsBlockSight'
> &
  Partial<Pick<MapRecord, 'layer' | 'footprint' | 'layerZoom' | 'media' | 'posterPath' | 'lighting' | 'wallsBlockSight'>> & {
    id?: string
  }

/** Phase 26: walls, doors and lights cleaned on the way out, so every door and light has an id (older rows get them from their order). */
function toMap<T extends MapRecord | undefined>(row: T): T {
  if (!row) return row
  return { ...row, vtt: row.vtt ? normalizeVtt(row.vtt) : null, lighting: readMapLighting(row.lighting), wallsBlockSight: row.wallsBlockSight !== false }
}

export function listMaps(db: WorldDb): MapRecord[] {
  return (db.select().from(maps).orderBy(asc(maps.sortOrder), asc(maps.createdAt)).all() as MapRecord[]).map(toMap)
}

export function getMap(db: WorldDb, id: string): MapRecord | undefined {
  return toMap(db.select().from(maps).where(eq(maps.id, id)).get() as MapRecord | undefined)
}

export function insertMap(db: WorldDb, input: MapInsert): MapRecord {
  const world = getWorldRow(db)
  if (!world) throw new Error('World row missing')
  const now = Date.now()
  const count = db.$count(maps)
  // A sub-map is one layer closer in than its parent, unless it says otherwise.
  const parent = input.parentMapId ? getMap(db, input.parentMapId) : undefined
  const layer = input.layer !== undefined ? readMapLayer(input.layer) : parent?.layer ? layerAfter(parent.layer) : null
  const row = {
    ...input,
    id: input.id ?? randomUUID(),
    worldId: world.id,
    layer,
    footprint: input.footprint ? normalizeFootprint(input.footprint) : null,
    layerZoom: normalizeLayerZoom(input.layerZoom),
    floor: null,
    floorOf: null,
    floorName: '',
    floorAlign: null,
    media: input.media ?? null,
    posterPath: input.posterPath ?? null,
    vtt: input.vtt ? normalizeVtt(input.vtt) : null,
    lighting: readMapLighting(input.lighting),
    wallsBlockSight: input.wallsBlockSight !== false,
    sortOrder: count,
    createdAt: now,
    updatedAt: now
  }
  db.insert(maps).values(row).run()
  return getMap(db, row.id)!
}

/** The ids of a map's sub-maps, their sub-maps and so on (for a building's main floor: every floor's too). */
export function mapDescendants(db: WorldDb, id: string): Set<string> {
  const all = db.select({ id: maps.id, parentMapId: maps.parentMapId, floorOf: maps.floorOf }).from(maps).all()
  const out = new Set<string>()
  const walk = (parent: string) => {
    for (const m of all) {
      if (m.parentMapId === parent && !out.has(m.id)) {
        out.add(m.id)
        walk(m.id)
      }
    }
  }
  walk(id)
  for (const m of all) if (m.floorOf === id) walk(m.id)
  return out
}

export function updateMap(db: WorldDb, id: string, patch: MapPatch): MapRecord {
  let current = getMap(db, id)
  if (!current) throw new Error(`Map ${id} not found`)
  // Phase 24: a floor moved under another map leaves its building.
  if ('parentMapId' in patch && current.floorOf && (patch.parentMapId ?? null) !== current.parentMapId) {
    leaveBuilding(db, id)
    current = getMap(db, id)!
  }
  const set: MapPatch = { ...patch }
  if ('floorName' in patch) set.floorName = String(patch.floorName ?? '').replace(/\0/g, '').trim().slice(0, 80)
  if ('layer' in patch) set.layer = readMapLayer(patch.layer)
  if ('footprint' in patch) set.footprint = patch.footprint ? normalizeFootprint(patch.footprint) : null
  if ('layerZoom' in patch) set.layerZoom = normalizeLayerZoom(patch.layerZoom)
  if ('lighting' in patch) set.lighting = readMapLighting(patch.lighting)
  if ('wallsBlockSight' in patch) set.wallsBlockSight = patch.wallsBlockSight !== false
  if ('parentMapId' in patch) {
    const parentId = patch.parentMapId ?? null
    if (parentId) {
      if (parentId === id) throw new Error('A map cannot sit inside itself')
      const parent = getMap(db, parentId)
      if (!parent) throw new Error('That map no longer exists')
      if (mapDescendants(db, id).has(parentId)) throw new Error('A map cannot sit inside one of its own sub-maps')
      // A map with no layer yet takes the next one down from its new parent, like a new sub-map.
      if (!current.layer && parent.layer && !('layer' in patch) && parentId !== current.parentMapId) set.layer = layerAfter(parent.layer)
    }
    // Where a map sat on its old parent means nothing on the new one.
    if (parentId !== current.parentMapId && !('footprint' in patch)) set.footprint = null
    set.parentMapId = parentId
  }
  db.update(maps)
    .set({ ...set, updatedAt: Date.now() })
    .where(eq(maps.id, id))
    .run()
  // The other floors of a building take its parent, layer and zoom step.
  const building = buildingIdOf(current)
  if (building) {
    const after = getMap(db, id)!
    const follow: MapPatch = {}
    if ('parentMapId' in set && !current.floorOf) follow.parentMapId = after.parentMapId
    if ('layer' in set) follow.layer = after.layer
    if ('layerZoom' in set) follow.layerZoom = after.layerZoom
    if (Object.keys(follow).length > 0) {
      db.update(maps)
        .set({ ...follow, updatedAt: Date.now() })
        .where(and(or(eq(maps.id, building), eq(maps.floorOf, building)), sql`${maps.id} <> ${id}`))
        .run()
    }
  }
  return getMap(db, id)!
}

/* ------------------------------ floors ------------------------------- */

/** Every floor of a building, by its main floor's id. */
export function buildingMaps(db: WorldDb, mainId: string): MapRecord[] {
  return db
    .select()
    .from(maps)
    .where(or(eq(maps.id, mainId), eq(maps.floorOf, mainId)))
    .all()
    .filter((m) => m.floor !== null) as MapRecord[]
}

const PLAIN_MAP = { floor: null, floorOf: null, floorName: '', floorAlign: null } as const

/**
 * `newMain` becomes the building's main floor: it takes the building's box on the parent map and
 * the other floors are re-aligned over it, so nothing moves.
 */
function setMainFloor(db: WorldDb, floors: MapRecord[], newMain: MapRecord, oldMain: MapRecord): void {
  const aligns = rebaseAligns(floors, newMain.id)
  const footprint = oldMain.footprint ? normalizeFootprint(footprintForFloor(oldMain.footprint, oldMain, newMain)) : null
  const now = Date.now()
  for (const m of floors) {
    if (m.id === newMain.id) continue
    db.update(maps)
      .set({ floorOf: newMain.id, floorAlign: aligns.get(m.id) ?? null, ...(m.id === oldMain.id ? { footprint: null } : {}), updatedAt: now })
      .where(eq(maps.id, m.id))
      .run()
  }
  db.update(maps).set({ floorOf: null, floorAlign: null, footprint, updatedAt: now }).where(eq(maps.id, newMain.id)).run()
}

/** A building left with one floor is a plain map again. */
function dissolveIfAlone(db: WorldDb, mainId: string): void {
  const floors = buildingMaps(db, mainId)
  if (floors.length === 1) db.update(maps).set({ ...PLAIN_MAP, updatedAt: Date.now() }).where(eq(maps.id, floors[0]!.id)).run()
}

/** The map leaves its building (a main floor hands the building to the floor nearest the ground). */
function leaveBuilding(db: WorldDb, id: string): void {
  const map = getMap(db, id)
  const mainId = map ? buildingIdOf(map) : null
  if (!map || !mainId) return
  const floors = buildingMaps(db, mainId)
  if (!map.floorOf) {
    const next = nextMainFloor(floors, map.id)
    if (next) {
      setMainFloor(db, floors, next, map)
      db.update(maps).set({ ...PLAIN_MAP, updatedAt: Date.now() }).where(eq(maps.id, map.id)).run()
      dissolveIfAlone(db, next.id)
      return
    }
  }
  db.update(maps).set({ ...PLAIN_MAP, updatedAt: Date.now() }).where(eq(maps.id, map.id)).run()
  dissolveIfAlone(db, mainId)
}

/**
 * Phase 24: changes a map's place in a building (see `FloorChange`). Returns every map of the
 * buildings involved as they are now, plus the map itself.
 */
export function changeFloor(db: WorldDb, id: string, change: FloorChange): MapRecord[] {
  const touched = new Set<string>([id])
  db.transaction((raw) => {
    const tx = raw as unknown as WorldDb
    const map = getMap(tx, id)
    if (!map) throw new Error('That map no longer exists')
    const oldBuilding = buildingIdOf(map)
    if (oldBuilding) for (const m of buildingMaps(tx, oldBuilding)) touched.add(m.id)

    if (change.op === 'leave') {
      leaveBuilding(tx, id)
      return
    }

    if (change.op === 'join') {
      const target = getMap(tx, change.mainId)
      if (!target) throw new Error('That map no longer exists')
      const main = target.floorOf ? getMap(tx, target.floorOf) ?? target : target
      if (main.id === id) throw new Error(`${map.name} is already that building's main floor`)
      if (map.floor !== null && !map.floorOf && buildingMaps(tx, map.id).length > 1) {
        throw new Error(`${map.name} has floors of its own: take them out of its building first`)
      }
      if (mapDescendants(tx, id).has(main.id) || main.parentMapId === id) {
        throw new Error(`${main.name} sits inside ${map.name}, so ${map.name} can't be one of its floors`)
      }
      if (oldBuilding && oldBuilding !== main.id) leaveBuilding(tx, id)
      const fresh = getMap(tx, id)!
      const mainNow = getMap(tx, main.id)!
      if (mainNow.floor === null) {
        tx.update(maps).set({ floor: 0, floorOf: null, floorAlign: null, updatedAt: Date.now() }).where(eq(maps.id, main.id)).run()
      }
      const floors = buildingMaps(tx, main.id).filter((m) => m.id !== id)
      const mainFloor = mainNow.floor ?? 0
      const wanted = normalizeFloor(change.floor) ?? mainFloor + 1
      const floor = freeFloor(
        floors.map((m) => m.floor!),
        wanted,
        wanted >= mainFloor ? 1 : -1
      )
      tx.update(maps)
        .set({
          floor,
          floorOf: main.id,
          floorAlign: fresh.floorOf === main.id ? fresh.floorAlign : defaultAlign(mainNow, fresh),
          parentMapId: mainNow.parentMapId,
          layer: mainNow.layer,
          layerZoom: mainNow.layerZoom,
          footprint: null,
          updatedAt: Date.now()
        })
        .where(eq(maps.id, id))
        .run()
      for (const m of buildingMaps(tx, main.id)) touched.add(m.id)
      return
    }

    if (!oldBuilding) throw new Error(`${map.name} is not a floor of a building`)
    const floors = buildingMaps(tx, oldBuilding)

    if (change.op === 'main') {
      if (!map.floorOf) return
      setMainFloor(tx, floors, map, floors.find((m) => m.id === oldBuilding)!)
      return
    }

    // edit
    const set: Partial<MapRecord> = {}
    if (change.floor !== undefined) {
      const floor = normalizeFloor(change.floor)
      if (floor === null) throw new Error('A floor number is a whole number')
      const other = floors.find((m) => m.id !== id && m.floor === floor)
      if (other) tx.update(maps).set({ floor: map.floor, updatedAt: Date.now() }).where(eq(maps.id, other.id)).run()
      set.floor = floor
    }
    if (change.floorAlign !== undefined && map.floorOf) set.floorAlign = normalizeAlign(change.floorAlign)
    if (Object.keys(set).length > 0) tx.update(maps).set({ ...set, updatedAt: Date.now() }).where(eq(maps.id, id)).run()
  })
  const out: MapRecord[] = []
  for (const mid of touched) {
    const m = getMap(db, mid)
    if (m) out.push(m)
  }
  const now = getMap(db, id)
  const building = now ? buildingIdOf(now) : null
  if (building) for (const m of buildingMaps(db, building)) if (!touched.has(m.id)) out.push(m)
  return out
}

/**
 * Phase 25: a video map's still frame, made by the DM's window once the video has loaded. The size
 * the decoder reports replaces the one read from the file, scaling the grid, walls and footprints of
 * sub-maps with it, so nothing moves on screen.
 */
/** Phase 26: a map's walls, doors and lights (the Walls panel, imports); null clears them. World content: every campaign sees it. */
export function setMapVtt(db: WorldDb, id: string, vtt: unknown): MapRecord {
  if (!getMap(db, id)) throw new Error(`Map ${id} not found`)
  db.update(maps)
    .set({ vtt: vtt == null ? null : normalizeVtt(vtt), updatedAt: Date.now() })
    .where(eq(maps.id, id))
    .run()
  return getMap(db, id)!
}

export function setMapPoster(db: WorldDb, id: string, posterPath: string, size?: { width: number; height: number } | null): MapRecord {
  const map = getMap(db, id)
  if (!map) throw new Error(`Map ${id} not found`)
  const patch: Partial<MapRecord> = { posterPath, updatedAt: Date.now() }
  const w = size ? Math.round(size.width) : 0
  const h = size ? Math.round(size.height) : 0
  if (w > 0 && h > 0 && w <= 20000 && h <= 20000 && (w !== map.width || h !== map.height)) {
    const fx = w / map.width
    const fy = h / map.height
    patch.width = w
    patch.height = h
    patch.gridSize = map.gridSize * fx
    patch.gridOffsetX = map.gridOffsetX * fx
    patch.gridOffsetY = map.gridOffsetY * fy
    if (map.vtt) patch.vtt = scaleVtt(map.vtt, fx, fy)
    db.transaction((tx) => {
      tx.update(maps).set(patch).where(eq(maps.id, id)).run()
      for (const c of tx.select().from(maps).where(eq(maps.parentMapId, id)).all()) {
        if (!c.footprint) continue
        const f = c.footprint
        tx.update(maps)
          .set({ footprint: { x: f.x * fx, y: f.y * fy, width: f.width * fx, height: f.height * fy } })
          .where(eq(maps.id, c.id))
          .run()
      }
      // Pins and zones keep their spot on the picture.
      for (const p of tx.select({ id: mapPins.id, x: mapPins.x, y: mapPins.y }).from(mapPins).where(eq(mapPins.mapId, id)).all())
        tx.update(mapPins).set({ x: p.x * fx, y: p.y * fy }).where(eq(mapPins.id, p.id)).run()
      for (const z of tx.select({ id: mapZones.id, points: mapZones.points }).from(mapZones).where(eq(mapZones.mapId, id)).all())
        tx.update(mapZones)
          .set({ points: z.points.map((v, i) => (i % 2 === 0 ? v * fx : v * fy)) })
          .where(eq(mapZones.id, z.id))
          .run()
    })
  } else db.update(maps).set(patch).where(eq(maps.id, id)).run()
  return getMap(db, id)!
}

/** VTT walls, portals and lights scaled with their picture. */
export function scaleVtt(vtt: VttData, fx: number, fy: number): VttData {
  const pt = (p: { x: number; y: number }) => ({ x: p.x * fx, y: p.y * fy })
  const wall = (w: VttData['walls'][number]) => ({ ...w, points: w.points.map((v, i) => (i % 2 === 0 ? v * fx : v * fy)) })
  return {
    ...vtt,
    walls: vtt.walls.map(wall),
    objectWalls: vtt.objectWalls.map(wall),
    portals: vtt.portals.map((p) => ({ ...p, position: pt(p.position), bounds: [pt(p.bounds[0]), pt(p.bounds[1])] })),
    lights: vtt.lights.map((l) => ({ ...l, position: pt(l.position), range: l.range * fx }))
  }
}

/** Deletes a map; pins/zones cascade. Child sub-maps are re-parented to this map's parent; a building's main floor hands over the building. */
export function deleteMap(db: WorldDb, id: string): MapRecord | undefined {
  const row = getMap(db, id)
  if (!row) return undefined
  db.transaction((tx) => {
    if (row.floor !== null) leaveBuilding(tx as unknown as WorldDb, id)
    // Sub-maps move up to this map's parent; where they sat on this map no longer applies.
    tx.update(maps).set({ parentMapId: row.parentMapId, footprint: null }).where(eq(maps.parentMapId, id)).run()
    tx.delete(maps).where(eq(maps.id, id)).run()
  })
  return row
}

/* -------------------------------- pins ------------------------------- */

/*
 * Phase 23: pins and zones over time. World rows may have dated versions (a series: `baseId` names
 * the first) and campaign versions (a campaign row with `baseId` = the world series). Every read
 * that shows markers filters the rows with `markersAt` for the day the campaign is on (or the day
 * the World pages show).
 */

/** The World History eras, for marker windows. */
export function eraSpans(db: WorldDb): EraSpan[] {
  return db
    .select({ id: worldEvents.id, title: worldEvents.title, year: worldEvents.year, endYear: worldEvents.endYear })
    .from(worldEvents)
    .where(eq(worldEvents.kind, 'era'))
    .all()
}

/** The day the campaign's clock shows (its calendar's start before the clock is set), at `minutes` if given. */
export function campaignDay(db: WorldDb, campaignId: string, minutes?: number | null): MarkerPoint | null {
  const c = getCampaign(db, campaignId)
  if (!c) return null
  const d = minutesToDate(c.calendar, minutes ?? c.gameTime ?? c.calendar.start)
  return { year: d.year, monthIndex: d.monthIndex, day: d.day }
}

/** The day markers are read for: the open campaign's, else the day the World pages chose (null = the first versions). */
export function markerDay(db: WorldDb, campaignId: string | null, at?: MarkerDate | null): MarkerPoint | null {
  if (campaignId) return campaignDay(db, campaignId)
  const d = normalizeMarkerDate(at)
  return d ? { year: d.year, monthIndex: d.month ?? 0, day: d.day ?? 1 } : null
}

const pinScope = (campaignId: string | null) =>
  campaignId ? or(isNull(mapPins.campaignId), eq(mapPins.campaignId, campaignId)) : isNull(mapPins.campaignId)

/** Every pin row on a map the campaign can have (all world versions plus its own rows), unfiltered. */
export function pinRows(db: WorldDb, mapId: string, campaignId: string | null): PinRecord[] {
  return db
    .select()
    .from(mapPins)
    .where(and(eq(mapPins.mapId, mapId), pinScope(campaignId)))
    .orderBy(asc(mapPins.createdAt))
    .all()
    .map(toPin)
}

/** The pins shown on a map: world pins plus the campaign's own, the versions in effect on `day`. */
export function listPins(db: WorldDb, mapId: string, campaignId: string | null, day: MarkerPoint | null = null): PinRecord[] {
  return markersAt(pinRows(db, mapId, campaignId), campaignId, day, eraSpans(db))
}

/** Every pin the campaign could see, on every map, filtered for `day` (series can't be judged one row at a time). */
function shownPins(db: WorldDb, campaignId: string | null, day: MarkerPoint | null): PinRecord[] {
  const rows = db.select().from(mapPins).where(pinScope(campaignId)).orderBy(asc(mapPins.createdAt)).all().map(toPin)
  return markersAt(rows, campaignId, day, eraSpans(db))
}

/** Pins (world ones plus the campaign's) that open the given map: the ways into it from other maps. */
export function listPinsLinkingTo(db: WorldDb, mapId: string, campaignId: string | null, day: MarkerPoint | null = null): PinRecord[] {
  return shownPins(db, campaignId, day).filter((p) => p.linkedMapId === mapId)
}

const toPin = (row: typeof mapPins.$inferSelect): PinRecord => ({
  ...row,
  validFrom: normalizeMarkerDate(row.validFrom),
  validUntil: normalizeMarkerDate(row.validUntil)
})

export function getPin(db: WorldDb, id: string): PinRecord | undefined {
  const row = db.select().from(mapPins).where(eq(mapPins.id, id)).get()
  return row && toPin(row)
}

/** A world row's window, cleaned: an era must be one of this world's. */
function cleanWindow(
  db: WorldDb,
  w: { validFrom?: unknown; validUntil?: unknown; eraId?: string | null }
): Partial<Pick<PinRecord, 'validFrom' | 'validUntil' | 'eraId'>> {
  const out: Partial<Pick<PinRecord, 'validFrom' | 'validUntil' | 'eraId'>> = {}
  if (w.validFrom !== undefined) out.validFrom = normalizeMarkerDate(w.validFrom)
  if (w.validUntil !== undefined) out.validUntil = normalizeMarkerDate(w.validUntil)
  if (w.eraId !== undefined) out.eraId = w.eraId ? cleanEraId(db, w.eraId) : null
  return out
}

export function createPin(db: WorldDb, input: PinCreate): PinRecord {
  const now = Date.now()
  const campaignId = input.campaignId ?? null
  const row = {
    id: randomUUID(),
    mapId: input.mapId,
    x: input.x,
    y: input.y,
    category: input.category ?? 'location',
    title: input.title ?? 'New Pin',
    description: input.description ?? '',
    playerVisible: input.playerVisible ?? false,
    linkedMapId: input.linkedMapId ?? null,
    layer: readMapLayer(input.layer),
    campaignId,
    entityKind: input.entityKind ?? null,
    entityId: input.entityId ?? null,
    baseId: null,
    validFrom: null,
    validUntil: null,
    eraId: null,
    removed: false,
    // Campaign rows follow the campaign's own history: only world rows have dates.
    ...(campaignId ? {} : cleanWindow(db, input)),
    createdAt: now,
    updatedAt: now
  }
  db.insert(mapPins).values(row).run()
  return getPin(db, row.id)!
}

export function updatePin(db: WorldDb, id: string, patch: PinPatch): PinRecord {
  const { validFrom, validUntil, eraId, ...rest } = versionPatch(db, 'pin', id, patch)
  const set: Partial<typeof mapPins.$inferInsert> = 'layer' in rest ? { ...rest, layer: readMapLayer(rest.layer) } : { ...rest }
  Object.assign(set, cleanWindow(db, { validFrom, validUntil, eraId }))
  db.update(mapPins)
    .set({ ...set, updatedAt: Date.now() })
    .where(eq(mapPins.id, id))
    .run()
  const row = getPin(db, id)
  if (!row) throw new Error(`Pin ${id} not found`)
  return row
}

export function deletePin(db: WorldDb, id: string): void {
  db.transaction((tx) => deleteMarkerRow(tx as unknown as WorldDb, 'pin', id))
}

/**
 * Keeps a patch within the rules of versions: an item with versions (or a campaign's version of a world item)
 * keeps its scope, and campaign rows never take dates (a world item that becomes a campaign's loses its dates).
 */
function versionPatch<P extends { campaignId?: string | null; validFrom?: unknown; validUntil?: unknown; eraId?: string | null }>(
  db: WorldDb,
  kind: MarkerKind,
  id: string,
  patch: P
): P {
  const row = getMarker(db, kind, id)
  if (!row) return patch
  const out = { ...patch }
  const scope = 'campaignId' in patch ? (patch.campaignId ?? null) : row.campaignId
  if (scope !== row.campaignId) {
    const t = markerTable(kind)
    const later = db.select({ id: t.id }).from(t).where(eq(t.baseId, row.id)).limit(1).get()
    if (row.baseId || later) throw new Error(`This ${kind} has versions over time, so it stays ${row.campaignId ? "the campaign's" : "the world's"}.`)
  }
  if (scope !== null) {
    if (out.validFrom !== undefined || row.validFrom) out.validFrom = null
    if (out.validUntil !== undefined || row.validUntil) out.validUntil = null
    if (out.eraId !== undefined || row.eraId) out.eraId = null
  }
  return out
}

/* ------------------------------- zones ------------------------------- */

const zoneScope = (campaignId: string | null) =>
  campaignId ? or(isNull(mapZones.campaignId), eq(mapZones.campaignId, campaignId)) : isNull(mapZones.campaignId)

const toZone = (row: typeof mapZones.$inferSelect): ZoneRecord => ({
  ...row,
  resources: row.resources ?? [],
  validFrom: normalizeMarkerDate(row.validFrom),
  validUntil: normalizeMarkerDate(row.validUntil)
})

/** Every zone row on a map the campaign can have (all world versions plus its own rows), unfiltered. */
export function zoneRows(db: WorldDb, mapId: string, campaignId: string | null): ZoneRecord[] {
  return db
    .select()
    .from(mapZones)
    .where(and(eq(mapZones.mapId, mapId), zoneScope(campaignId)))
    .orderBy(asc(mapZones.createdAt))
    .all()
    .map(toZone)
}

/** The zones shown on a map: world zones plus the campaign's own, the versions in effect on `day`. */
export function listZones(db: WorldDb, mapId: string, campaignId: string | null, day: MarkerPoint | null = null): ZoneRecord[] {
  return markersAt(zoneRows(db, mapId, campaignId), campaignId, day, eraSpans(db))
}

export function getZone(db: WorldDb, id: string): ZoneRecord | undefined {
  const row = db.select().from(mapZones).where(eq(mapZones.id, id)).get()
  return row && toZone(row)
}

export function createZone(db: WorldDb, input: ZoneCreate): ZoneRecord {
  const now = Date.now()
  const campaignId = input.campaignId ?? null
  const row = {
    id: randomUUID(),
    mapId: input.mapId,
    points: input.points,
    name: input.name ?? 'New Zone',
    color: input.color ?? '#f59e0b',
    playerVisible: input.playerVisible ?? false,
    randomTableId: input.randomTableId ?? null,
    notes: input.notes ?? '',
    resources: normalizeZoneResources(input.resources),
    campaignId,
    baseId: null,
    validFrom: null,
    validUntil: null,
    eraId: null,
    removed: false,
    ...(campaignId ? {} : cleanWindow(db, input)),
    createdAt: now,
    updatedAt: now
  }
  db.insert(mapZones).values(row).run()
  return getZone(db, row.id)!
}

export function updateZone(db: WorldDb, id: string, patch: ZonePatch): ZoneRecord {
  const { validFrom, validUntil, eraId, ...rest } = versionPatch(db, 'zone', id, patch)
  const set: Partial<typeof mapZones.$inferInsert> = rest.resources === undefined ? { ...rest } : { ...rest, resources: normalizeZoneResources(rest.resources) }
  Object.assign(set, cleanWindow(db, { validFrom, validUntil, eraId }))
  db.update(mapZones)
    .set({ ...set, updatedAt: Date.now() })
    .where(eq(mapZones.id, id))
    .run()
  const row = getZone(db, id)
  if (!row) throw new Error(`Zone ${id} not found`)
  return row
}

export function deleteZone(db: WorldDb, id: string): void {
  db.transaction((tx) => deleteMarkerRow(tx as unknown as WorldDb, 'zone', id))
}

/* --------------------------- markers over time --------------------------- */

type MarkerRow = PinRecord | ZoneRecord
const markerTable = (kind: MarkerKind) => (kind === 'pin' ? mapPins : mapZones)

export function getMarker(db: WorldDb, kind: MarkerKind, id: string): MarkerRow | undefined {
  return kind === 'pin' ? getPin(db, id) : getZone(db, id)
}

/** Every row of a series (world versions and every campaign's versions of it). */
function seriesRows(db: WorldDb, kind: MarkerKind, key: string): MarkerRow[] {
  const t = markerTable(kind)
  const rows = db.select().from(t).where(or(eq(t.id, key), eq(t.baseId, key))).all() as (typeof mapPins.$inferSelect | typeof mapZones.$inferSelect)[]
  return rows.map((r) => (kind === 'pin' ? toPin(r as typeof mapPins.$inferSelect) : toZone(r as typeof mapZones.$inferSelect)))
}

/** Every row on a map the campaign can have, unfiltered: the drawers and *Map over time* list versions from it. */
export function markerRows(db: WorldDb, kind: MarkerKind, mapId: string, campaignId: string | null): MarkerRow[] {
  return kind === 'pin' ? pinRows(db, mapId, campaignId) : zoneRows(db, mapId, campaignId)
}

/** The fields copied into a new version (everything but identity, scope and window). */
function copyFields(row: MarkerRow): Record<string, unknown> {
  const { id: _id, campaignId: _c, baseId: _b, validFrom: _f, validUntil: _u, eraId: _e, removed: _r, createdAt: _ca, updatedAt: _ua, ...rest } = row
  return rest
}

/**
 * *Add a later version*: the world version ends at `at` and a copy of it starts there (in the same
 * series). Refused when the date isn't inside the version's window.
 */
export function addMarkerVersion(db: WorldDb, kind: MarkerKind, id: string, at: MarkerDate): { before: MarkerRow; after: MarkerRow } {
  const row = getMarker(db, kind, id)
  if (!row) throw new Error('That pin or zone no longer exists.')
  if (row.campaignId !== null) throw new Error("Only the world's pins and zones have versions over time.")
  const date = normalizeMarkerDate(at)
  if (!date) throw new Error('Choose the date the new version starts.')
  const split = splitWindow(row, date, eraSpans(db))
  if (!split) throw new Error("That date isn't inside this version's time: choose a date after it starts and before it ends.")
  const t = markerTable(kind)
  const now = Date.now()
  const newId = randomUUID()
  db.transaction((tx) => {
    tx.update(t).set({ ...split.before, updatedAt: now }).where(eq(t.id, id)).run()
    tx.insert(t)
      .values({ ...copyFields(row), id: newId, campaignId: null, baseId: seriesOf(row), removed: false, ...split.after, createdAt: now, updatedAt: now } as never)
      .run()
  })
  return { before: getMarker(db, kind, id)!, after: getMarker(db, kind, newId)! }
}

/**
 * A later version that starts after the item was gone for a while (imports: `"removed": true`, then a version
 * from a later date): a copy of `id` from `from`, open-ended, in the same series.
 */
export function appendMarkerVersion(db: WorldDb, kind: MarkerKind, id: string, from: MarkerDate): MarkerRow {
  const row = getMarker(db, kind, id)
  if (!row) throw new Error('That pin or zone no longer exists.')
  if (row.campaignId !== null) throw new Error("Only the world's pins and zones have versions over time.")
  const date = normalizeMarkerDate(from)
  if (!date) throw new Error('Choose the date the new version starts.')
  const now = Date.now()
  const newId = randomUUID()
  db.insert(markerTable(kind))
    .values({ ...copyFields(row), id: newId, campaignId: null, baseId: seriesOf(row), removed: false, validFrom: date, validUntil: null, eraId: null, createdAt: now, updatedAt: now } as never)
    .run()
  return getMarker(db, kind, newId)!
}

/**
 * *Change for this campaign* (`removed` false) or *Remove from this campaign* (true): the campaign's
 * own version of a world series, a copy of the version it sees now. An existing campaign version is
 * reused (a removal of a copy keeps its edits until *Back to the world version*).
 */
export function campaignMarkerVersion(db: WorldDb, kind: MarkerKind, id: string, campaignId: string, removed: boolean): MarkerRow {
  const row = getMarker(db, kind, id)
  if (!row) throw new Error('That pin or zone no longer exists.')
  const t = markerTable(kind)
  // Already the campaign's own version: change it in place.
  if (row.campaignId === campaignId && row.baseId) {
    db.update(t).set({ removed, updatedAt: Date.now() }).where(eq(t.id, id)).run()
    return getMarker(db, kind, id)!
  }
  if (row.campaignId !== null) throw new Error('This pin or zone belongs to the campaign already.')
  const key = seriesOf(row)
  const existing = seriesRows(db, kind, key).find((r) => r.campaignId === campaignId)
  if (existing) {
    db.update(t).set({ removed, updatedAt: Date.now() }).where(eq(t.id, existing.id)).run()
    return getMarker(db, kind, existing.id)!
  }
  const now = Date.now()
  const newId = randomUUID()
  db.insert(t)
    .values({ ...copyFields(row), id: newId, campaignId, baseId: key, validFrom: null, validUntil: null, eraId: null, removed, createdAt: now, updatedAt: now } as never)
    .run()
  return getMarker(db, kind, newId)!
}

/** *Back to the world version*: drops the campaign's own version of a world series. */
export function backToWorldVersion(db: WorldDb, kind: MarkerKind, id: string): void {
  const row = getMarker(db, kind, id)
  if (!row) return
  if (row.campaignId === null || !row.baseId) throw new Error("This isn't a campaign's version of a world pin or zone.")
  const t = markerTable(kind)
  db.delete(t).where(eq(t.id, id)).run()
}

/**
 * Deletes one row and keeps its series whole: deleting a world version closes the gap (the version
 * before it lasts until this one ended); deleting the first version makes the next one first, and
 * campaign versions follow it. A world item with no other version takes its campaign copies' links
 * away (they stay as the campaigns' own items) and its removals with it.
 */
function deleteMarkerRow(db: WorldDb, kind: MarkerKind, id: string): void {
  const row = getMarker(db, kind, id)
  const t = markerTable(kind)
  if (!row) return
  db.delete(t).where(eq(t.id, id)).run()
  if (row.campaignId !== null) return
  const key = seriesOf(row)
  const eras = eraSpans(db)
  const rest = seriesRows(db, kind, key)
  const versions = seriesVersions(rest, key, eras)
  const campaignRows = rest.filter((r) => r.campaignId !== null)
  if (versions.length === 0) {
    for (const c of campaignRows) {
      if (c.removed) db.delete(t).where(eq(t.id, c.id)).run()
      else db.update(t).set({ baseId: null }).where(eq(t.id, c.id)).run()
    }
    return
  }
  // The version that ended where this one started now runs on to this one's end.
  const w = windowOf(row, eras)
  if (w.from) {
    const prev = versions.find((v) => {
      const u = windowOf(v, eras).until
      return u !== null && compareMarkerDates(u, w.from!) === 0
    })
    if (prev) db.update(t).set({ validFrom: windowOf(prev, eras).from, validUntil: w.until, eraId: null }).where(eq(t.id, prev.id)).run()
  }
  if (key === id) {
    const first = versions[0]!
    db.update(t).set({ baseId: null }).where(eq(t.id, first.id)).run()
    for (const r of rest) if (r.id !== first.id) db.update(t).set({ baseId: first.id }).where(eq(t.id, r.id)).run()
  }
}

/** An era stops dating pins and zones (deleted, or no longer an era): they keep its years as their own dates. */
function freezeEraWindows(db: WorldDb, era: Pick<HistoryEventRecord, 'id' | 'title' | 'year' | 'endYear'>): void {
  const w = windowOf({ validFrom: null, validUntil: null, eraId: era.id }, [{ id: era.id, title: era.title, year: era.year, endYear: era.endYear }])
  for (const t of [mapPins, mapZones]) db.update(t).set({ validFrom: w.from, validUntil: w.until, eraId: null }).where(eq(t.eraId, era.id)).run()
}

/** Pins (visible in this campaign on `day`) that mark an entity, with their map names. */
export function listPinsForEntity(db: WorldDb, ref: EntityRef, campaignId: string | null, day: MarkerPoint | null = null): PinLocation[] {
  const names = new Map(db.select({ id: maps.id, name: maps.name }).from(maps).all().map((m) => [m.id, m.name]))
  return shownPins(db, campaignId, day)
    .filter((p) => p.entityKind === ref.kind && p.entityId === ref.id && names.has(p.mapId))
    .map((pin) => ({ pin, mapName: names.get(pin.mapId)! }))
    .sort((a, b) => a.mapName.localeCompare(b.mapName) || a.pin.title.localeCompare(b.pin.title))
}

/* -------------------------------- links -------------------------------- */

/** Replaces the outgoing links of an entity. Self-links are ignored. */
export function syncLinks(db: WorldDb, from: EntityRef, campaignId: string | null, targets: EntityRef[]): void {
  db.transaction((tx) => {
    tx.delete(entityLinks)
      .where(and(eq(entityLinks.fromKind, from.kind), eq(entityLinks.fromId, from.id)))
      .run()
    const unique = new Map<string, EntityRef>()
    for (const t of targets) if (!(t.kind === from.kind && t.id === from.id)) unique.set(`${t.kind}:${t.id}`, t)
    if (unique.size === 0) return
    tx.insert(entityLinks)
      .values(
        [...unique.values()].map((t) => ({
          fromKind: from.kind,
          fromId: from.id,
          toKind: t.kind,
          toId: t.id,
          campaignId
        }))
      )
      .run()
  })
}

/** Entities linking to `to`: world content plus the given campaign's content. */
export function listBacklinks(db: WorldDb, to: EntityRef, campaignId: string | null): Backlink[] {
  const scope = campaignId
    ? or(isNull(entityLinks.campaignId), eq(entityLinks.campaignId, campaignId))
    : isNull(entityLinks.campaignId)
  return db
    .select({ kind: entityLinks.fromKind, id: entityLinks.fromId })
    .from(entityLinks)
    .where(and(eq(entityLinks.toKind, to.kind), eq(entityLinks.toId, to.id), scope))
    .all()
}

/** Removes an entity's outgoing links and unlinks pins that pointed at it. */
function forgetEntity(db: WorldDb, kind: EntityKind, id: string): void {
  db.delete(entityLinks)
    .where(and(eq(entityLinks.fromKind, kind), eq(entityLinks.fromId, id)))
    .run()
  db.update(mapPins)
    .set({ entityKind: null, entityId: null })
    .where(and(eq(mapPins.entityKind, kind), eq(mapPins.entityId, id)))
    .run()
  if (kind === 'wiki' || kind === 'creature' || kind === 'history') {
    // The party can no longer know about it; handouts made from it keep their content.
    if (kind !== 'history')
      db.delete(partyKnowledge)
        .where(and(eq(partyKnowledge.entityKind, kind), eq(partyKnowledge.entityId, id)))
        .run()
    db.update(handouts)
      .set({ entityKind: null, entityId: null })
      .where(and(eq(handouts.entityKind, kind), eq(handouts.entityId, id)))
      .run()
  }
  // Its lore reactions go (with their alerts); reactions to it lose the reference.
  if (kind === 'wiki' || kind === 'creature' || kind === 'quest') {
    db.delete(loreReactions)
      .where(and(eq(loreReactions.sourceKind, kind), eq(loreReactions.sourceId, id)))
      .run()
  }
  if (kind === 'wiki') {
    db.update(loreReactions)
      .set({ targetRef: null })
      .where(and(eq(loreReactions.trigger, 'item'), eq(loreReactions.targetRef, id)))
      .run()
    // Characters' renown with a deleted faction page keeps the faction's name.
    const rows = db.select({ id: characters.id, sheet: characters.sheet }).from(characters).where(sql`${characters.sheet} LIKE ${'%' + id + '%'}`).all()
    for (const r of rows) {
      const sheet = normalizeSheet(r.sheet)
      if (!sheet.renown.some((x) => x.factionId === id)) continue
      const renown = sheet.renown.map((x) => (x.factionId === id ? { ...x, factionId: null } : x))
      db.update(characters).set({ sheet: { ...sheet, renown } }).where(eq(characters.id, r.id)).run()
    }
  }
  if (kind === 'character') {
    db.delete(loreReactions)
      .where(and(eq(loreReactions.trigger, 'character'), eq(loreReactions.targetRef, id)))
      .run()
    db.update(loreAlerts).set({ characterId: null }).where(eq(loreAlerts.characterId, id)).run()
  }
}

function requireWorldId(db: WorldDb): string {
  const world = getWorldRow(db)
  if (!world) throw new Error('World row missing')
  return world.id
}

/* ------------------------------ wiki pages ------------------------------ */

export function listWikiPages(db: WorldDb): WikiPageRecord[] {
  return db.select().from(wikiPages).orderBy(asc(wikiPages.title)).all()
}

export function getWikiPage(db: WorldDb, id: string): WikiPageRecord | undefined {
  return db.select().from(wikiPages).where(eq(wikiPages.id, id)).get()
}

export function createWikiPage(db: WorldDb, input: WikiPageCreate): WikiPageRecord {
  const now = Date.now()
  const row = {
    id: randomUUID(),
    worldId: requireWorldId(db),
    type: input.type,
    title: input.title.trim() || 'Untitled',
    parentId: input.parentId ?? null,
    content: input.content ?? null,
    data: input.data ?? { fields: {} },
    tags: input.tags ?? [],
    createdAt: now,
    updatedAt: now
  }
  db.insert(wikiPages).values(row).run()
  syncLinks(db, { kind: 'wiki', id: row.id }, null, extractLinks(row.content))
  return getWikiPage(db, row.id)!
}

export function updateWikiPage(db: WorldDb, id: string, patch: WikiPagePatch): WikiPageRecord {
  if (patch.parentId && wouldCreateCycle(db, id, patch.parentId)) throw new Error('A page cannot be nested inside itself')
  db.update(wikiPages)
    .set({ ...patch, updatedAt: Date.now() })
    .where(eq(wikiPages.id, id))
    .run()
  const row = getWikiPage(db, id)
  if (!row) throw new Error(`Wiki page ${id} not found`)
  if (patch.content !== undefined) syncLinks(db, { kind: 'wiki', id }, null, extractLinks(row.content))
  return row
}

function wouldCreateCycle(db: WorldDb, id: string, parentId: string): boolean {
  let cursor: string | null = parentId
  for (let i = 0; cursor && i < 1000; i++) {
    if (cursor === id) return true
    cursor = getWikiPage(db, cursor)?.parentId ?? null
  }
  return false
}

/** Deletes a page. Child pages move up to this page's parent. */
export function deleteWikiPage(db: WorldDb, id: string): void {
  const row = getWikiPage(db, id)
  if (!row) return
  db.transaction((tx) => {
    tx.update(wikiPages).set({ parentId: row.parentId }).where(eq(wikiPages.parentId, id)).run()
    tx.delete(wikiPages).where(eq(wikiPages.id, id)).run()
    forgetEntity(tx as unknown as WorldDb, 'wiki', id)
  })
}

/* ---------------------------- world history ---------------------------- */

const toHistory = (row: typeof worldEvents.$inferSelect): HistoryEventRecord => ({ ...row, ...normalizeHistoryDates(row) })

export function listHistory(db: WorldDb): HistoryEventRecord[] {
  return db.select().from(worldEvents).orderBy(asc(worldEvents.sortOrder), asc(worldEvents.createdAt)).all().map(toHistory)
}

export function getHistoryEvent(db: WorldDb, id: string): HistoryEventRecord | undefined {
  const row = db.select().from(worldEvents).where(eq(worldEvents.id, id)).get()
  return row && toHistory(row)
}

/** An era an event names must be one of this world's eras. */
function cleanEraId(db: WorldDb, eraId: string | null, self?: string): string | null {
  if (!eraId || eraId === self) return null
  const era = db.select({ kind: worldEvents.kind }).from(worldEvents).where(eq(worldEvents.id, eraId)).get()
  return era?.kind === 'era' ? eraId : null
}

export function createHistoryEvent(db: WorldDb, input: HistoryEventCreate): HistoryEventRecord {
  const now = Date.now()
  const dates = normalizeHistoryDates(input)
  const row = {
    id: randomUUID(),
    worldId: requireWorldId(db),
    title: String(input.title ?? '').trim().slice(0, 300) || 'Untitled',
    ...dates,
    eraId: cleanEraId(db, dates.eraId),
    content: input.content ?? null,
    sortOrder: Number.isFinite(input.sortOrder) ? Math.round(input.sortOrder!) : 0,
    createdAt: now,
    updatedAt: now
  }
  db.insert(worldEvents).values(row).run()
  syncLinks(db, { kind: 'history', id: row.id }, null, extractLinks(row.content))
  return getHistoryEvent(db, row.id)!
}

export function updateHistoryEvent(db: WorldDb, id: string, patch: HistoryEventPatch): HistoryEventRecord {
  const current = getHistoryEvent(db, id)
  if (!current) throw new Error(`History entry ${id} not found`)
  const dates = normalizeHistoryDates({ ...current, ...patch })
  const clean: Partial<typeof worldEvents.$inferInsert> = { ...dates, eraId: cleanEraId(db, dates.eraId, id), updatedAt: Date.now() }
  if (patch.title !== undefined) clean.title = String(patch.title).trim().slice(0, 300) || 'Untitled'
  if (patch.content !== undefined) clean.content = patch.content
  if (patch.sortOrder !== undefined && Number.isFinite(patch.sortOrder)) clean.sortOrder = Math.round(patch.sortOrder)
  db.transaction((tx) => {
    tx.update(worldEvents).set(clean).where(eq(worldEvents.id, id)).run()
    // An era that becomes an event or a holiday no longer dates the events placed in it.
    if (current.kind === 'era' && dates.kind !== 'era') {
      tx.update(worldEvents).set({ eraId: null, precision: 'year' }).where(eq(worldEvents.eraId, id)).run()
      freezeEraWindows(tx as unknown as WorldDb, current)
    }
  })
  if (patch.content !== undefined) syncLinks(db, { kind: 'history', id }, null, extractLinks(patch.content))
  return getHistoryEvent(db, id)!
}

/** Deletes an entry; events dated only to a deleted era lose their date. */
export function deleteHistoryEvent(db: WorldDb, id: string): void {
  const current = getHistoryEvent(db, id)
  db.transaction((tx) => {
    if (current?.kind === 'era') freezeEraWindows(tx as unknown as WorldDb, current)
    tx.update(worldEvents).set({ eraId: null }).where(eq(worldEvents.eraId, id)).run()
    tx.delete(worldEvents).where(eq(worldEvents.id, id)).run()
    forgetEntity(tx as unknown as WorldDb, 'history', id)
  })
}

/* ------------------------------- creatures ------------------------------ */

const toCreature = (row: typeof creatures.$inferSelect): CreatureRecord => ({ ...row, overlay: normalizeOverlayState(row.overlay) })

export function listCreatures(db: WorldDb): CreatureRecord[] {
  return db.select().from(creatures).orderBy(asc(creatures.name)).all().map(toCreature)
}

export function getCreature(db: WorldDb, id: string): CreatureRecord | undefined {
  const row = db.select().from(creatures).where(eq(creatures.id, id)).get()
  return row && toCreature(row)
}

export function createCreature(db: WorldDb, input: CreatureCreate): CreatureRecord {
  const now = Date.now()
  const row = {
    id: randomUUID(),
    worldId: requireWorldId(db),
    kind: input.kind,
    name: input.name.trim() || 'Unnamed',
    source: input.source ?? '',
    stats: input.stats ?? null,
    roleplay: { ...emptyRoleplay(), ...input.roleplay },
    notes: input.notes ?? null,
    tags: input.tags ?? [],
    portraitPath: input.portraitPath ?? null,
    overlay: normalizeOverlayState(input.overlay),
    createdAt: now,
    updatedAt: now
  }
  db.insert(creatures).values(row).run()
  syncLinks(db, { kind: 'creature', id: row.id }, null, extractLinks(row.notes))
  return getCreature(db, row.id)!
}

export function updateCreature(db: WorldDb, id: string, patch: CreaturePatch): CreatureRecord {
  const clean = { ...patch }
  if (patch.overlay !== undefined) clean.overlay = normalizeOverlayState(patch.overlay)
  db.update(creatures)
    .set({ ...clean, updatedAt: Date.now() })
    .where(eq(creatures.id, id))
    .run()
  const row = getCreature(db, id)
  if (!row) throw new Error(`Creature ${id} not found`)
  if (patch.notes !== undefined) syncLinks(db, { kind: 'creature', id }, null, extractLinks(row.notes))
  return row
}

/** One-click clone: copies stats, roleplay, notes and tags (not the portrait file). */
export function duplicateCreature(db: WorldDb, id: string): CreatureRecord {
  const src = getCreature(db, id)
  if (!src) throw new Error(`Creature ${id} not found`)
  return createCreature(db, {
    kind: src.kind,
    name: `${src.name} (copy)`,
    source: src.source,
    stats: src.stats ? structuredClone(src.stats) : null,
    roleplay: structuredClone(src.roleplay),
    notes: src.notes ? structuredClone(src.notes) : null,
    tags: [...src.tags],
    overlay: src.overlay ? structuredClone(src.overlay) : null
  })
}

/** Deletes a creature; quests it gave keep their text but lose the giver link. */
export function deleteCreature(db: WorldDb, id: string): CreatureRecord | undefined {
  const row = getCreature(db, id)
  if (!row) return undefined
  db.transaction((tx) => {
    tx.delete(creatures).where(eq(creatures.id, id)).run()
    forgetEntity(tx as unknown as WorldDb, 'creature', id)
  })
  return row
}

/* -------------------------------- quests -------------------------------- */

export function listQuests(db: WorldDb, campaignId: string): QuestRecord[] {
  return db
    .select()
    .from(quests)
    .where(eq(quests.campaignId, campaignId))
    .orderBy(asc(quests.sortOrder), asc(quests.createdAt))
    .all()
}

export function getQuest(db: WorldDb, id: string): QuestRecord | undefined {
  return db.select().from(quests).where(eq(quests.id, id)).get()
}

function questLinks(q: { notes: RichDoc; giverId: string | null }): EntityRef[] {
  const links = extractLinks(q.notes)
  if (q.giverId) links.push({ kind: 'creature', id: q.giverId })
  return links
}

export function createQuest(db: WorldDb, campaignId: string, input: QuestCreate): QuestRecord {
  const now = Date.now()
  const count = db.$count(quests, eq(quests.campaignId, campaignId))
  const row = {
    id: randomUUID(),
    campaignId,
    title: input.title.trim() || 'Untitled quest',
    status: input.status ?? 'active',
    summary: input.summary ?? '',
    giverId: input.giverId ?? null,
    stages: input.stages ?? [],
    rewards: input.rewards ?? '',
    xp: input.xp ?? null,
    notes: input.notes ?? null,
    playerVisible: input.playerVisible ?? false,
    sortOrder: count,
    createdAt: now,
    updatedAt: now
  }
  db.insert(quests).values(row).run()
  syncLinks(db, { kind: 'quest', id: row.id }, campaignId, questLinks(row))
  return getQuest(db, row.id)!
}

export function updateQuest(db: WorldDb, id: string, patch: QuestPatch): QuestRecord {
  db.update(quests)
    .set({ ...patch, updatedAt: Date.now() })
    .where(eq(quests.id, id))
    .run()
  const row = getQuest(db, id)
  if (!row) throw new Error(`Quest ${id} not found`)
  if (patch.notes !== undefined || patch.giverId !== undefined)
    syncLinks(db, { kind: 'quest', id }, row.campaignId, questLinks(row))
  return row
}

export function deleteQuest(db: WorldDb, id: string): void {
  db.transaction((tx) => {
    tx.delete(quests).where(eq(quests.id, id)).run()
    forgetEntity(tx as unknown as WorldDb, 'quest', id)
  })
}

/* ------------------------------ characters ------------------------------ */

/** Characters from before Phase 15 have an empty sheet; reads always return a complete one. */
const withSheet = (c: CharacterRecord): CharacterRecord => ({ ...c, sheet: normalizeSheet(c.sheet), overlay: normalizeOverlayState(c.overlay) })

export function listCharacters(db: WorldDb, campaignId: string): CharacterRecord[] {
  return db
    .select()
    .from(characters)
    .where(eq(characters.campaignId, campaignId))
    .orderBy(asc(characters.sortOrder), asc(characters.createdAt))
    .all()
    .map(withSheet)
}

export function getCharacter(db: WorldDb, id: string): CharacterRecord | undefined {
  const row = db.select().from(characters).where(eq(characters.id, id)).get()
  return row && withSheet(row)
}

export function createCharacter(db: WorldDb, campaignId: string, input: CharacterCreate): CharacterRecord {
  const now = Date.now()
  const count = db.$count(characters, eq(characters.campaignId, campaignId))
  const hpMax = input.hpMax ?? 10
  const row = {
    player: '',
    species: '',
    classes: '',
    level: 1,
    ac: 10,
    hpCurrent: input.hpCurrent ?? hpMax,
    hpTemp: 0,
    speed: 30,
    initiativeBonus: 0,
    passivePerception: 10,
    passiveInsight: 10,
    passiveInvestigation: 10,
    spellSaveDc: null,
    senses: '',
    abilities: { str: 10, dex: 10, con: 10, int: 10, wis: 10, cha: 10 },
    xp: 0,
    coins: emptyCoins(),
    inspiration: false,
    exhaustion: 0,
    conditions: [],
    notes: null,
    portraitPath: null,
    ...input,
    hpMax,
    name: input.name.trim() || 'New character',
    // Slots follow the class string from the start (2014 or 2024 rules, by the campaign's rules).
    spellcasting: withAutoSlots(
      normalizeSpellcasting(input.spellcasting),
      input.classes ?? '',
      input.level ?? 1,
      spellRulesFor(getCampaign(db, campaignId)?.rules),
      homebrewCasters(listWikiPages(db))
    ),
    sheet: normalizeSheet(input.sheet),
    overlay: normalizeOverlayState(input.overlay),
    id: randomUUID(),
    campaignId,
    sortOrder: count,
    createdAt: now,
    updatedAt: now
  }
  db.insert(characters).values(row).run()
  syncLinks(db, { kind: 'character', id: row.id }, campaignId, extractLinks(row.notes))
  return getCharacter(db, row.id)!
}

export function updateCharacter(db: WorldDb, id: string, patch: CharacterPatch): CharacterRecord {
  const clean = { ...patch }
  if (patch.spellcasting !== undefined) clean.spellcasting = normalizeSpellcasting(patch.spellcasting)
  if (patch.sheet !== undefined) clean.sheet = normalizeSheet(patch.sheet)
  if (patch.overlay !== undefined) clean.overlay = normalizeOverlayState(patch.overlay)
  db.update(characters)
    .set({ ...clean, updatedAt: Date.now() })
    .where(eq(characters.id, id))
    .run()
  const row = getCharacter(db, id)
  if (!row) throw new Error(`Character ${id} not found`)
  if (patch.notes !== undefined) syncLinks(db, { kind: 'character', id }, row.campaignId, extractLinks(row.notes))
  return row
}

export function deleteCharacter(db: WorldDb, id: string): CharacterRecord | undefined {
  const row = getCharacter(db, id)
  if (!row) return undefined
  db.transaction((tx) => {
    tx.delete(characters).where(eq(characters.id, id)).run()
    forgetEntity(tx as unknown as WorldDb, 'character', id)
  })
  return row
}

/* ------------------------------ encounters ------------------------------ */

export function listEncounters(db: WorldDb, campaignId: string): EncounterRecord[] {
  return db
    .select()
    .from(encounters)
    .where(eq(encounters.campaignId, campaignId))
    .orderBy(asc(encounters.sortOrder), asc(encounters.createdAt))
    .all()
}

export function getEncounter(db: WorldDb, id: string): EncounterRecord | undefined {
  return db.select().from(encounters).where(eq(encounters.id, id)).get()
}

export function createEncounter(db: WorldDb, campaignId: string, input: EncounterCreate): EncounterRecord {
  const now = Date.now()
  const count = db.$count(encounters, eq(encounters.campaignId, campaignId))
  const row = {
    status: 'planned' as const,
    // New encounters follow the campaign's game rules (5e → 2014 DMG, 5.5e → 2024 DMG).
    rules: rulesEdition(getCampaign(db, campaignId)?.rules),
    round: 0,
    turnId: null,
    combatants: [],
    notes: null,
    xpAwarded: false,
    ...input,
    name: input.name.trim() || 'New encounter',
    id: randomUUID(),
    campaignId,
    sortOrder: count,
    createdAt: now,
    updatedAt: now
  }
  db.insert(encounters).values(row).run()
  syncLinks(db, { kind: 'encounter', id: row.id }, campaignId, encounterLinks(row))
  return getEncounter(db, row.id)!
}

/** Notes links plus the world creatures and PCs taking part. */
function encounterLinks(e: Pick<EncounterRecord, 'notes' | 'combatants'>): EntityRef[] {
  const links = extractLinks(e.notes)
  for (const c of e.combatants) {
    if (c.refId && c.kind === 'creature') links.push({ kind: 'creature', id: c.refId })
  }
  return links
}

export function updateEncounter(db: WorldDb, id: string, patch: EncounterPatch): EncounterRecord {
  db.update(encounters)
    .set({ ...patch, updatedAt: Date.now() })
    .where(eq(encounters.id, id))
    .run()
  const row = getEncounter(db, id)
  if (!row) throw new Error(`Encounter ${id} not found`)
  if (patch.notes !== undefined || patch.combatants !== undefined)
    syncLinks(db, { kind: 'encounter', id }, row.campaignId, encounterLinks(row))
  return row
}

export function deleteEncounter(db: WorldDb, id: string): void {
  db.transaction((tx) => {
    tx.delete(encounters).where(eq(encounters.id, id)).run()
    forgetEntity(tx as unknown as WorldDb, 'encounter', id)
  })
}

/* ----------------------------- random tables ----------------------------- */

export function listRandomTables(db: WorldDb): RandomTableRecord[] {
  return db.select().from(randomTables).orderBy(asc(randomTables.folder), asc(randomTables.name)).all()
}

export function getRandomTable(db: WorldDb, id: string): RandomTableRecord | undefined {
  return db.select().from(randomTables).where(eq(randomTables.id, id)).get()
}

export function createRandomTable(db: WorldDb, input: RandomTableCreate): RandomTableRecord {
  const now = Date.now()
  const row = {
    folder: '',
    description: '',
    dice: '',
    entries: [],
    ...input,
    name: input.name.trim() || 'New table',
    id: randomUUID(),
    worldId: requireWorldId(db),
    createdAt: now,
    updatedAt: now
  }
  db.insert(randomTables).values(row).run()
  return getRandomTable(db, row.id)!
}

export function updateRandomTable(db: WorldDb, id: string, patch: RandomTablePatch): RandomTableRecord {
  db.update(randomTables)
    .set({ ...patch, updatedAt: Date.now() })
    .where(eq(randomTables.id, id))
    .run()
  const row = getRandomTable(db, id)
  if (!row) throw new Error(`Random table ${id} not found`)
  return row
}

/** Deletes a table; encounter zones that rolled on it are unlinked. */
export function deleteRandomTable(db: WorldDb, id: string): void {
  db.transaction((tx) => {
    tx.delete(randomTables).where(eq(randomTables.id, id)).run()
    tx.update(mapZones).set({ randomTableId: null }).where(eq(mapZones.randomTableId, id)).run()
    forgetEntity(tx as unknown as WorldDb, 'table', id)
  })
}

/* ---------------------------------- loot --------------------------------- */

export function listLootItems(db: WorldDb, campaignId: string): LootItemRecord[] {
  return db
    .select()
    .from(lootItems)
    .where(eq(lootItems.campaignId, campaignId))
    .orderBy(asc(lootItems.sortOrder), asc(lootItems.createdAt))
    .all()
}

export function getLootItem(db: WorldDb, id: string): LootItemRecord | undefined {
  return db.select().from(lootItems).where(eq(lootItems.id, id)).get()
}

export function createLootItem(db: WorldDb, campaignId: string, input: LootItemCreate): LootItemRecord {
  const now = Date.now()
  const count = db.$count(lootItems, eq(lootItems.campaignId, campaignId))
  const row = {
    qty: 1,
    valueGp: 0,
    weightLb: 0,
    ownerId: null,
    requiresAttunement: false,
    attuned: false,
    wikiId: null,
    notes: '',
    ...input,
    name: input.name.trim() || 'Item',
    id: randomUUID(),
    campaignId,
    sortOrder: input.sortOrder ?? count,
    createdAt: now,
    updatedAt: now
  }
  db.insert(lootItems).values(row).run()
  return getLootItem(db, row.id)!
}

export function updateLootItem(db: WorldDb, id: string, patch: LootItemPatch): LootItemRecord {
  db.update(lootItems)
    .set({ ...patch, updatedAt: Date.now() })
    .where(eq(lootItems.id, id))
    .run()
  const row = getLootItem(db, id)
  if (!row) throw new Error(`Item ${id} not found`)
  return row
}

export function deleteLootItem(db: WorldDb, id: string): void {
  db.delete(lootItems).where(eq(lootItems.id, id)).run()
}

/* ----------------------------------- XP ---------------------------------- */

export function listXpAwards(db: WorldDb, campaignId: string): XpAwardRecord[] {
  return db
    .select()
    .from(xpAwards)
    .where(eq(xpAwards.campaignId, campaignId))
    .orderBy(desc(xpAwards.createdAt))
    .all()
}

/** Splits `amount` evenly (rounded down) between the recipients and logs the award. */
export function awardXp(db: WorldDb, campaignId: string, input: XpAwardCreate): XpAwardResult {
  const inCampaign = (id: string) => getCharacter(db, id)?.campaignId === campaignId
  let shares: XpShare[] | null = null
  let recipients: string[]
  let amount: number
  if (Array.isArray(input.shares)) {
    // Per-character amounts (3.5e): merge duplicates, drop unknown characters and zero shares.
    const byId = new Map<string, number>()
    for (const sh of input.shares) {
      if (typeof sh?.characterId !== 'string' || !inCampaign(sh.characterId)) continue
      const xp = Number.isFinite(sh.xp) ? Math.max(0, Math.round(sh.xp)) : 0
      byId.set(sh.characterId, (byId.get(sh.characterId) ?? 0) + xp)
    }
    shares = [...byId].filter(([, xp]) => xp > 0).map(([characterId, xp]) => ({ characterId, xp }))
    recipients = shares.map((sh) => sh.characterId)
    amount = shares.reduce((sum, sh) => sum + sh.xp, 0)
  } else {
    recipients = [...new Set(input.recipientIds)].filter(inCampaign)
    amount = Math.max(0, Math.round(input.amount))
  }
  if (recipients.length === 0) throw new Error('Choose at least one character to receive XP')
  const each = Math.floor(amount / recipients.length)
  const award: XpAwardRecord = {
    id: randomUUID(),
    campaignId,
    amount,
    each,
    reason: input.reason.trim(),
    recipientIds: recipients,
    shares,
    encounterId: input.encounterId ?? null,
    createdAt: Date.now()
  }
  db.transaction((tx) => {
    tx.insert(xpAwards).values(award).run()
    for (const id of recipients) {
      const gain = shares ? (shares.find((sh) => sh.characterId === id)?.xp ?? 0) : each
      tx.update(characters)
        .set({ xp: sql`${characters.xp} + ${gain}`, updatedAt: Date.now() })
        .where(eq(characters.id, id))
        .run()
    }
    if (award.encounterId) tx.update(encounters).set({ xpAwarded: true }).where(eq(encounters.id, award.encounterId)).run()
  })
  return { award, characters: recipients.map((id) => getCharacter(db, id)!) }
}

/** Removes an award and takes its XP back from the characters that still exist. */
export function undoXpAward(db: WorldDb, id: string): CharacterRecord[] {
  const award = db.select().from(xpAwards).where(eq(xpAwards.id, id)).get()
  if (!award) return []
  db.transaction((tx) => {
    for (const cid of award.recipientIds) {
      const loss = award.shares ? (award.shares.find((sh) => sh.characterId === cid)?.xp ?? 0) : award.each
      tx.update(characters)
        .set({ xp: sql`max(0, ${characters.xp} - ${loss})`, updatedAt: Date.now() })
        .where(eq(characters.id, cid))
        .run()
    }
    tx.delete(xpAwards).where(eq(xpAwards.id, id)).run()
    if (award.encounterId) tx.update(encounters).set({ xpAwarded: false }).where(eq(encounters.id, award.encounterId)).run()
  })
  return award.recipientIds.map((cid) => getCharacter(db, cid)).filter((c): c is CharacterRecord => !!c)
}

/* ------------------------------ map state ------------------------------ */

/** Most fog edits kept per map; older ones are merged away by the renderer's "simplify". */
export const MAX_FOG_SHAPES = 5000

export function getMapState(db: WorldDb, campaignId: string, mapId: string): MapStateRecord {
  const row = db
    .select()
    .from(mapStates)
    .where(and(eq(mapStates.campaignId, campaignId), eq(mapStates.mapId, mapId)))
    .get()
  if (!row) return { campaignId, mapId, fogEnabled: false, fog: [], partyX: null, partyY: null, doors: {}, lights: {}, updatedAt: 0 }
  return { ...row, doors: cleanStateMap(row.doors), lights: cleanStateMap(row.lights, MAX_LIGHTS) }
}


const fogNumbers = (list: unknown[]): number[] => list.filter((n): n is number => typeof n === 'number' && Number.isFinite(n)).map((n) => Math.round(n * 10) / 10)

function cleanFog(fog: FogShape[]): FogShape[] {
  return fog
    .filter((f) => (f.mode === 'reveal' || f.mode === 'hide') && ['rect', 'poly', 'stroke', 'area'].includes(f.type) && Array.isArray(f.points))
    .map((f): FogShape => {
      if (f.type === 'area') {
        // Rings are filled even-odd: dropping one would turn a hole inside out, so a shape over the limits goes whole.
        const raw = (Array.isArray(f.rings) ? f.rings : []).filter((r): r is number[] => Array.isArray(r))
        if (raw.length > FOG_AREA_MAX_RINGS || raw.some((r) => r.length > FOG_RING_MAX_NUMBERS)) return { mode: f.mode, type: 'area', points: [], rings: [] }
        const rings = raw
          .map((r) => fogNumbers(r))
          .map((r) => (r.length % 2 ? r.slice(0, -1) : r))
          .filter((r) => r.length >= 6)
        return { mode: f.mode, type: 'area', points: [], rings }
      }
      return {
        mode: f.mode,
        type: f.type,
        points: fogNumbers(f.points),
        ...(f.type === 'stroke' ? { radius: Math.max(1, Number(f.radius) || 1) } : {})
      }
    })
    .filter((f) => f.type !== 'area' || (f.rings?.length ?? 0) > 0)
    .slice(-MAX_FOG_SHAPES)
}

export function updateMapState(db: WorldDb, campaignId: string, mapId: string, patch: MapStatePatch): MapStateRecord {
  const current = getMapState(db, campaignId, mapId)
  const next = {
    ...current,
    ...patch,
    ...(patch.fog ? { fog: cleanFog(patch.fog) } : {}),
    ...(patch.doors ? { doors: cleanStateMap(patch.doors) } : {}),
    ...(patch.lights ? { lights: cleanStateMap(patch.lights, MAX_LIGHTS) } : {}),
    campaignId,
    mapId,
    updatedAt: Date.now()
  }
  db.insert(mapStates)
    .values(next)
    .onConflictDoUpdate({
      target: [mapStates.campaignId, mapStates.mapId],
      set: {
        fogEnabled: next.fogEnabled,
        fog: next.fog,
        partyX: next.partyX,
        partyY: next.partyY,
        doors: next.doors,
        lights: next.lights,
        updatedAt: next.updatedAt
      }
    })
    .run()
  return getMapState(db, campaignId, mapId)
}

/* ------------------------------- handouts ------------------------------- */

export function listHandouts(db: WorldDb, campaignId: string | null): HandoutRecord[] {
  return db
    .select()
    .from(handouts)
    .where(campaignId ? or(isNull(handouts.campaignId), eq(handouts.campaignId, campaignId)) : isNull(handouts.campaignId))
    .orderBy(asc(handouts.sortOrder), asc(handouts.createdAt))
    .all()
}

export function getHandout(db: WorldDb, id: string): HandoutRecord | undefined {
  return db.select().from(handouts).where(eq(handouts.id, id)).get()
}

export function createHandout(db: WorldDb, input: HandoutCreate & { imagePath?: string | null }): HandoutRecord {
  const world = getWorldRow(db)
  if (!world) throw new Error('World row missing')
  const now = Date.now()
  const row = {
    campaignId: null,
    text: '',
    notes: '',
    imagePath: null,
    ...input,
    title: input.title.trim() || 'Handout',
    id: randomUUID(),
    worldId: world.id,
    sortOrder: input.sortOrder ?? db.$count(handouts),
    createdAt: now,
    updatedAt: now
  }
  db.insert(handouts).values(row).run()
  return getHandout(db, row.id)!
}

export function updateHandout(db: WorldDb, id: string, patch: HandoutPatch): HandoutRecord {
  db.update(handouts)
    .set({ ...patch, updatedAt: Date.now() })
    .where(eq(handouts.id, id))
    .run()
  const row = getHandout(db, id)
  if (!row) throw new Error(`Handout ${id} not found`)
  return row
}

/** Sets the stored image of a handout (Main copies the file first). */
export function setHandoutImage(db: WorldDb, id: string, imagePath: string, kind: 'image' | 'video' = 'image'): HandoutRecord {
  db.update(handouts).set({ imagePath, kind, updatedAt: Date.now() }).where(eq(handouts.id, id)).run()
  const row = getHandout(db, id)
  if (!row) throw new Error(`Handout ${id} not found`)
  return row
}

/** Returns the deleted row so the caller can remove its image file. */
export function deleteHandout(db: WorldDb, id: string): HandoutRecord | undefined {
  const row = getHandout(db, id)
  db.delete(handouts).where(eq(handouts.id, id)).run()
  return row
}

/* ---------------------------- party knowledge ---------------------------- */

export function listKnowledge(db: WorldDb, campaignId: string): KnowledgeRecord[] {
  return db
    .select()
    .from(partyKnowledge)
    .where(eq(partyKnowledge.campaignId, campaignId))
    .orderBy(asc(partyKnowledge.sortOrder), asc(partyKnowledge.createdAt))
    .all()
}

export function getKnowledge(db: WorldDb, id: string): KnowledgeRecord | undefined {
  return db.select().from(partyKnowledge).where(eq(partyKnowledge.id, id)).get()
}

/**
 * Marks a wiki page or NPC as known to the party. Knowing it again returns the existing entry
 * (with the note updated when one is given). Discovery time defaults to the campaign's clock.
 */
export function createKnowledge(db: WorldDb, campaignId: string, input: KnowledgeCreate): KnowledgeRecord {
  if (!KNOWLEDGE_KINDS.includes(input.entityKind)) throw new Error('The party can only know wiki pages and NPCs')
  const exists = input.entityKind === 'wiki' ? getWikiPage(db, input.entityId) : getCreature(db, input.entityId)
  if (!exists) throw new Error('That entry no longer exists')
  const prev = db
    .select()
    .from(partyKnowledge)
    .where(
      and(
        eq(partyKnowledge.campaignId, campaignId),
        eq(partyKnowledge.entityKind, input.entityKind),
        eq(partyKnowledge.entityId, input.entityId)
      )
    )
    .get()
  if (prev) return input.note !== undefined ? updateKnowledge(db, prev.id, { note: input.note }) : prev
  const now = Date.now()
  const row = {
    id: randomUUID(),
    campaignId,
    entityKind: input.entityKind,
    entityId: input.entityId,
    note: input.note ?? '',
    discoveredAt: input.discoveredAt !== undefined ? input.discoveredAt : campaignClock(db, campaignId),
    sortOrder: db.$count(partyKnowledge, eq(partyKnowledge.campaignId, campaignId)),
    createdAt: now,
    updatedAt: now
  }
  db.insert(partyKnowledge).values(row).run()
  return getKnowledge(db, row.id)!
}

/** The campaign's in-game time as its clock shows it (the calendar's start before the clock is set). */
function campaignClock(db: WorldDb, campaignId: string): number | null {
  const c = getCampaign(db, campaignId)
  return c ? (c.gameTime ?? normalizeCalendar(c.calendar).start) : null
}

export function updateKnowledge(db: WorldDb, id: string, patch: KnowledgePatch): KnowledgeRecord {
  const { note, discoveredAt, sortOrder } = patch
  db.update(partyKnowledge)
    .set({ note, discoveredAt, sortOrder, updatedAt: Date.now() })
    .where(eq(partyKnowledge.id, id))
    .run()
  const row = getKnowledge(db, id)
  if (!row) throw new Error(`Knowledge entry ${id} not found`)
  return row
}

export function deleteKnowledge(db: WorldDb, id: string): void {
  db.delete(partyKnowledge).where(eq(partyKnowledge.id, id)).run()
}

/** Image files of a campaign's own handouts (removed with the campaign). */
export function campaignHandoutImages(db: WorldDb, campaignId: string): string[] {
  return db
    .select({ p: handouts.imagePath })
    .from(handouts)
    .where(eq(handouts.campaignId, campaignId))
    .all()
    .map((r) => r.p)
    .filter((p): p is string => !!p)
}

/* ---------------------------- calendar events ---------------------------- */

export function listCalendarEvents(db: WorldDb, campaignId: string): CalendarEventRecord[] {
  return db
    .select()
    .from(calendarEvents)
    .where(eq(calendarEvents.campaignId, campaignId))
    .orderBy(asc(calendarEvents.day), asc(calendarEvents.createdAt))
    .all()
}

export function getCalendarEvent(db: WorldDb, id: string): CalendarEventRecord | undefined {
  return db.select().from(calendarEvents).where(eq(calendarEvents.id, id)).get()
}

export function createCalendarEvent(db: WorldDb, campaignId: string, input: CalendarEventCreate): CalendarEventRecord {
  const now = Date.now()
  const row = {
    yearly: false,
    notes: '',
    ...input,
    title: input.title.trim() || 'Event',
    day: Math.max(0, Math.floor(input.day)),
    id: randomUUID(),
    campaignId,
    createdAt: now,
    updatedAt: now
  }
  db.insert(calendarEvents).values(row).run()
  return getCalendarEvent(db, row.id)!
}

export function updateCalendarEvent(db: WorldDb, id: string, patch: CalendarEventPatch): CalendarEventRecord {
  db.update(calendarEvents)
    .set({ ...patch, ...(patch.day !== undefined ? { day: Math.max(0, Math.floor(patch.day)) } : {}), updatedAt: Date.now() })
    .where(eq(calendarEvents.id, id))
    .run()
  const row = getCalendarEvent(db, id)
  if (!row) throw new Error(`Event ${id} not found`)
  return row
}

export function deleteCalendarEvent(db: WorldDb, id: string): void {
  db.delete(calendarEvents).where(eq(calendarEvents.id, id)).run()
}

/* -------------------------------- sessions ------------------------------- */

const emptyDoc = (): RichDoc => ({ type: 'doc', content: [{ type: 'paragraph' }] })

const toSession = (row: typeof sessions.$inferSelect): SessionRecord => ({
  ...row,
  prep: row.prep ?? emptyDoc(),
  recap: row.recap ?? emptyDoc()
})

export function listSessions(db: WorldDb, campaignId: string): SessionRecord[] {
  return db
    .select()
    .from(sessions)
    .where(eq(sessions.campaignId, campaignId))
    .orderBy(desc(sessions.number), desc(sessions.createdAt))
    .all()
    .map(toSession)
}

export function getSession(db: WorldDb, id: string): SessionRecord | undefined {
  const row = db.select().from(sessions).where(eq(sessions.id, id)).get()
  return row ? toSession(row) : undefined
}

export function createSession(db: WorldDb, campaignId: string, input: SessionCreate = {}): SessionRecord {
  const now = Date.now()
  const last = db
    .select({ n: sql<number>`max(${sessions.number})` })
    .from(sessions)
    .where(eq(sessions.campaignId, campaignId))
    .get()
  const row = {
    title: '',
    status: 'planned' as const,
    playedOn: '',
    prep: emptyDoc(),
    recap: emptyDoc(),
    startedAt: null,
    endedAt: null,
    gameStart: null,
    gameEnd: null,
    ...input,
    number: input.number ?? (last?.n ?? 0) + 1,
    id: randomUUID(),
    campaignId,
    createdAt: now,
    updatedAt: now
  }
  db.insert(sessions).values(row).run()
  return getSession(db, row.id)!
}

/** Updates a session. Going live ends any other live session of the campaign. */
export function updateSession(db: WorldDb, id: string, patch: SessionPatch): SessionRecord {
  return db.transaction((tx) => {
    const now = Date.now()
    if (patch.status === 'live') {
      const current = getSession(tx, id)
      if (current) {
        tx.update(sessions)
          .set({ status: 'done', endedAt: now, updatedAt: now })
          .where(and(eq(sessions.campaignId, current.campaignId), eq(sessions.status, 'live'), sql`${sessions.id} <> ${id}`))
          .run()
      }
    }
    tx.update(sessions)
      .set({ ...patch, updatedAt: now })
      .where(eq(sessions.id, id))
      .run()
    const row = getSession(tx, id)
    if (!row) throw new Error(`Session ${id} not found`)
    return row
  })
}

export function deleteSession(db: WorldDb, id: string): void {
  db.delete(sessions).where(eq(sessions.id, id)).run()
}

export function listSessionLog(db: WorldDb, sessionId: string): SessionLogRecord[] {
  return db.select().from(sessionLog).where(eq(sessionLog.sessionId, sessionId)).orderBy(asc(sessionLog.at)).all()
}

export function addSessionLog(db: WorldDb, input: SessionLogCreate): SessionLogRecord {
  const session = getSession(db, input.sessionId)
  if (!session) throw new Error('Session not found')
  const text = input.text.trim()
  if (!text) throw new Error('Log entry is empty')
  const row = {
    id: randomUUID(),
    sessionId: session.id,
    campaignId: session.campaignId,
    at: Date.now(),
    gameTime: input.gameTime ?? null,
    kind: input.kind,
    text: text.slice(0, 4000)
  }
  db.insert(sessionLog).values(row).run()
  return row
}

export function updateSessionLog(db: WorldDb, id: string, patch: SessionLogPatch): SessionLogRecord {
  db.update(sessionLog)
    .set({ ...patch, ...(patch.text !== undefined ? { text: patch.text.trim().slice(0, 4000) } : {}) })
    .where(eq(sessionLog.id, id))
    .run()
  const row = db.select().from(sessionLog).where(eq(sessionLog.id, id)).get()
  if (!row) throw new Error(`Log entry ${id} not found`)
  return row
}

export function deleteSessionLog(db: WorldDb, id: string): void {
  db.delete(sessionLog).where(eq(sessionLog.id, id)).run()
}

/* --------------------------------- shops --------------------------------- */

const pctClamp = (n: unknown, lo: number, hi: number, fallback: number) => {
  const v = Math.round(Number(n))
  return Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : fallback
}

function requireShop(db: WorldDb, shopId: string): WikiPageRecord {
  const page = db.select().from(wikiPages).where(eq(wikiPages.id, shopId)).get()
  if (!page || page.type !== 'shop') throw new Error('That shop no longer exists')
  return page
}

function writeShopState(db: WorldDb, state: ShopStateRecord): ShopStateRecord {
  const row = { ...state, updatedAt: Date.now() }
  db.insert(shopStates)
    .values(row)
    .onConflictDoUpdate({
      target: [shopStates.campaignId, shopStates.shopId],
      set: {
        attitudePct: row.attitudePct,
        buyPct: row.buyPct,
        buyPctSet: row.buyPctSet,
        restockDays: row.restockDays,
        lastRestock: row.lastRestock,
        sold: row.sold,
        extra: row.extra,
        updatedAt: row.updatedAt
      }
    })
    .run()
  return row
}

/** What shops pay for the party's items by default in a campaign: the shop selling rate rule, else 50 %. */
export function defaultBuyPct(db: WorldDb, campaignId: string): number {
  const campaign = getCampaign(db, campaignId)
  if (!campaign) return 50
  return activeRules(listHouseRules(db), campaign.rules, campaign.houseRulesOff).shopRates?.sellPct ?? 50
}

/**
 * A shop's state in a campaign. `now` (in-game minutes) applies a due restock: sold counts
 * reset, items bought from the party stay. A shop whose buy rate the DM didn't set pays the
 * campaign's default rate.
 */
export function getShopState(db: WorldDb, campaignId: string, shopId: string, now: number | null = null): ShopStateRecord {
  const found = db
    .select()
    .from(shopStates)
    .where(and(eq(shopStates.campaignId, campaignId), eq(shopStates.shopId, shopId)))
    .get()
  const row = found && !found.buyPctSet ? { ...found, buyPct: defaultBuyPct(db, campaignId) } : found
  const state: ShopStateRecord = row ?? {
    campaignId,
    shopId,
    attitudePct: 100,
    buyPct: defaultBuyPct(db, campaignId),
    buyPctSet: false,
    restockDays: 0,
    lastRestock: null,
    sold: {},
    extra: [],
    updatedAt: 0
  }
  if (now !== null && row) {
    if (state.lastRestock === null) return writeShopState(db, { ...state, lastRestock: now })
    if (restockDue(state.lastRestock, state.restockDays, now)) {
      const periods = Math.floor((now - state.lastRestock) / (state.restockDays * 1440))
      return writeShopState(db, { ...state, sold: {}, lastRestock: state.lastRestock + periods * state.restockDays * 1440 })
    }
  }
  return state
}

export function updateShopState(db: WorldDb, campaignId: string, shopId: string, patch: ShopStatePatch, now: number | null): ShopStateRecord {
  requireShop(db, shopId)
  const cur = getShopState(db, campaignId, shopId, now)
  return writeShopState(db, {
    ...cur,
    ...(patch.attitudePct !== undefined ? { attitudePct: pctClamp(patch.attitudePct, 10, 500, 100) } : {}),
    ...(patch.buyPct !== undefined ? { buyPct: pctClamp(patch.buyPct, 0, 200, 50), buyPctSet: true } : {}),
    ...(patch.buyPctSet === false ? { buyPct: defaultBuyPct(db, campaignId), buyPctSet: false } : {}),
    ...(patch.restockDays !== undefined ? { restockDays: pctClamp(patch.restockDays, 0, 3650, 0) } : {}),
    lastRestock: cur.lastRestock ?? now
  })
}

export function restockShop(db: WorldDb, campaignId: string, shopId: string, now: number | null): ShopStateRecord {
  requireShop(db, shopId)
  const cur = getShopState(db, campaignId, shopId, now)
  return writeShopState(db, { ...cur, sold: {}, lastRestock: now ?? cur.lastRestock })
}

export function listShopTransactions(db: WorldDb, campaignId: string, shopId: string, limit = 50): ShopTransactionRecord[] {
  return db
    .select()
    .from(shopTransactions)
    .where(and(eq(shopTransactions.campaignId, campaignId), eq(shopTransactions.shopId, shopId)))
    .orderBy(desc(shopTransactions.createdAt))
    .limit(limit)
    .all()
}

interface PurseRef {
  characterId: string | null
  coins: Coins
}

function readPurse(db: WorldDb, campaignId: string, characterId: string | null): PurseRef {
  if (characterId) {
    const c = getCharacter(db, characterId)
    if (!c || c.campaignId !== campaignId) throw new Error('That character is not in this campaign')
    return { characterId, coins: c.coins }
  }
  const camp = getCampaign(db, campaignId)
  if (!camp) throw new Error('Campaign not found')
  return { characterId: null, coins: camp.stashCoins }
}

function writePurse(db: WorldDb, campaignId: string, characterId: string | null, coins: Coins, out: Pick<ShopTradeResult, 'characters' | 'stashCoins'>) {
  if (!isValidPurse(coins)) throw new Error('Not enough coins')
  if (characterId) out.characters.push(updateCharacter(db, characterId, { coins }))
  else {
    updateCampaign(db, campaignId, { stashCoins: coins })
    out.stashCoins = coins
  }
}

function insertTransaction(db: WorldDb, t: Omit<ShopTransactionRecord, 'id' | 'createdAt' | 'undone'>): ShopTransactionRecord {
  const row: ShopTransactionRecord = { ...t, id: randomUUID(), undone: false, createdAt: Date.now() }
  db.insert(shopTransactions).values(row).run()
  return row
}

const positiveInt = (n: unknown, what: string) => {
  const v = Math.floor(Number(n))
  if (!Number.isFinite(v) || v < 1) throw new Error(`${what} must be at least 1`)
  return v
}

const priceInt = (n: unknown) => {
  const v = Math.round(Number(n))
  if (!Number.isFinite(v) || v < 0) throw new Error('Price must be zero or more')
  return v
}

/** Buys from a shop: pays from a purse (with change), adds the item to loot, runs the stock down. */
export function shopBuy(db: WorldDb, campaignId: string, input: ShopBuyInput, gameTime: number | null): ShopTradeResult {
  return db.transaction((tx) => {
    const page = requireShop(tx, input.shopId)
    const qty = positiveInt(input.qty, 'Quantity')
    const unitCp = priceInt(input.unitCp)
    const state = getShopState(tx, campaignId, input.shopId, gameTime)
    const base = (page.data.inventory ?? []).find((i) => i.id === input.itemId)
    const extra = state.extra.find((i) => i.id === input.itemId)
    const item: ShopItem | undefined = base ?? extra
    if (!item) throw new Error('That item is no longer in the shop')
    const left = base ? stockLeft(base.qty, state.sold[base.id] ?? 0) : stockLeft(extra!.qty, 0)
    if (left !== null && left < qty) throw new Error(left === 0 ? `${item.name} is sold out` : `Only ${left} ${item.name} left`)

    const total = unitCp * qty
    const purse = readPurse(tx, campaignId, input.characterId)
    const pay = payFromPurse(purse.coins, total)
    if (!pay) throw new Error('Not enough coins')
    const out: ShopTradeResult = {
      state,
      transaction: null as never,
      characters: [],
      stashCoins: null,
      loot: { upserted: [], removed: [] }
    }
    writePurse(tx, campaignId, input.characterId, pay.purse, out)

    // Stack onto the same item already carried by the buyer, else a new loot row.
    const valueGp = unitCp / 100
    const existing = tx
      .select()
      .from(lootItems)
      .where(and(eq(lootItems.campaignId, campaignId), eq(lootItems.name, item.name.trim() || 'Item')))
      .all()
      .find((l) => l.ownerId === input.characterId && !l.attuned)
    const loot = existing
      ? updateLootItem(tx, existing.id, { qty: existing.qty + qty })
      : createLootItem(tx, campaignId, { name: item.name, qty, valueGp, ownerId: input.characterId, notes: `Bought at ${page.title}` })
    out.loot.upserted.push(loot)

    const next: ShopStateRecord = base
      ? { ...state, sold: { ...state.sold, [base.id]: (state.sold[base.id] ?? 0) + qty } }
      : {
          ...state,
          extra: state.extra
            .map((x) => (x.id === extra!.id ? { ...x, qty: String(Math.max(0, (Number.parseInt(x.qty, 10) || 0) - qty)) } : x))
            .filter((x) => x.qty !== '0')
        }
    out.state = writeShopState(tx, next)
    out.transaction = insertTransaction(tx, {
      campaignId,
      shopId: page.id,
      kind: 'buy',
      itemId: item.id,
      itemName: item.name,
      qty,
      totalCp: total,
      characterId: input.characterId,
      coins: pay.delta,
      lootItemId: loot.id,
      lootSnapshot: null,
      gameTime
    })
    return out
  })
}

/** Sells party loot to a shop: coins go to the item's owner (or the stash), the shop puts it up for sale. */
export function shopSell(db: WorldDb, campaignId: string, input: ShopSellInput, gameTime: number | null): ShopTradeResult {
  return db.transaction((tx) => {
    const page = requireShop(tx, input.shopId)
    const qty = positiveInt(input.qty, 'Quantity')
    const unitCp = priceInt(input.unitCp)
    const loot = getLootItem(tx, input.lootItemId)
    if (!loot || loot.campaignId !== campaignId) throw new Error('That item is no longer with the party')
    if (qty > loot.qty) throw new Error(`The party only has ${loot.qty} ${loot.name}`)

    const total = unitCp * qty
    const delta = cpToCoins(total)
    const purse = readPurse(tx, campaignId, loot.ownerId)
    const out: ShopTradeResult = {
      state: null as never,
      transaction: null as never,
      characters: [],
      stashCoins: null,
      loot: { upserted: [], removed: [] }
    }
    writePurse(tx, campaignId, loot.ownerId, addDelta(purse.coins, delta), out)

    if (qty === loot.qty) {
      deleteLootItem(tx, loot.id)
      out.loot.removed.push(loot.id)
    } else out.loot.upserted.push(updateLootItem(tx, loot.id, { qty: loot.qty - qty }))

    const state = getShopState(tx, campaignId, page.id, gameTime)
    const price = `${Math.round(loot.valueGp * 100) / 100} gp`
    const same = state.extra.find((x) => x.name.toLowerCase() === loot.name.toLowerCase())
    const extra = same
      ? state.extra.map((x) => (x === same ? { ...x, qty: String((Number.parseInt(x.qty, 10) || 0) + qty) } : x))
      : [...state.extra, { id: randomUUID(), name: loot.name, price, qty: String(qty), notes: 'Bought from the party' }]
    out.state = writeShopState(tx, { ...state, extra })
    out.transaction = insertTransaction(tx, {
      campaignId,
      shopId: page.id,
      kind: 'sell',
      itemId: null,
      itemName: loot.name,
      qty,
      totalCp: total,
      characterId: loot.ownerId,
      coins: delta,
      lootItemId: loot.id,
      lootSnapshot: loot,
      gameTime
    })
    return out
  })
}

/** Reverses a trade: coins back, the item back, the shop's stock back. */
export function undoShopTransaction(db: WorldDb, campaignId: string, id: string): ShopTradeResult {
  return db.transaction((tx) => {
    const t = tx.select().from(shopTransactions).where(eq(shopTransactions.id, id)).get()
    if (!t || t.campaignId !== campaignId) throw new Error('Trade not found')
    if (t.undone) throw new Error('That trade was already undone')
    const page = requireShop(tx, t.shopId)
    const out: ShopTradeResult = {
      state: null as never,
      transaction: null as never,
      characters: [],
      stashCoins: null,
      loot: { upserted: [], removed: [] }
    }
    const state = getShopState(tx, campaignId, t.shopId)

    if (t.kind === 'buy') {
      const loot = t.lootItemId ? getLootItem(tx, t.lootItemId) : undefined
      if (!loot || loot.qty < t.qty) throw new Error(`The party no longer has the ${t.itemName} from this trade; change it by hand`)
      const purse = readPurse(tx, campaignId, t.characterId)
      writePurse(tx, campaignId, t.characterId, addDelta(purse.coins, t.coins, -1), out)
      if (loot.qty === t.qty) {
        deleteLootItem(tx, loot.id)
        out.loot.removed.push(loot.id)
      } else out.loot.upserted.push(updateLootItem(tx, loot.id, { qty: loot.qty - t.qty }))
      const isBase = (page.data.inventory ?? []).some((i) => i.id === t.itemId)
      const sold = { ...state.sold }
      if (isBase && t.itemId) sold[t.itemId] = Math.max(0, (sold[t.itemId] ?? 0) - t.qty)
      let extra = state.extra
      if (!isBase) {
        const cur = extra.find((x) => x.id === t.itemId)
        extra = cur
          ? extra.map((x) => (x === cur ? { ...x, qty: String((Number.parseInt(x.qty, 10) || 0) + t.qty) } : x))
          : [...extra, { id: t.itemId ?? randomUUID(), name: t.itemName, price: '', qty: String(t.qty), notes: 'Bought from the party' }]
      }
      out.state = writeShopState(tx, { ...state, sold, extra })
    } else {
      const purse = readPurse(tx, campaignId, t.characterId)
      let coins = addDelta(purse.coins, t.coins, -1)
      if (!isValidPurse(coins)) {
        // The exact coins were spent or split; take the same value with change instead.
        const pay = payFromPurse(purse.coins, t.totalCp)
        if (!pay) throw new Error('The party no longer has the coins from this sale')
        coins = pay.purse
      }
      writePurse(tx, campaignId, t.characterId, coins, out)
      const loot = t.lootItemId ? getLootItem(tx, t.lootItemId) : undefined
      if (loot) out.loot.upserted.push(updateLootItem(tx, loot.id, { qty: loot.qty + t.qty }))
      else if (t.lootSnapshot) {
        const snap = t.lootSnapshot
        const ownerOk = !snap.ownerId || getCharacter(tx, snap.ownerId)
        tx.insert(lootItems)
          .values({ ...snap, ownerId: ownerOk ? snap.ownerId : null, qty: t.qty, updatedAt: Date.now() })
          .run()
        out.loot.upserted.push(getLootItem(tx, snap.id)!)
      }
      const cur = state.extra.find((x) => x.name.toLowerCase() === t.itemName.toLowerCase())
      const extra = cur
        ? state.extra
            .map((x) => (x === cur ? { ...x, qty: String(Math.max(0, (Number.parseInt(x.qty, 10) || 0) - t.qty)) } : x))
            .filter((x) => x.qty !== '0')
        : state.extra
      out.state = writeShopState(tx, { ...state, extra })
    }
    tx.update(shopTransactions).set({ undone: true }).where(eq(shopTransactions.id, id)).run()
    out.transaction = { ...t, undone: true }
    return out
  })
}

/* ------------------------ NPC & monster tracker ------------------------ */

const finite = (n: unknown, fallback: number) => (typeof n === 'number' && Number.isFinite(n) ? n : fallback)
const point = (p: unknown) =>
  p && typeof p === 'object' && Number.isFinite((p as { x: unknown }).x) && Number.isFinite((p as { y: unknown }).y)
    ? { x: (p as { x: number }).x, y: (p as { y: number }).y }
    : null

/** Drops malformed waypoints and stops so a bad patch can't break the simulation. */
function cleanRoutine(r: Partial<TrackerRoutine> | undefined): TrackerRoutine {
  const n = normalizeRoutine(r)
  return {
    path: (Array.isArray(n.path) ? n.path : []).map(point).filter((p): p is { x: number; y: number } => !!p).slice(0, 200),
    loop: !!n.loop,
    schedule: (Array.isArray(n.schedule) ? n.schedule : [])
      .filter((s) => s && point(s))
      .slice(0, 48)
      .map((s) => ({
        id: typeof s.id === 'string' && s.id ? s.id : randomUUID(),
        minute: Math.min(1439, Math.max(0, Math.round(finite(s.minute, 0)))),
        x: s.x,
        y: s.y,
        label: String(s.label ?? '').slice(0, 120)
      })),
    anchor: point(n.anchor),
    zoneId: typeof n.zoneId === 'string' && n.zoneId ? n.zoneId : null,
    wanderRadius: Math.max(0, finite(n.wanderRadius, 60)),
    followDistance: Math.max(0, finite(n.followDistance, 15)),
    fleeBloodied: !!n.fleeBloodied
  }
}

function cleanTrackerPatch(p: TrackerPatch): TrackerPatch {
  const out: TrackerPatch = { ...p }
  if (p.mode !== undefined && !TRACKER_MODES.includes(p.mode)) delete out.mode
  if (p.x !== undefined) out.x = finite(p.x, 0)
  if (p.y !== undefined) out.y = finite(p.y, 0)
  if (p.speed !== undefined) out.speed = Math.min(5000, Math.max(0, finite(p.speed, 264)))
  if (p.progress !== undefined) out.progress = Math.max(0, finite(p.progress, 0))
  if (p.routine !== undefined) out.routine = cleanRoutine(p.routine)
  if (p.name !== undefined) out.name = p.name.trim() || 'Unnamed'
  return out
}

export function listTrackers(db: WorldDb, campaignId: string): TrackerRecord[] {
  return db.select().from(trackers).where(eq(trackers.campaignId, campaignId)).orderBy(asc(trackers.sortOrder), asc(trackers.createdAt)).all()
}

export function getTracker(db: WorldDb, id: string): TrackerRecord | undefined {
  return db.select().from(trackers).where(eq(trackers.id, id)).get()
}

export function createTracker(db: WorldDb, campaignId: string, input: TrackerCreate): TrackerRecord {
  const now = Date.now()
  const clean = cleanTrackerPatch(input)
  const row: TrackerRecord = {
    creatureId: null,
    playerLabel: '',
    color: '#ef4444',
    playerVisible: false,
    mode: 'idle',
    speed: 264,
    progress: 0,
    notes: '',
    ...clean,
    name: clean.name ?? 'New token',
    mapId: input.mapId,
    x: finite(input.x, 0),
    y: finite(input.y, 0),
    routine: cleanRoutine(input.routine),
    id: randomUUID(),
    campaignId,
    sortOrder: clean.sortOrder ?? db.select({ n: sql<number>`count(*)` }).from(trackers).where(eq(trackers.campaignId, campaignId)).get()!.n,
    createdAt: now,
    updatedAt: now
  }
  db.insert(trackers).values(row).run()
  return getTracker(db, row.id)!
}

export function updateTracker(db: WorldDb, id: string, patch: TrackerPatch): TrackerRecord {
  db.update(trackers)
    .set({ ...cleanTrackerPatch(patch), updatedAt: Date.now() })
    .where(eq(trackers.id, id))
    .run()
  const t = getTracker(db, id)
  if (!t) throw new Error('Tracker not found')
  return t
}

export function deleteTracker(db: WorldDb, id: string): void {
  db.delete(trackers).where(eq(trackers.id, id)).run()
}

function cleanSteps(steps: OperationStep[] | undefined): OperationStep[] {
  return (Array.isArray(steps) ? steps : []).slice(0, 100).map((s) => ({
    id: typeof s.id === 'string' && s.id ? s.id : randomUUID(),
    title: String(s.title ?? ''),
    dueAt: typeof s.dueAt === 'number' && Number.isFinite(s.dueAt) ? Math.max(0, Math.round(s.dueAt)) : null,
    done: !!s.done,
    firedAt: typeof s.firedAt === 'number' && Number.isFinite(s.firedAt) ? s.firedAt : null,
    notes: String(s.notes ?? '')
  }))
}

function cleanOperationPatch(p: OperationPatch): OperationPatch {
  const out: OperationPatch = { ...p }
  if (p.status !== undefined && !OPERATION_STATUSES.includes(p.status)) delete out.status
  if (p.steps !== undefined) out.steps = cleanSteps(p.steps)
  if ((p.ownerKind === null) !== (p.ownerId === null) && (p.ownerKind !== undefined || p.ownerId !== undefined)) {
    out.ownerKind = null
    out.ownerId = null
  }
  return out
}

export function listOperations(db: WorldDb, campaignId: string): OperationRecord[] {
  return db.select().from(operations).where(eq(operations.campaignId, campaignId)).orderBy(asc(operations.sortOrder), asc(operations.createdAt)).all()
}

export function getOperation(db: WorldDb, id: string): OperationRecord | undefined {
  return db.select().from(operations).where(eq(operations.id, id)).get()
}

export function createOperation(db: WorldDb, campaignId: string, input: OperationCreate): OperationRecord {
  const now = Date.now()
  const clean = cleanOperationPatch(input)
  const row: OperationRecord = {
    ownerKind: null,
    ownerId: null,
    status: 'planned',
    notes: '',
    ...clean,
    steps: cleanSteps(input.steps),
    name: (clean.name ?? '').trim() || 'New operation',
    id: randomUUID(),
    campaignId,
    sortOrder: clean.sortOrder ?? db.select({ n: sql<number>`count(*)` }).from(operations).where(eq(operations.campaignId, campaignId)).get()!.n,
    createdAt: now,
    updatedAt: now
  }
  db.insert(operations).values(row).run()
  return getOperation(db, row.id)!
}

export function updateOperation(db: WorldDb, id: string, patch: OperationPatch): OperationRecord {
  db.update(operations)
    .set({ ...cleanOperationPatch(patch), updatedAt: Date.now() })
    .where(eq(operations.id, id))
    .run()
  const o = getOperation(db, id)
  if (!o) throw new Error('Operation not found')
  return o
}

export function deleteOperation(db: WorldDb, id: string): void {
  db.delete(operations).where(eq(operations.id, id)).run()
}

/** Creature ids that are Bloodied (at or below half HP, not defeated) in the campaign's running encounter. */
export function bloodiedCreatureIds(db: WorldDb, campaignId: string): Set<string> {
  const out = new Set<string>()
  const running = db
    .select()
    .from(encounters)
    .where(and(eq(encounters.campaignId, campaignId), eq(encounters.status, 'running')))
    .all()
  for (const e of running) {
    for (const c of e.combatants) {
      if (c.kind === 'creature' && c.refId && !c.defeated && c.hpMax > 0 && c.hpCurrent <= c.hpMax / 2) out.add(c.refId)
    }
  }
  return out
}

/**
 * The clock moved from `from` to `to`: move every tracker of the campaign along its routine
 * and fire operation steps whose deadline passed. One transaction.
 */
export function tickTrackers(db: WorldDb, campaignId: string, from: number, to: number): TrackerTickResult {
  return db.transaction((tx) => {
    const result: TrackerTickResult = { trackers: [], operations: [], fired: [], fleeing: [] }
    if (!(to > from)) return result
    const list = listTrackers(tx, campaignId)
    if (list.length) {
      const mapRows = new Map(tx.select().from(maps).all().map((m) => [m.id, m]))
      const states = new Map(
        tx
          .select()
          .from(mapStates)
          .where(eq(mapStates.campaignId, campaignId))
          .all()
          .map((s) => [s.mapId, s])
      )
      const allZones = tx
        .select()
        .from(mapZones)
        .where(or(isNull(mapZones.campaignId), eq(mapZones.campaignId, campaignId)))
        .all()
        .map(toZone)
      // Routines follow the version of a zone in effect where the clock ends up.
      const zonesByMap = routineZones(allZones, campaignId, campaignDay(tx as unknown as WorldDb, campaignId, to), eraSpans(tx as unknown as WorldDb))
      const bloodied = bloodiedCreatureIds(tx, campaignId)
      const now = Date.now()
      for (const t of list) {
        const map = mapRows.get(t.mapId)
        if (!map) continue
        const st = states.get(t.mapId)
        const party = st && st.partyX !== null && st.partyY !== null ? { x: st.partyX, y: st.partyY } : null
        const next = stepTracker(t, from, to, {
          map,
          party,
          zones: zonesByMap.get(t.mapId) ?? {},
          bloodied: !!t.creatureId && bloodied.has(t.creatureId)
        })
        if (next.fleeing) result.fleeing.push(t.id)
        if (next.x === t.x && next.y === t.y && next.progress === t.progress) continue
        tx.update(trackers).set({ x: next.x, y: next.y, progress: next.progress, updatedAt: now }).where(eq(trackers.id, t.id)).run()
        result.trackers.push({ ...t, x: next.x, y: next.y, progress: next.progress, updatedAt: now })
      }
    }

    const ops = listOperations(tx, campaignId)
    result.fired = dueSteps(ops, from, to)
    const byOp = new Map<string, Set<string>>()
    for (const f of result.fired) byOp.set(f.operationId, (byOp.get(f.operationId) ?? new Set()).add(f.stepId))
    for (const op of ops) {
      const ids = byOp.get(op.id)
      if (!ids) continue
      const steps = op.steps.map((s) => (ids.has(s.id) ? { ...s, firedAt: s.dueAt } : s))
      result.operations.push(updateOperation(tx, op.id, { steps, status: op.status === 'planned' ? 'active' : op.status }))
    }
    return result
  })
}

/* ----------------------------- lore reactions ----------------------------- */

const cleanText = (v: unknown, max: number) => (typeof v === 'string' ? v.trim().slice(0, max) : '')

/**
 * Which campaign a reaction belongs to: a quest's, or the character's it is about; null (world
 * content) otherwise. Throws when the source or the character doesn't exist.
 */
function reactionScope(db: WorldDb, r: Pick<LoreReactionRecord, 'sourceKind' | 'sourceId' | 'trigger' | 'targetRef'>): string | null {
  let campaignId: string | null = null
  if (r.sourceKind === 'quest') {
    const q = getQuest(db, r.sourceId)
    if (!q) throw new Error('That quest no longer exists.')
    campaignId = q.campaignId
  } else if (r.sourceKind === 'wiki' ? !getWikiPage(db, r.sourceId) : !getCreature(db, r.sourceId)) {
    throw new Error('That entry no longer exists.')
  }
  if (r.trigger === 'character') {
    const c = r.targetRef ? getCharacter(db, r.targetRef) : undefined
    if (!c) throw new Error('Choose a player character for this reaction.')
    if (campaignId && campaignId !== c.campaignId) throw new Error('That character plays in another campaign than the quest.')
    campaignId = c.campaignId
  }
  return campaignId
}

function cleanReaction<T extends LoreReactionPatch>(patch: T): T {
  const out = { ...patch }
  if (out.trigger !== undefined && !(REACTION_TRIGGERS as readonly string[]).includes(out.trigger)) throw new Error('Unknown reaction trigger')
  if (out.attitude !== undefined && !(ATTITUDES as readonly string[]).includes(out.attitude)) out.attitude = 'other'
  if (out.target !== undefined) out.target = cleanText(out.target, 200)
  if (out.reaction !== undefined) out.reaction = cleanText(out.reaction, 2000)
  if (out.check !== undefined) out.check = cleanText(out.check, 200)
  if (out.targetRef !== undefined) out.targetRef = typeof out.targetRef === 'string' && out.targetRef ? out.targetRef.slice(0, 200) : null
  if (out.muted !== undefined) out.muted = !!out.muted
  return out
}

/** World reactions plus the campaign's own (only world ones on the World Hub). */
export function listReactions(db: WorldDb, campaignId: string | null): LoreReactionRecord[] {
  return db
    .select()
    .from(loreReactions)
    .where(campaignId ? or(isNull(loreReactions.campaignId), eq(loreReactions.campaignId, campaignId)) : isNull(loreReactions.campaignId))
    .orderBy(asc(loreReactions.sortOrder), asc(loreReactions.createdAt))
    .all()
}

export function getReaction(db: WorldDb, id: string): LoreReactionRecord | undefined {
  return db.select().from(loreReactions).where(eq(loreReactions.id, id)).get()
}

export function createReaction(db: WorldDb, input: LoreReactionCreate): LoreReactionRecord {
  if (!(REACTION_SOURCES as readonly string[]).includes(input.sourceKind)) throw new Error('Unknown reaction source')
  const clean = cleanReaction({ attitude: 'other' as const, reaction: '', check: '', targetRef: null, muted: false, ...input })
  const base = { sourceKind: input.sourceKind, sourceId: String(input.sourceId), trigger: clean.trigger ?? input.trigger, targetRef: clean.targetRef ?? null }
  if (!clean.target && base.trigger !== 'character') throw new Error('Say what the reaction is to.')
  const now = Date.now()
  const row = {
    ...clean,
    ...base,
    target: clean.target ?? '',
    id: randomUUID(),
    worldId: requireWorldId(db),
    campaignId: reactionScope(db, base),
    sortOrder: input.sortOrder ?? db.$count(loreReactions),
    createdAt: now,
    updatedAt: now
  }
  db.insert(loreReactions).values(row).run()
  return getReaction(db, row.id)!
}

export function updateReaction(db: WorldDb, id: string, patch: LoreReactionPatch): LoreReactionRecord {
  const current = getReaction(db, id)
  if (!current) throw new Error('That reaction no longer exists.')
  const clean = cleanReaction(patch)
  const next = { ...current, ...clean }
  const campaignId = clean.trigger !== undefined || clean.targetRef !== undefined ? reactionScope(db, next) : current.campaignId
  db.update(loreReactions)
    .set({ ...clean, campaignId, updatedAt: Date.now() })
    .where(eq(loreReactions.id, id))
    .run()
  return getReaction(db, id)!
}

export function deleteReaction(db: WorldDb, id: string): void {
  db.delete(loreReactions).where(eq(loreReactions.id, id)).run()
}

/** The campaign's Lore inbox, newest first. */
export function listLoreAlerts(db: WorldDb, campaignId: string, limit = 200): LoreAlertRecord[] {
  return db.select().from(loreAlerts).where(eq(loreAlerts.campaignId, campaignId)).orderBy(desc(loreAlerts.createdAt)).limit(limit).all()
}

/** Records reactions that came up in play, with the live session and the campaign clock. */
export function addLoreAlerts(db: WorldDb, campaignId: string, inputs: LoreAlertCreate[]): LoreAlertRecord[] {
  const campaign = getCampaign(db, campaignId)
  if (!campaign) throw new Error('No campaign is open')
  const live = db
    .select({ id: sessions.id })
    .from(sessions)
    .where(and(eq(sessions.campaignId, campaignId), eq(sessions.status, 'live')))
    .get()
  const visible = new Set(listReactions(db, campaignId).map((r) => r.id))
  const now = Date.now()
  const rows = inputs
    .filter((a) => a && visible.has(a.reactionId) && (LORE_CONTEXTS as readonly string[]).includes(a.context))
    .slice(0, 50)
    .map((a, i) => ({
      id: randomUUID(),
      campaignId,
      reactionId: a.reactionId,
      characterId: typeof a.characterId === 'string' && a.characterId ? a.characterId : null,
      context: a.context,
      detail: cleanText(a.detail, 300),
      sessionId: live?.id ?? null,
      gameTime: campaign.gameTime,
      dismissed: false,
      createdAt: now + i
    }))
  if (rows.length) db.insert(loreAlerts).values(rows).run()
  return rows
}

/** Dismisses alerts (all of the campaign's when `ids` is null). */
export function dismissLoreAlerts(db: WorldDb, campaignId: string, ids: string[] | null): void {
  const scope = eq(loreAlerts.campaignId, campaignId)
  if (ids === null) {
    db.update(loreAlerts).set({ dismissed: true }).where(scope).run()
    return
  }
  for (const id of ids) db.update(loreAlerts).set({ dismissed: true }).where(and(scope, eq(loreAlerts.id, id))).run()
}

/* ------------------------------ house rules ------------------------------ */

const cleanRuleText = (v: unknown, max: number) => (typeof v === 'string' ? v.replace(/\r\n?/g, '\n').trim().slice(0, max) : '')

function toHouseRule(row: typeof houseRules.$inferSelect): HouseRuleRecord {
  const kind = isHouseRuleKind(row.kind) ? row.kind : 'reference'
  return { ...row, kind, params: normalizeParams(kind, row.params), editions: normalizeEditions(row.editions) }
}

export function listHouseRules(db: WorldDb): HouseRuleRecord[] {
  return db.select().from(houseRules).orderBy(asc(houseRules.sortOrder), asc(houseRules.createdAt)).all().map(toHouseRule)
}

export function getHouseRule(db: WorldDb, id: string): HouseRuleRecord | undefined {
  const row = db.select().from(houseRules).where(eq(houseRules.id, id)).get()
  return row && toHouseRule(row)
}

export function createHouseRule(db: WorldDb, input: HouseRuleCreate): HouseRuleRecord {
  if (!isHouseRuleKind(input.kind)) throw new Error(`Unknown house rule: ${String(input.kind)}`)
  const meta = HOUSE_RULE_META[input.kind]
  const now = Date.now()
  const row = {
    id: randomUUID(),
    worldId: requireWorldId(db),
    kind: input.kind,
    title: cleanRuleText(input.title, 200) || meta.title,
    text: input.text === undefined ? meta.text : cleanRuleText(input.text, 20000),
    params: normalizeParams(input.kind, input.params),
    editions: input.editions === undefined ? [...meta.editions] : normalizeEditions(input.editions),
    enabled: input.enabled ?? true,
    sortOrder: db.$count(houseRules),
    createdAt: now,
    updatedAt: now
  }
  db.insert(houseRules).values(row).run()
  return getHouseRule(db, row.id)!
}

export function updateHouseRule(db: WorldDb, id: string, patch: HouseRulePatch): HouseRuleRecord {
  const current = getHouseRule(db, id)
  if (!current) throw new Error('That house rule no longer exists.')
  const clean: HouseRulePatch = {}
  if (patch.title !== undefined) clean.title = cleanRuleText(patch.title, 200) || current.title
  if (patch.text !== undefined) clean.text = cleanRuleText(patch.text, 20000)
  if (patch.params !== undefined) clean.params = normalizeParams(current.kind, patch.params)
  if (patch.editions !== undefined) clean.editions = normalizeEditions(patch.editions)
  if (patch.enabled !== undefined) clean.enabled = !!patch.enabled
  if (patch.sortOrder !== undefined && Number.isFinite(patch.sortOrder)) clean.sortOrder = Math.round(patch.sortOrder)
  db.update(houseRules)
    .set({ ...clean, updatedAt: Date.now() })
    .where(eq(houseRules.id, id))
    .run()
  return getHouseRule(db, id)!
}

export function deleteHouseRule(db: WorldDb, id: string): void {
  db.delete(houseRules).where(eq(houseRules.id, id)).run()
}

/* --------------------------- species adjustment overlays --------------------------- */

function toOverlay(row: typeof speciesOverlays.$inferSelect): SpeciesOverlayRecord {
  return { ...row, definition: validateOverlay(row.definition).overlay ?? row.definition }
}

export function listSpeciesOverlays(db: WorldDb): SpeciesOverlayRecord[] {
  return db.select().from(speciesOverlays).orderBy(asc(speciesOverlays.name)).all().map(toOverlay)
}

export function getSpeciesOverlay(db: WorldDb, id: string): SpeciesOverlayRecord | undefined {
  const row = db.select().from(speciesOverlays).where(eq(speciesOverlays.id, id)).get()
  return row && toOverlay(row)
}

export function getSpeciesOverlayByKey(db: WorldDb, key: string): SpeciesOverlayRecord | undefined {
  const row = db.select().from(speciesOverlays).where(eq(speciesOverlays.key, key)).get()
  return row && toOverlay(row)
}

/** Checks a definition and throws with the problems when the format refuses it. */
export function checkedOverlay(raw: unknown): SpeciesOverlayDefinition {
  const r = validateOverlay(raw)
  if (!r.overlay) throw new Error(`This overlay doesn't match ${'realmforge.species_overlay/1'}:\n${r.errors.slice(0, 12).join('\n')}`)
  return r.overlay
}

/**
 * Saves an overlay pack entry: replaces the world's overlay with the same id (characters keep
 * pointing at it) or adds a new one. Returns the row and whether it replaced one.
 */
export function saveSpeciesOverlay(db: WorldDb, raw: unknown): { overlay: SpeciesOverlayRecord; replaced: boolean } {
  const definition = checkedOverlay(raw)
  const now = Date.now()
  const existing = getSpeciesOverlayByKey(db, definition.id)
  if (existing) {
    db.update(speciesOverlays).set({ name: definition.name, definition, updatedAt: now }).where(eq(speciesOverlays.id, existing.id)).run()
    return { overlay: getSpeciesOverlay(db, existing.id)!, replaced: true }
  }
  const row = { id: randomUUID(), worldId: requireWorldId(db), key: definition.id, name: definition.name, definition, createdAt: now, updatedAt: now }
  db.insert(speciesOverlays).values(row).run()
  return { overlay: getSpeciesOverlay(db, row.id)!, replaced: false }
}

/**
 * Replaces an overlay's definition (edited JSON). Changing its id is refused while it would
 * clash with another overlay; characters that used the old id are moved to the new one.
 */
export function updateSpeciesOverlay(db: WorldDb, id: string, raw: unknown): SpeciesOverlayRecord {
  const current = getSpeciesOverlay(db, id)
  if (!current) throw new Error('That overlay no longer exists.')
  const definition = checkedOverlay(raw)
  const clash = getSpeciesOverlayByKey(db, definition.id)
  if (clash && clash.id !== id) throw new Error(`Another overlay already uses the id “${definition.id}”.`)
  return db.transaction((tx) => {
    tx.update(speciesOverlays).set({ key: definition.id, name: definition.name, definition, updatedAt: Date.now() }).where(eq(speciesOverlays.id, id)).run()
    if (definition.id !== current.key) renameOverlayKey(tx as unknown as WorldDb, current.key, definition.id)
    return getSpeciesOverlay(tx as unknown as WorldDb, id)!
  })
}

/** Points every character and creature (and monsters in encounters) at a renamed overlay id. */
function renameOverlayKey(db: WorldDb, from: string, to: string) {
  for (const c of db.select().from(characters).all()) {
    if (c.overlay?.overlayId === from) db.update(characters).set({ overlay: { ...c.overlay, overlayId: to } }).where(eq(characters.id, c.id)).run()
  }
  for (const c of db.select().from(creatures).all()) {
    if (c.overlay?.overlayId === from) db.update(creatures).set({ overlay: { ...c.overlay, overlayId: to } }).where(eq(creatures.id, c.id)).run()
  }
  for (const e of db.select().from(encounters).all()) {
    if (!e.combatants.some((x) => x.overlay?.overlayId === from)) continue
    const combatants = e.combatants.map((x) => (x.overlay?.overlayId === from ? { ...x, overlay: { ...x.overlay, overlayId: to } } : x))
    db.update(encounters).set({ combatants }).where(eq(encounters.id, e.id)).run()
  }
}

/** Deletes an overlay. Characters keep their overlay state, so re-importing the pack brings it back. */
export function deleteSpeciesOverlay(db: WorldDb, id: string): void {
  db.delete(speciesOverlays).where(eq(speciesOverlays.id, id)).run()
}

/**
 * The clock moved from `from` to `to` (minutes): runs the exhaustion clock of every character
 * of the campaign whose overlay has one. NPC overlays are world content and are set by hand.
 */
export function tickOverlayClocks(db: WorldDb, campaignId: string, from: number, to: number): Required<Pick<TrackerTickResult, 'characters' | 'overlayEvents'>> {
  const out: Required<Pick<TrackerTickResult, 'characters' | 'overlayEvents'>> = { characters: [], overlayEvents: [] }
  if (!(to > from)) return out
  const bearers = listCharacters(db, campaignId).filter((c) => c.overlay)
  if (!bearers.length) return out
  const defs = new Map(listSpeciesOverlays(db).map((o) => [o.key, o.definition]))
  const campaign = getCampaign(db, campaignId)
  const maxScore = abilityScoreMax(campaign ? activeRules(listHouseRules(db), campaign.rules, campaign.houseRulesOff) : noRules(), 'pc')
  return db.transaction((tx) => {
    const now = Date.now()
    for (const c of bearers) {
      const def = defs.get(c.overlay!.overlayId)
      const clock = def?.exhaustionClock
      const timedGain = !!def?.resourcePool?.gain?.everyHours
      if (!def || (!clock && !timedGain)) continue
      let state = c.overlay!
      if (clock) {
        const r = stepOverlayClock(clock, state, to - from)
        state = r.state
        for (const e of r.events) {
          out.overlayEvents.push({
            characterId: c.id,
            name: c.name,
            text: `${c.name}: ${clockEventText(clock.name, e, clock)}`,
            serious: e.kind === 'fatal' || e.kind === 'stasis' || e.kind === 'dying'
          })
        }
      }
      // The resource pool's timed gain; a release past the cap is said (and rolled) like in combat.
      if (timedGain) {
        const r = poolTimeStep(def, state, to - from, { abilities: c.abilities, level: c.level, maxScore })
        state = r.state
        for (const points of r.overflows) {
          const o = overflowResult(r.view, c.name, points)
          if (o) out.overlayEvents.push({ characterId: c.id, name: c.name, text: o.text, serious: true })
        }
      }
      tx.update(characters).set({ overlay: state, updatedAt: now }).where(eq(characters.id, c.id)).run()
      out.characters.push({ ...c, overlay: state, updatedAt: now })
    }
    return out
  })
}

/* ------------------------------- gathering ------------------------------- */

const wholeIn = (v: unknown, min: number, max: number) => {
  const n = Math.round(Number(v))
  return Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : min
}

export function listGatheringFinds(db: WorldDb, campaignId: string): GatheringFindRecord[] {
  return db.select().from(gatheringFinds).where(eq(gatheringFinds.campaignId, campaignId)).orderBy(desc(gatheringFinds.foundAt), desc(gatheringFinds.createdAt)).all()
}

/** Gains for characters of this campaign only, with sane numbers. */
function cleanGains(db: WorldDb, campaignId: string, raw: unknown): ProfessionGain[] {
  if (!Array.isArray(raw)) return []
  const out: ProfessionGain[] = []
  for (const g of raw.slice(0, 40)) {
    const r = (g && typeof g === 'object' ? g : {}) as Record<string, unknown>
    const characterId = typeof r.characterId === 'string' ? r.characterId : ''
    const profession = typeof r.profession === 'string' ? r.profession.trim().slice(0, 80) : ''
    if (!characterId || !profession || getCharacter(db, characterId)?.campaignId !== campaignId) continue
    const xp = wholeIn(r.xp, -100000000, 100000000)
    const fieldMinutes = wholeIn(r.fieldMinutes, -100000000, 100000000)
    if (xp || fieldMinutes) out.push({ characterId, profession, xp, fieldMinutes })
  }
  return out
}

/** Adds (sign 1) or takes back (sign -1) profession XP and field time on the characters' sheets. */
function applyGains(db: WorldDb, gains: readonly ProfessionGain[], sign: 1 | -1): CharacterRecord[] {
  const byChar = new Map<string, ProfessionGain[]>()
  for (const g of gains) byChar.set(g.characterId, [...(byChar.get(g.characterId) ?? []), g])
  const out: CharacterRecord[] = []
  for (const [id, list] of byChar) {
    const c = getCharacter(db, id)
    if (!c) continue
    const professions = [...c.sheet.professions]
    for (const g of list) {
      const i = professions.findIndex((p) => p.name.toLowerCase() === g.profession.toLowerCase())
      if (i < 0 && sign < 0) continue
      const p = i >= 0 ? professions[i]! : newCharacterProfession(g.profession, null)
      const next = { ...p, xp: Math.max(0, p.xp + sign * g.xp), fieldMinutes: Math.max(0, p.fieldMinutes + sign * g.fieldMinutes) }
      if (i >= 0) professions[i] = next
      else professions.push(next)
    }
    out.push(updateCharacter(db, id, { sheet: { ...c.sheet, professions } }))
  }
  return out
}

/**
 * Records a successful search and its gather in one transaction: the units go into loot (stacked
 * onto the same item the holder already has), profession XP and field time onto the sheets.
 */
/** Records a find at the campaign clock as shown (the calendar start while the clock is unset). */
export function recordGather(db: WorldDb, campaignId: string, input: GatherInput): GatherResult {
  return db.transaction((tx) => {
    const resource = String(input.resource ?? '').trim().slice(0, 120)
    if (!resource) throw new Error('Name the resource')
    const units = wholeIn(input.units, 0, 100000)
    const character = input.characterId ? getCharacter(tx, input.characterId) : undefined
    const characterId = character?.campaignId === campaignId ? character.id : null
    const mapId = input.mapId && tx.select({ id: maps.id }).from(maps).where(eq(maps.id, input.mapId)).get() ? input.mapId : null
    const out: GatherResult = { find: null as never, characters: [], loot: { upserted: [], removed: [] } }
    let lootId: string | null = null
    if (units > 0) {
      const owner = input.carry ? characterId : null
      const existing = tx
        .select()
        .from(lootItems)
        .where(and(eq(lootItems.campaignId, campaignId), eq(lootItems.name, resource)))
        .all()
        .find((l) => l.ownerId === owner && !l.attuned)
      const loot = existing
        ? updateLootItem(tx, existing.id, { qty: existing.qty + units })
        : createLootItem(tx, campaignId, { name: resource, qty: units, ownerId: owner, notes: 'Gathered' })
      out.loot.upserted.push(loot)
      lootId = loot.id
    }
    const gains = cleanGains(tx, campaignId, input.gains)
    out.characters = applyGains(tx, gains, 1)
    const now = Date.now()
    const row: GatheringFindRecord = {
      id: randomUUID(),
      campaignId,
      mapId,
      zoneId: typeof input.zoneId === 'string' && input.zoneId ? input.zoneId : null,
      areaKey: String(input.areaKey ?? 'map').slice(0, 80) || 'map',
      resource,
      tier: String(input.tier ?? '').slice(0, 60),
      profession: String(input.profession ?? '').trim().slice(0, 80),
      characterId,
      units,
      minutes: wholeIn(input.minutes, 0, 1000000),
      gains,
      lootId,
      lootQty: lootId ? units : 0,
      foundAt: wholeIn(campaignClock(tx, campaignId) ?? 0, 0, Number.MAX_SAFE_INTEGER),
      note: String(input.note ?? '').slice(0, 300),
      createdAt: now,
      updatedAt: now
    }
    tx.insert(gatheringFinds).values(row).run()
    out.find = row
    return out
  })
}

/** Takes a find back: its units out of loot, its XP and field time off the sheets. The clock stays. */
export function undoGather(db: WorldDb, campaignId: string, id: string): GatherResult {
  return db.transaction((tx) => {
    const find = tx.select().from(gatheringFinds).where(eq(gatheringFinds.id, id)).get()
    if (!find || find.campaignId !== campaignId) throw new Error('That find is already gone')
    const out: GatherResult = { find, characters: [], loot: { upserted: [], removed: [] } }
    const loot = find.lootId ? getLootItem(tx, find.lootId) : undefined
    if (loot && loot.campaignId === campaignId && find.lootQty > 0) {
      const qty = loot.qty - find.lootQty
      if (qty > 0) out.loot.upserted.push(updateLootItem(tx, loot.id, { qty }))
      else {
        deleteLootItem(tx, loot.id)
        out.loot.removed.push(loot.id)
      }
    }
    out.characters = applyGains(tx, find.gains, -1)
    tx.delete(gatheringFinds).where(eq(gatheringFinds.id, id)).run()
    return out
  })
}

/** Profession XP or field time outside a find (study sessions, searches that found nothing). */
export function addProfessionGains(db: WorldDb, campaignId: string, gains: ProfessionGain[]): CharacterRecord[] {
  return db.transaction((tx) => applyGains(tx, cleanGains(tx, campaignId, gains), 1))
}

/* -------------------------------- crafting ------------------------------- */

export function listCraftingProjects(db: WorldDb, campaignId: string): CraftingProjectRecord[] {
  return db
    .select()
    .from(craftingProjects)
    .where(eq(craftingProjects.campaignId, campaignId))
    .orderBy(desc(craftingProjects.startedAt), desc(craftingProjects.createdAt))
    .all()
}

function getCraftingProject(db: WorldDb, campaignId: string, id: string): CraftingProjectRecord {
  const p = db.select().from(craftingProjects).where(eq(craftingProjects.id, id)).get()
  if (!p || p.campaignId !== campaignId) throw new Error('That project is already gone')
  return p
}

/** The campaign's crafting rule (the catalogue defaults when it has none). */
function craftingRulesFor(db: WorldDb, campaignId: string): CraftingParams {
  const c = getCampaign(db, campaignId)
  return (c && activeRules(listHouseRules(db), c.rules, c.houseRulesOff).crafting) || defaultCrafting()
}

const emptyCraftResult = (): CraftResult => ({ projects: [], removed: [], characters: [], loot: { upserted: [], removed: [] } })

function noteLoot(out: CraftResult, rec: LootItemRecord): void {
  out.loot.upserted = [...out.loot.upserted.filter((l) => l.id !== rec.id), rec]
  out.loot.removed = out.loot.removed.filter((id) => id !== rec.id)
}

function noteLootGone(out: CraftResult, id: string): void {
  out.loot.upserted = out.loot.upserted.filter((l) => l.id !== id)
  if (!out.loot.removed.includes(id)) out.loot.removed.push(id)
}

function noteCharacters(out: CraftResult, list: CharacterRecord[]): void {
  for (const c of list) out.characters = [...out.characters.filter((x) => x.id !== c.id), c]
}

const lootSnapshot = (l: LootItemRecord): LootItemCreate => ({
  name: l.name,
  qty: l.qty,
  valueGp: l.valueGp,
  weightLb: l.weightLb,
  ownerId: l.ownerId,
  requiresAttunement: l.requiresAttunement,
  attuned: false,
  wikiId: l.wikiId,
  notes: l.notes
})

/** Puts items into loot, stacked onto the item of that name the holder already has. */
function putLoot(tx: WorldDb, campaignId: string, item: LootItemCreate, qty: number, out: CraftResult): CraftOutput | null {
  if (qty <= 0) return null
  const ownerId = item.ownerId ?? null
  const existing = tx
    .select()
    .from(lootItems)
    .where(and(eq(lootItems.campaignId, campaignId), eq(lootItems.name, item.name)))
    .all()
    .find((l) => l.ownerId === ownerId && !l.attuned)
  const ownerOk = !ownerId || getCharacter(tx, ownerId)?.campaignId === campaignId
  const rec = existing
    ? updateLootItem(tx, existing.id, { qty: existing.qty + qty })
    : createLootItem(tx, campaignId, { ...item, ownerId: ownerOk ? ownerId : null, wikiId: item.wikiId && getWikiPage(tx, item.wikiId) ? item.wikiId : null, qty })
  noteLoot(out, rec)
  return { lootId: rec.id, name: rec.name, qty }
}

/** Takes what a project put into loot back out (as much of it as is still there). */
function takeOutputs(tx: WorldDb, campaignId: string, outputs: readonly CraftOutput[], out: CraftResult): void {
  for (const o of outputs) {
    const l = getLootItem(tx, o.lootId)
    if (!l || l.campaignId !== campaignId) continue
    const qty = l.qty - o.qty
    if (qty > 0) noteLoot(out, updateLootItem(tx, l.id, { qty }))
    else {
      deleteLootItem(tx, l.id)
      noteLootGone(out, l.id)
    }
  }
}

/** Gives taken materials back (`qtys[i]` of each): onto their loot row, or a row like the one used up. */
function returnMaterials(tx: WorldDb, campaignId: string, materials: readonly CraftMaterial[], qtys: readonly number[], out: CraftResult): CraftOutput[] {
  const outputs: CraftOutput[] = []
  materials.forEach((m, i) => {
    const qty = Math.max(0, Math.round(qtys[i] ?? 0))
    if (!m.lootId || qty <= 0) return
    const l = getLootItem(tx, m.lootId)
    if (l && l.campaignId === campaignId) {
      noteLoot(out, updateLootItem(tx, l.id, { qty: l.qty + qty }))
      outputs.push({ lootId: l.id, name: l.name, qty })
      return
    }
    const o = putLoot(tx, campaignId, m.item ?? { name: m.name }, qty, out)
    if (o) outputs.push(o)
  })
  return outputs
}

/** Takes materials out of loot, refusing before anything changes if a row is gone or short. */
function takeMaterials(tx: WorldDb, campaignId: string, raw: unknown, out: CraftResult): CraftMaterial[] {
  const list = (Array.isArray(raw) ? raw.slice(0, 40) : []).map((m) => {
    const r = (m && typeof m === 'object' ? m : {}) as Record<string, unknown>
    return {
      name: String(r.name ?? '').trim().slice(0, 120),
      lootId: typeof r.lootId === 'string' && r.lootId ? r.lootId : null,
      qty: wholeIn(r.qty, 0, 1000000)
    }
  })
  const need = new Map<string, number>()
  for (const m of list) if (m.lootId && m.qty > 0) need.set(m.lootId, (need.get(m.lootId) ?? 0) + m.qty)
  for (const [id, qty] of need) {
    const l = getLootItem(tx, id)
    if (!l || l.campaignId !== campaignId) throw new Error('A material is no longer in the loot')
    if (l.qty < qty) throw new Error(`Not enough ${l.name}: ${l.qty} of ${qty}`)
  }
  return list.map((m) => {
    if (!m.lootId || m.qty <= 0) return { name: m.name || 'Material', lootId: null, qty: m.qty, item: null }
    const l = getLootItem(tx, m.lootId)!
    const item = lootSnapshot(l)
    if (l.qty > m.qty) noteLoot(out, updateLootItem(tx, l.id, { qty: l.qty - m.qty }))
    else {
      deleteLootItem(tx, l.id)
      noteLootGone(out, l.id)
    }
    return { name: m.name || l.name, lootId: l.id, qty: m.qty, item }
  })
}

const CRAFT_MODES = ['normal', 'advantage', 'disadvantage'] as const

function cleanCheck(raw: unknown): CraftCheck | null {
  if (!raw || typeof raw !== 'object') return null
  const r = raw as Record<string, unknown>
  const kept = wholeIn(r.kept, 1, 20)
  const bonus = wholeIn(r.bonus, -1000, 1000)
  const rolls = Array.isArray(r.rolls) ? r.rolls.slice(0, 2).map((x) => wholeIn(x, 1, 20)) : [kept]
  const flag = (k: string) => r[k] === true
  return {
    rolls: rolls.length ? rolls : [kept],
    kept,
    mode: CRAFT_MODES.includes(r.mode as (typeof CRAFT_MODES)[number]) ? (r.mode as CraftCheck['mode']) : 'normal',
    bonus,
    dc: wholeIn(r.dc, 0, 1000),
    total: kept + bonus,
    success: flag('success'),
    nat1: kept === 1,
    nat20: kept === 20,
    halved: flag('halved') && kept === 20,
    ruined: flag('ruined') && kept === 1 && !flag('success'),
    canReroll: false,
    rerolled: flag('rerolled')
  }
}

/** Ends a project: the result into loot on a success, part of the materials back on a failure, profession XP. */
function finishProject(tx: WorldDb, p: CraftingProjectRecord, success: boolean, out: CraftResult): void {
  const rules = craftingRulesFor(tx, p.campaignId)
  const owner = p.carry ? p.characterId : null
  const outputs: CraftOutput[] = []
  if (success) {
    const o = putLoot(tx, p.campaignId, { name: p.resultName || p.name, ownerId: owner, notes: 'Crafted' }, p.resultQty, out)
    if (o) outputs.push(o)
  } else {
    outputs.push(...returnMaterials(tx, p.campaignId, p.materials, failureReturns(rules, p.materials, !!p.check?.ruined), out))
  }
  const xp = craftXp(rules, p.blocksTotal, success)
  const gains = p.characterId && p.profession && xp > 0 ? cleanGains(tx, p.campaignId, [{ characterId: p.characterId, profession: p.profession, xp, fieldMinutes: 0 }]) : []
  noteCharacters(out, applyGains(tx, gains, 1))
  const patch = {
    status: success ? ('success' as const) : ('failure' as const),
    blocksDone: p.blocksTotal,
    outputs,
    gains,
    finishedAt: wholeIn(campaignClock(tx, p.campaignId) ?? 0, 0, Number.MAX_SAFE_INTEGER),
    updatedAt: Date.now()
  }
  tx.update(craftingProjects).set(patch).where(eq(craftingProjects.id, p.id)).run()
  out.projects.push({ ...p, ...patch })
}

/**
 * Starts a crafting project in one transaction: its materials come out of loot (refused if one is
 * short), the check rolled for it is stored, and the work starts at the campaign clock.
 */
export function startCraft(db: WorldDb, campaignId: string, input: CraftStartInput): CraftResult {
  return db.transaction((tx) => {
    const name = String(input.name ?? '').trim().slice(0, 120)
    if (!name) throw new Error('Name the project')
    const out = emptyCraftResult()
    const character = input.characterId ? getCharacter(tx, input.characterId) : undefined
    const recipe = input.recipeId ? getWikiPage(tx, input.recipeId) : undefined
    const materials = takeMaterials(tx, campaignId, input.materials, out)
    const now = Date.now()
    const row: CraftingProjectRecord = {
      id: randomUUID(),
      campaignId,
      kind: 'craft',
      recipeId: recipe ? recipe.id : null,
      name,
      profession: String(input.profession ?? '').trim().slice(0, 80),
      characterId: character?.campaignId === campaignId ? character.id : null,
      tier: String(input.tier ?? '').trim().slice(0, 60),
      complexity: String(input.complexity ?? '').trim().slice(0, 60),
      dc: wholeIn(input.dc, 0, 1000),
      blocksTotal: wholeIn(input.blocks, 1, 1000000),
      blocksDone: 0,
      crew: wholeIn(input.crew ?? 1, 1, 1000),
      materials,
      resultName: String(input.resultName ?? '').trim().slice(0, 120) || name,
      resultQty: wholeIn(input.resultQty ?? 1, 1, 100000),
      carry: input.carry !== false,
      status: 'active',
      check: cleanCheck(input.check),
      outputs: [],
      gains: [],
      salvagePct: null,
      startedAt: wholeIn(campaignClock(tx, campaignId) ?? 0, 0, Number.MAX_SAFE_INTEGER),
      finishedAt: null,
      note: String(input.note ?? '').slice(0, 500),
      createdAt: now,
      updatedAt: now
    }
    tx.insert(craftingProjects).values(row).run()
    out.projects.push(row)
    return out
  })
}

/**
 * Work on active projects after the clock moved: `blocks` blocks of time each, times the crew.
 * A project whose work is done ends at once, by its check (success when it has none).
 */
export function workCraft(db: WorldDb, campaignId: string, work: { id: string; blocks: number }[]): CraftResult {
  return db.transaction((tx) => {
    const out = emptyCraftResult()
    for (const w of (Array.isArray(work) ? work : []).slice(0, 100)) {
      const p = getCraftingProject(tx, campaignId, String(w?.id ?? ''))
      if (p.status !== 'active') continue
      const blocksDone = Math.min(p.blocksTotal, p.blocksDone + wholeIn(w.blocks, 0, 1000000) * p.crew)
      const next = { ...p, blocksDone, updatedAt: Date.now() }
      if (blocksDone >= p.blocksTotal) {
        finishProject(tx, next, p.check?.success ?? true, out)
        continue
      }
      tx.update(craftingProjects).set({ blocksDone, updatedAt: next.updatedAt }).where(eq(craftingProjects.id, p.id)).run()
      out.projects.push(next)
    }
    return out
  })
}

/** Ends an active project now (the DM says the work is done), by its check or the outcome given. */
export function finishCraft(db: WorldDb, campaignId: string, id: string, success: boolean | null): CraftResult {
  return db.transaction((tx) => {
    const p = getCraftingProject(tx, campaignId, id)
    if (p.status !== 'active') throw new Error('That project is already finished')
    const out = emptyCraftResult()
    finishProject(tx, p, typeof success === 'boolean' ? success : (p.check?.success ?? true), out)
    return out
  })
}

/** Changes an active project: its name, note, work, crew, result and who carries it. */
export function updateCraft(
  db: WorldDb,
  campaignId: string,
  id: string,
  patch: Partial<Pick<CraftingProjectRecord, 'name' | 'note' | 'blocksTotal' | 'crew' | 'resultName' | 'resultQty' | 'carry'>>
): CraftingProjectRecord {
  const p = getCraftingProject(db, campaignId, id)
  const set: Partial<CraftingProjectRecord> = { updatedAt: Date.now() }
  if (typeof patch.name === 'string' && patch.name.trim()) set.name = patch.name.trim().slice(0, 120)
  if (typeof patch.note === 'string') set.note = patch.note.slice(0, 500)
  if (typeof patch.resultName === 'string' && patch.resultName.trim()) set.resultName = patch.resultName.trim().slice(0, 120)
  if (p.status === 'active') {
    if (patch.blocksTotal !== undefined) set.blocksTotal = Math.max(p.blocksDone + 1, wholeIn(patch.blocksTotal, 1, 1000000))
    if (patch.crew !== undefined) set.crew = wholeIn(patch.crew, 1, 1000)
    if (patch.resultQty !== undefined) set.resultQty = wholeIn(patch.resultQty, 1, 100000)
    if (typeof patch.carry === 'boolean') set.carry = patch.carry
  }
  db.update(craftingProjects).set(set).where(eq(craftingProjects.id, id)).run()
  return { ...p, ...set }
}

/**
 * Takes a project back as if it never happened: what it put into loot comes out, its XP comes off
 * the sheets and its materials (or the item taken apart) go back. The clock stays.
 */
export function undoCraft(db: WorldDb, campaignId: string, id: string): CraftResult {
  return db.transaction((tx) => {
    const p = getCraftingProject(tx, campaignId, id)
    const out = emptyCraftResult()
    takeOutputs(tx, campaignId, p.outputs, out)
    noteCharacters(out, applyGains(tx, p.gains, -1))
    returnMaterials(
      tx,
      campaignId,
      p.materials,
      p.materials.map((m) => m.qty),
      out
    )
    tx.delete(craftingProjects).where(eq(craftingProjects.id, id)).run()
    out.removed.push(id)
    return out
  })
}

/** Takes one item apart: it leaves the loot, the materials worked out for it come in, XP to the salvager. */
export function recordSalvage(db: WorldDb, campaignId: string, input: CraftSalvageInput): CraftResult {
  return db.transaction((tx) => {
    const out = emptyCraftResult()
    const item = input.lootId ? getLootItem(tx, input.lootId) : undefined
    if (!item || item.campaignId !== campaignId || item.qty < 1) throw new Error('That item is no longer in the loot')
    const [taken] = takeMaterials(tx, campaignId, [{ name: item.name, lootId: item.id, qty: 1 }], out)
    const character = input.characterId ? getCharacter(tx, input.characterId) : undefined
    const characterId = character?.campaignId === campaignId ? character.id : null
    const owner = input.carry !== false ? characterId : null
    const outputs: CraftOutput[] = []
    for (const r of (Array.isArray(input.returns) ? input.returns : []).slice(0, 40)) {
      const name = String(r?.name ?? '').trim().slice(0, 120)
      const o = name ? putLoot(tx, campaignId, { name, ownerId: owner, notes: 'Salvaged' }, wholeIn(r.qty, 0, 1000000), out) : null
      if (o) outputs.push(o)
    }
    const profession = String(input.profession ?? '').trim().slice(0, 80)
    const xp = wholeIn(input.xp, 0, 100000000)
    const gains = characterId && profession && xp ? cleanGains(tx, campaignId, [{ characterId, profession, xp, fieldMinutes: 0 }]) : []
    noteCharacters(out, applyGains(tx, gains, 1))
    const recipe = input.recipeId ? getWikiPage(tx, input.recipeId) : undefined
    const at = wholeIn(campaignClock(tx, campaignId) ?? 0, 0, Number.MAX_SAFE_INTEGER)
    const blocks = wholeIn(input.blocks, 0, 1000000)
    const now = Date.now()
    const row: CraftingProjectRecord = {
      id: randomUUID(),
      campaignId,
      kind: 'salvage',
      recipeId: recipe ? recipe.id : null,
      name: item.name,
      profession,
      characterId,
      tier: '',
      complexity: '',
      dc: 0,
      blocksTotal: blocks,
      blocksDone: blocks,
      crew: 1,
      materials: [taken!],
      resultName: '',
      resultQty: 0,
      carry: input.carry !== false,
      status: 'success',
      check: null,
      outputs,
      gains,
      salvagePct: wholeIn(input.pct, 0, 100),
      startedAt: at,
      finishedAt: at,
      note: String(input.note ?? '').slice(0, 500),
      createdAt: now,
      updatedAt: now
    }
    tx.insert(craftingProjects).values(row).run()
    out.projects.push(row)
    return out
  })
}
