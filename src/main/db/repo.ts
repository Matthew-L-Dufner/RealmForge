import { randomUUID } from 'node:crypto'
import { and, asc, desc, eq, isNull, or, sql } from 'drizzle-orm'
import type {
  CampaignInfo,
  MapPatch,
  MapRecord,
  PinCreate,
  PinPatch,
  PinRecord,
  ZoneCreate,
  ZonePatch,
  ZoneRecord
} from '../../shared/domain'
import type { WorldDb } from './client'
import { campaigns, mapPins, mapZones, maps, worlds } from './schema'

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

export function updateWorldRow(db: WorldDb, patch: { name?: string; description?: string }) {
  const row = getWorldRow(db)
  if (!row) throw new Error('World row missing')
  db.update(worlds)
    .set({ ...patch, updatedAt: Date.now() })
    .where(eq(worlds.id, row.id))
    .run()
  return getWorldRow(db)!
}

/* ------------------------------ campaigns ----------------------------- */

/** Most recently played first, then newest. */
export function listCampaigns(db: WorldDb): CampaignInfo[] {
  return db
    .select()
    .from(campaigns)
    .orderBy(desc(sql`coalesce(${campaigns.lastOpenedAt}, 0)`), desc(campaigns.createdAt))
    .all()
}

export function getCampaign(db: WorldDb, id: string): CampaignInfo | undefined {
  return db.select().from(campaigns).where(eq(campaigns.id, id)).get()
}

export function createCampaign(db: WorldDb, input: { name: string; description?: string }): CampaignInfo {
  const world = getWorldRow(db)
  if (!world) throw new Error('World row missing')
  const name = input.name.trim()
  if (!name) throw new Error('Campaign name is required')
  const now = Date.now()
  const row = {
    id: randomUUID(),
    worldId: world.id,
    name,
    description: input.description ?? '',
    lastOpenedAt: null,
    createdAt: now,
    updatedAt: now
  }
  db.insert(campaigns).values(row).run()
  return getCampaign(db, row.id)!
}

export function updateCampaign(db: WorldDb, id: string, patch: { name?: string; description?: string }): CampaignInfo {
  if (patch.name !== undefined && !patch.name.trim()) throw new Error('Campaign name is required')
  db.update(campaigns)
    .set({ ...patch, updatedAt: Date.now() })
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
  db.delete(campaigns).where(eq(campaigns.id, id)).run()
}

/* -------------------------------- maps ------------------------------- */

export type MapInsert = Omit<MapRecord, 'id' | 'createdAt' | 'updatedAt' | 'sortOrder' | 'worldId'> & {
  id?: string
}

export function listMaps(db: WorldDb): MapRecord[] {
  return db.select().from(maps).orderBy(asc(maps.sortOrder), asc(maps.createdAt)).all() as MapRecord[]
}

export function getMap(db: WorldDb, id: string): MapRecord | undefined {
  return db.select().from(maps).where(eq(maps.id, id)).get() as MapRecord | undefined
}

export function insertMap(db: WorldDb, input: MapInsert): MapRecord {
  const world = getWorldRow(db)
  if (!world) throw new Error('World row missing')
  const now = Date.now()
  const count = db.$count(maps)
  const row = {
    ...input,
    id: input.id ?? randomUUID(),
    worldId: world.id,
    sortOrder: count,
    createdAt: now,
    updatedAt: now
  }
  db.insert(maps).values(row).run()
  return getMap(db, row.id)!
}

export function updateMap(db: WorldDb, id: string, patch: MapPatch): MapRecord {
  db.update(maps)
    .set({ ...patch, updatedAt: Date.now() })
    .where(eq(maps.id, id))
    .run()
  const row = getMap(db, id)
  if (!row) throw new Error(`Map ${id} not found`)
  return row
}

/** Deletes a map; pins/zones cascade. Child sub-maps are re-parented to this map's parent. */
export function deleteMap(db: WorldDb, id: string): MapRecord | undefined {
  const row = getMap(db, id)
  if (!row) return undefined
  db.transaction((tx) => {
    tx.update(maps).set({ parentMapId: row.parentMapId }).where(eq(maps.parentMapId, id)).run()
    tx.delete(maps).where(eq(maps.id, id)).run()
  })
  return row
}

/* -------------------------------- pins ------------------------------- */

/** World pins plus the given campaign's own pins (campaign-only pins of other campaigns are hidden). */
export function listPins(db: WorldDb, mapId: string, campaignId: string | null): PinRecord[] {
  const scope = campaignId
    ? or(isNull(mapPins.campaignId), eq(mapPins.campaignId, campaignId))
    : isNull(mapPins.campaignId)
  return db
    .select()
    .from(mapPins)
    .where(and(eq(mapPins.mapId, mapId), scope))
    .orderBy(asc(mapPins.createdAt))
    .all()
}

export function getPin(db: WorldDb, id: string): PinRecord | undefined {
  return db.select().from(mapPins).where(eq(mapPins.id, id)).get()
}

export function createPin(db: WorldDb, input: PinCreate): PinRecord {
  const now = Date.now()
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
    campaignId: input.campaignId ?? null,
    createdAt: now,
    updatedAt: now
  }
  db.insert(mapPins).values(row).run()
  return getPin(db, row.id)!
}

export function updatePin(db: WorldDb, id: string, patch: PinPatch): PinRecord {
  db.update(mapPins)
    .set({ ...patch, updatedAt: Date.now() })
    .where(eq(mapPins.id, id))
    .run()
  const row = getPin(db, id)
  if (!row) throw new Error(`Pin ${id} not found`)
  return row
}

export function deletePin(db: WorldDb, id: string): void {
  db.delete(mapPins).where(eq(mapPins.id, id)).run()
}

/* ------------------------------- zones ------------------------------- */

export function listZones(db: WorldDb, mapId: string, campaignId: string | null): ZoneRecord[] {
  const scope = campaignId
    ? or(isNull(mapZones.campaignId), eq(mapZones.campaignId, campaignId))
    : isNull(mapZones.campaignId)
  return db
    .select()
    .from(mapZones)
    .where(and(eq(mapZones.mapId, mapId), scope))
    .orderBy(asc(mapZones.createdAt))
    .all()
}

export function createZone(db: WorldDb, input: ZoneCreate): ZoneRecord {
  const now = Date.now()
  const row = {
    id: randomUUID(),
    mapId: input.mapId,
    points: input.points,
    name: input.name ?? 'New Zone',
    color: input.color ?? '#f59e0b',
    playerVisible: input.playerVisible ?? false,
    randomTableId: input.randomTableId ?? null,
    notes: input.notes ?? '',
    campaignId: input.campaignId ?? null,
    createdAt: now,
    updatedAt: now
  }
  db.insert(mapZones).values(row).run()
  return db.select().from(mapZones).where(eq(mapZones.id, row.id)).get()!
}

export function updateZone(db: WorldDb, id: string, patch: ZonePatch): ZoneRecord {
  db.update(mapZones)
    .set({ ...patch, updatedAt: Date.now() })
    .where(eq(mapZones.id, id))
    .run()
  const row = db.select().from(mapZones).where(eq(mapZones.id, id)).get()
  if (!row) throw new Error(`Zone ${id} not found`)
  return row
}

export function deleteZone(db: WorldDb, id: string): void {
  db.delete(mapZones).where(eq(mapZones.id, id)).run()
}
