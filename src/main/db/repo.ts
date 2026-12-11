import { randomUUID } from 'node:crypto'
import { and, asc, desc, eq, isNull, or, sql } from 'drizzle-orm'
import type {
  Backlink,
  CampaignInfo,
  CampaignPatch,
  EncounterCreate,
  EncounterPatch,
  EncounterRecord,
  LootItemCreate,
  LootItemPatch,
  LootItemRecord,
  RandomTableCreate,
  RandomTablePatch,
  RandomTableRecord,
  XpAwardCreate,
  XpAwardRecord,
  XpAwardResult,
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
  PinRecord,
  ZoneCreate,
  ZonePatch,
  ZoneRecord,
  CalendarEventCreate,
  CalendarEventPatch,
  CalendarEventRecord,
  FogShape,
  HandoutCreate,
  HandoutPatch,
  HandoutRecord,
  MapStatePatch,
  MapStateRecord,
  SessionCreate,
  SessionLogCreate,
  SessionLogPatch,
  SessionLogRecord,
  SessionPatch,
  SessionRecord
} from '../../shared/domain'
import { emptyCoins, emptyRoleplay } from '../../shared/domain'
import { normalizeCalendar } from '../../shared/calendar'
import { extractLinks, type EntityKind, type EntityRef, type RichDoc } from '../../shared/richtext'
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
  sessions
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

export function updateCampaign(db: WorldDb, id: string, patch: CampaignPatch): CampaignInfo {
  if (patch.name !== undefined && !patch.name.trim()) throw new Error('Campaign name is required')
  const clean: CampaignPatch = { ...patch }
  if (patch.calendar !== undefined) clean.calendar = patch.calendar === null ? null : normalizeCalendar(patch.calendar)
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
    entityKind: input.entityKind ?? null,
    entityId: input.entityId ?? null,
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

/** Pins (visible in this campaign) that mark an entity, with their map names. */
export function listPinsForEntity(db: WorldDb, ref: EntityRef, campaignId: string | null): PinLocation[] {
  const scope = campaignId
    ? or(isNull(mapPins.campaignId), eq(mapPins.campaignId, campaignId))
    : isNull(mapPins.campaignId)
  return db
    .select({ pin: mapPins, mapName: maps.name })
    .from(mapPins)
    .innerJoin(maps, eq(maps.id, mapPins.mapId))
    .where(and(eq(mapPins.entityKind, ref.kind), eq(mapPins.entityId, ref.id), scope))
    .orderBy(asc(maps.name), asc(mapPins.title))
    .all()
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

/* ------------------------------- creatures ------------------------------ */

export function listCreatures(db: WorldDb): CreatureRecord[] {
  return db.select().from(creatures).orderBy(asc(creatures.name)).all()
}

export function getCreature(db: WorldDb, id: string): CreatureRecord | undefined {
  return db.select().from(creatures).where(eq(creatures.id, id)).get()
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
    portraitPath: null,
    createdAt: now,
    updatedAt: now
  }
  db.insert(creatures).values(row).run()
  syncLinks(db, { kind: 'creature', id: row.id }, null, extractLinks(row.notes))
  return getCreature(db, row.id)!
}

export function updateCreature(db: WorldDb, id: string, patch: CreaturePatch): CreatureRecord {
  db.update(creatures)
    .set({ ...patch, updatedAt: Date.now() })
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
    tags: [...src.tags]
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

export function listCharacters(db: WorldDb, campaignId: string): CharacterRecord[] {
  return db
    .select()
    .from(characters)
    .where(eq(characters.campaignId, campaignId))
    .orderBy(asc(characters.sortOrder), asc(characters.createdAt))
    .all()
}

export function getCharacter(db: WorldDb, id: string): CharacterRecord | undefined {
  return db.select().from(characters).where(eq(characters.id, id)).get()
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
  db.update(characters)
    .set({ ...patch, updatedAt: Date.now() })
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
    rules: '2024' as const,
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
  const recipients = [...new Set(input.recipientIds)].filter((id) => getCharacter(db, id)?.campaignId === campaignId)
  if (recipients.length === 0) throw new Error('Choose at least one character to receive XP')
  const amount = Math.max(0, Math.round(input.amount))
  const each = Math.floor(amount / recipients.length)
  const award: XpAwardRecord = {
    id: randomUUID(),
    campaignId,
    amount,
    each,
    reason: input.reason.trim(),
    recipientIds: recipients,
    encounterId: input.encounterId ?? null,
    createdAt: Date.now()
  }
  db.transaction((tx) => {
    tx.insert(xpAwards).values(award).run()
    for (const id of recipients) {
      tx.update(characters)
        .set({ xp: sql`${characters.xp} + ${each}`, updatedAt: Date.now() })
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
      tx.update(characters)
        .set({ xp: sql`max(0, ${characters.xp} - ${award.each})`, updatedAt: Date.now() })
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
  return row ?? { campaignId, mapId, fogEnabled: false, fog: [], partyX: null, partyY: null, updatedAt: 0 }
}

function cleanFog(fog: FogShape[]): FogShape[] {
  return fog
    .filter((f) => (f.mode === 'reveal' || f.mode === 'hide') && ['rect', 'poly', 'stroke'].includes(f.type) && Array.isArray(f.points))
    .map((f) => ({
      mode: f.mode,
      type: f.type,
      points: f.points.filter((n) => Number.isFinite(n)).map((n) => Math.round(n * 10) / 10),
      ...(f.type === 'stroke' ? { radius: Math.max(1, Number(f.radius) || 1) } : {})
    }))
    .slice(-MAX_FOG_SHAPES)
}

export function updateMapState(db: WorldDb, campaignId: string, mapId: string, patch: MapStatePatch): MapStateRecord {
  const current = getMapState(db, campaignId, mapId)
  const next = {
    ...current,
    ...patch,
    ...(patch.fog ? { fog: cleanFog(patch.fog) } : {}),
    campaignId,
    mapId,
    updatedAt: Date.now()
  }
  db.insert(mapStates)
    .values(next)
    .onConflictDoUpdate({
      target: [mapStates.campaignId, mapStates.mapId],
      set: { fogEnabled: next.fogEnabled, fog: next.fog, partyX: next.partyX, partyY: next.partyY, updatedAt: next.updatedAt }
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
export function setHandoutImage(db: WorldDb, id: string, imagePath: string): HandoutRecord {
  db.update(handouts).set({ imagePath, kind: 'image', updatedAt: Date.now() }).where(eq(handouts.id, id)).run()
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
