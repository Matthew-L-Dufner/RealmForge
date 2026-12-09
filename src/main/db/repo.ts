import { randomUUID } from 'node:crypto'
import { and, asc, eq } from 'drizzle-orm'
import type {
  MapPatch,
  MapRecord,
  PinCreate,
  PinPatch,
  PinRecord,
  ZoneCreate,
  ZonePatch,
  ZoneRecord
} from '../../shared/domain'
import type { CampaignDb } from './client'
import { campaigns, mapPins, mapZones, maps } from './schema'

/* ----------------------------- campaigns ----------------------------- */

export function getCampaignRow(db: CampaignDb) {
  return db.select().from(campaigns).limit(1).get()
}

export function ensureCampaignRow(db: CampaignDb, name: string) {
  const existing = getCampaignRow(db)
  if (existing) return existing
  const now = Date.now()
  const row = { id: randomUUID(), name, description: '', createdAt: now, updatedAt: now }
  db.insert(campaigns).values(row).run()
  return row
}

export function updateCampaignRow(db: CampaignDb, patch: { name?: string; description?: string }) {
  const row = getCampaignRow(db)
  if (!row) throw new Error('Campaign row missing')
  db.update(campaigns)
    .set({ ...patch, updatedAt: Date.now() })
    .where(eq(campaigns.id, row.id))
    .run()
  return getCampaignRow(db)!
}

/* -------------------------------- maps ------------------------------- */

export type MapInsert = Omit<MapRecord, 'id' | 'createdAt' | 'updatedAt' | 'sortOrder' | 'campaignId'> & {
  id?: string
}

export function listMaps(db: CampaignDb): MapRecord[] {
  return db.select().from(maps).orderBy(asc(maps.sortOrder), asc(maps.createdAt)).all() as MapRecord[]
}

export function getMap(db: CampaignDb, id: string): MapRecord | undefined {
  return db.select().from(maps).where(eq(maps.id, id)).get() as MapRecord | undefined
}

export function insertMap(db: CampaignDb, input: MapInsert): MapRecord {
  const campaign = getCampaignRow(db)
  if (!campaign) throw new Error('Campaign row missing')
  const now = Date.now()
  const count = db.$count(maps)
  const row = {
    ...input,
    id: input.id ?? randomUUID(),
    campaignId: campaign.id,
    sortOrder: count,
    createdAt: now,
    updatedAt: now
  }
  db.insert(maps).values(row).run()
  return getMap(db, row.id)!
}

export function updateMap(db: CampaignDb, id: string, patch: MapPatch): MapRecord {
  db.update(maps)
    .set({ ...patch, updatedAt: Date.now() })
    .where(eq(maps.id, id))
    .run()
  const row = getMap(db, id)
  if (!row) throw new Error(`Map ${id} not found`)
  return row
}

/** Deletes a map; pins/zones cascade. Child sub-maps are re-parented to this map's parent. */
export function deleteMap(db: CampaignDb, id: string): MapRecord | undefined {
  const row = getMap(db, id)
  if (!row) return undefined
  db.transaction((tx) => {
    tx.update(maps).set({ parentMapId: row.parentMapId }).where(eq(maps.parentMapId, id)).run()
    tx.delete(maps).where(eq(maps.id, id)).run()
  })
  return row
}

/* -------------------------------- pins ------------------------------- */

export function listPins(db: CampaignDb, mapId: string): PinRecord[] {
  return db.select().from(mapPins).where(eq(mapPins.mapId, mapId)).orderBy(asc(mapPins.createdAt)).all()
}

export function getPin(db: CampaignDb, id: string): PinRecord | undefined {
  return db.select().from(mapPins).where(eq(mapPins.id, id)).get()
}

export function createPin(db: CampaignDb, input: PinCreate): PinRecord {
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
    createdAt: now,
    updatedAt: now
  }
  db.insert(mapPins).values(row).run()
  return getPin(db, row.id)!
}

export function updatePin(db: CampaignDb, id: string, patch: PinPatch): PinRecord {
  db.update(mapPins)
    .set({ ...patch, updatedAt: Date.now() })
    .where(eq(mapPins.id, id))
    .run()
  const row = getPin(db, id)
  if (!row) throw new Error(`Pin ${id} not found`)
  return row
}

export function deletePin(db: CampaignDb, id: string): void {
  db.delete(mapPins).where(eq(mapPins.id, id)).run()
}

/* ------------------------------- zones ------------------------------- */

export function listZones(db: CampaignDb, mapId: string): ZoneRecord[] {
  return db.select().from(mapZones).where(eq(mapZones.mapId, mapId)).orderBy(asc(mapZones.createdAt)).all()
}

export function createZone(db: CampaignDb, input: ZoneCreate): ZoneRecord {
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
    createdAt: now,
    updatedAt: now
  }
  db.insert(mapZones).values(row).run()
  return db.select().from(mapZones).where(eq(mapZones.id, row.id)).get()!
}

export function updateZone(db: CampaignDb, id: string, patch: ZonePatch): ZoneRecord {
  db.update(mapZones)
    .set({ ...patch, updatedAt: Date.now() })
    .where(eq(mapZones.id, id))
    .run()
  const row = db.select().from(mapZones).where(and(eq(mapZones.id, id))).get()
  if (!row) throw new Error(`Zone ${id} not found`)
  return row
}

export function deleteZone(db: CampaignDb, id: string): void {
  db.delete(mapZones).where(eq(mapZones.id, id)).run()
}
