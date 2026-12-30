import { createHash, randomUUID } from 'node:crypto'
import { deflateSync, inflateSync } from 'node:zlib'
import { and, asc, desc, eq, gt, isNull, lt, lte, sql } from 'drizzle-orm'
import type {
  CampaignInfo,
  CampaignSaveInfo,
  CampaignSnapshot,
  EncounterRecord,
  SaveKind,
  ShopStateRecord,
  ShopTransactionRecord,
  TimelineInfo
} from '../../shared/domain'
import { emptyCoins } from '../../shared/domain'
import { dueSteps, stepTracker } from '../../shared/tracker'
import { normalizeSheet, sheetWithoutMissingFactions } from '../../shared/pcSheet'
import { normalizeOverlayState, stepOverlayClock, validateOverlay } from '../../shared/speciesOverlay'
import { poolTimeStep } from '../../renderer/lib/speciesOverlays'
import type { WorldDb } from './client'
import { campaignDay, eraSpans, getCampaign } from './repo'
import { routineZones, withVersionDefaults } from '../../shared/markerVersions'
import { cleanStateMap, MAX_LIGHTS } from '../../shared/walls'
import {
  calendarEvents,
  campaignCheckpoints,
  campaignSaves,
  campaigns,
  characters,
  creatures,
  encounters,
  entityLinks,
  loreAlerts,
  loreReactions,
  lootItems,
  mapPins,
  mapStates,
  mapZones,
  maps,
  operations,
  partyKnowledge,
  quests,
  shopStates,
  shopTransactions,
  speciesOverlays,
  gatheringFinds,
  craftingProjects,
  trackers,
  wikiPages,
  xpAwards
} from './schema'

/**
 * Campaign timeline: every forward move of the in-game clock records a checkpoint of the
 * campaign's state at the time being left. The DM can view any earlier time (read-only) and
 * revert the campaign to it, optionally saving the current state first as a named save.
 */

/** Checkpoints kept per campaign; the oldest are pruned. */
export const MAX_CHECKPOINTS = 300

/** Autosaves kept per campaign; the oldest are pruned (manual saves are never pruned). */
export const MAX_AUTOSAVES = 10

/** Campaign-scoped tables in the snapshot, with the snapshot key that holds their rows. */
const TABLES = [
  ['characters', characters],
  ['encounters', encounters],
  ['quests', quests],
  ['loot', lootItems],
  ['xpAwards', xpAwards],
  ['mapStates', mapStates],
  ['calendarEvents', calendarEvents],
  ['shopStates', shopStates],
  ['shopTransactions', shopTransactions],
  ['trackers', trackers],
  ['operations', operations],
  ['pins', mapPins],
  ['zones', mapZones],
  ['links', entityLinks],
  ['knowledge', partyKnowledge],
  ['finds', gatheringFinds],
  ['crafting', craftingProjects]
] as const

type SnapshotKey = (typeof TABLES)[number][0]

/** Reads the campaign's current state. `gameTime` is the campaign's clock. */
export function captureSnapshot(db: WorldDb, campaignId: string): CampaignSnapshot {
  const campaign = getCampaign(db, campaignId)
  if (!campaign) throw new Error(`Campaign ${campaignId} not found`)
  const snap = { version: 1, gameTime: campaign.gameTime, stashCoins: campaign.stashCoins } as CampaignSnapshot
  for (const [key, table] of TABLES) {
    ;(snap as unknown as Record<SnapshotKey, unknown[]>)[key] = db.select().from(table).where(eq(table.campaignId, campaignId)).all()
  }
  return snap
}

interface Encoded {
  hash: string
  data: Buffer
  size: number
}

export function encodeSnapshot(snapshot: CampaignSnapshot): Encoded {
  const json = JSON.stringify(snapshot)
  return {
    hash: createHash('sha1').update(json).digest('hex'),
    data: deflateSync(Buffer.from(json, 'utf8')),
    size: Buffer.byteLength(json, 'utf8')
  }
}

/** Fills in tables a snapshot from an older version (or an older campaign file) doesn't have. */
export function fillSnapshot(raw: Partial<CampaignSnapshot>): CampaignSnapshot {
  const snap = { version: 1, gameTime: raw.gameTime ?? null, stashCoins: raw.stashCoins ?? emptyCoins() } as CampaignSnapshot
  for (const [key] of TABLES) {
    const rows = (raw as Record<string, unknown>)[key]
    ;(snap as unknown as Record<SnapshotKey, unknown[]>)[key] = Array.isArray(rows) ? rows : []
  }
  return snap
}

export function decodeSnapshot(data: Buffer): CampaignSnapshot {
  return fillSnapshot(JSON.parse(inflateSync(data).toString('utf8')) as Partial<CampaignSnapshot>)
}

/* ------------------------------ checkpoints ------------------------------ */

/**
 * Records the campaign's current state as it was at in-game time `time` (called just before
 * the clock moves forward from `time`). Checkpoints after `time` belong to an abandoned
 * future and are dropped; a checkpoint identical to the previous one is skipped.
 * Returns whether a checkpoint was written.
 */
export function recordCheckpoint(db: WorldDb, campaignId: string, time: number): boolean {
  if (!Number.isFinite(time)) throw new Error('Expected an in-game time')
  const label = Math.max(0, Math.round(time))
  return db.transaction((tx) => {
    const snap = captureSnapshot(tx, campaignId)
    // The label carries the time, so identical states at different times hash the same.
    const enc = encodeSnapshot({ ...snap, gameTime: null })
    tx.delete(campaignCheckpoints)
      .where(and(eq(campaignCheckpoints.campaignId, campaignId), sql`${campaignCheckpoints.gameTime} >= ${label}`))
      .run()
    const prev = tx
      .select({ hash: campaignCheckpoints.hash })
      .from(campaignCheckpoints)
      .where(and(eq(campaignCheckpoints.campaignId, campaignId), lt(campaignCheckpoints.gameTime, label)))
      .orderBy(desc(campaignCheckpoints.gameTime))
      .limit(1)
      .get()
    if (prev?.hash === enc.hash) return false
    tx.insert(campaignCheckpoints)
      .values({ id: randomUUID(), campaignId, gameTime: label, ...enc, createdAt: Date.now() })
      .run()
    pruneCheckpoints(tx, campaignId)
    return true
  })
}

function pruneCheckpoints(db: WorldDb, campaignId: string) {
  const extra = db
    .select({ id: campaignCheckpoints.id })
    .from(campaignCheckpoints)
    .where(eq(campaignCheckpoints.campaignId, campaignId))
    .orderBy(desc(campaignCheckpoints.gameTime))
    .all()
    .slice(MAX_CHECKPOINTS)
  for (const { id } of extra) db.delete(campaignCheckpoints).where(eq(campaignCheckpoints.id, id)).run()
}

export function listCheckpointTimes(db: WorldDb, campaignId: string): number[] {
  return db
    .select({ t: campaignCheckpoints.gameTime })
    .from(campaignCheckpoints)
    .where(eq(campaignCheckpoints.campaignId, campaignId))
    .orderBy(asc(campaignCheckpoints.gameTime))
    .all()
    .map((r) => r.t)
}

export interface SnapshotAt {
  snapshot: CampaignSnapshot
  /** Time of the checkpoint the snapshot was built from. */
  recordedAt: number
  /** `time` was before the first checkpoint; the snapshot is for `recordedAt` instead. */
  clamped: boolean
}

/**
 * The campaign as it was at `time`: the latest checkpoint at or before it, with trackers moved
 * along their routines and operation deadlines fired up to `time`. Null when nothing is recorded.
 */
export function snapshotAt(db: WorldDb, campaignId: string, time: number): SnapshotAt | null {
  const where = eq(campaignCheckpoints.campaignId, campaignId)
  let row = db
    .select()
    .from(campaignCheckpoints)
    .where(and(where, lte(campaignCheckpoints.gameTime, time)))
    .orderBy(desc(campaignCheckpoints.gameTime))
    .limit(1)
    .get()
  let clamped = false
  if (!row) {
    row = db.select().from(campaignCheckpoints).where(where).orderBy(asc(campaignCheckpoints.gameTime)).limit(1).get()
    if (!row) return null
    clamped = true
  }
  const at = clamped ? row.gameTime : Math.round(time)
  const snapshot = simulate(db, campaignId, { ...decodeSnapshot(row.data), gameTime: at }, row.gameTime, at)
  return { snapshot, recordedAt: row.gameTime, clamped }
}

function bloodiedIn(list: EncounterRecord[]): Set<string> {
  const out = new Set<string>()
  for (const e of list) {
    if (e.status !== 'running') continue
    for (const c of e.combatants) {
      if (c.kind === 'creature' && c.refId && !c.defeated && c.hpMax > 0 && c.hpCurrent <= c.hpMax / 2) out.add(c.refId)
    }
  }
  return out
}

/** Moves the snapshot's trackers from `from` to `to` and fires operation steps due in between. */
function simulate(db: WorldDb, campaignId: string, snap: CampaignSnapshot, from: number, to: number): CampaignSnapshot {
  if (!(to > from)) return snap
  const mapRows = new Map(db.select().from(maps).all().map((m) => [m.id, m]))
  // Routines follow the version of a zone in effect at `to` (snapshots from before Phase 23 have plain zones).
  const worldZones = db.select().from(mapZones).where(isNull(mapZones.campaignId)).all()
  const zonesByMap = routineZones(
    [...worldZones, ...snap.zones].map(withVersionDefaults),
    campaignId,
    campaignDay(db, campaignId, to),
    eraSpans(db)
  )
  const states = new Map(snap.mapStates.map((s) => [s.mapId, s]))
  const bloodied = bloodiedIn(snap.encounters)
  const movedTrackers = snap.trackers.map((t) => {
    const map = mapRows.get(t.mapId)
    if (!map) return t
    const st = states.get(t.mapId)
    const party = st && st.partyX !== null && st.partyY !== null ? { x: st.partyX, y: st.partyY } : null
    const next = stepTracker(t, from, to, {
      map,
      party,
      zones: zonesByMap.get(t.mapId) ?? {},
      bloodied: !!t.creatureId && bloodied.has(t.creatureId)
    })
    return { ...t, x: next.x, y: next.y, progress: next.progress }
  })
  const fired = dueSteps(snap.operations, from, to)
  const byOp = new Map<string, Set<string>>()
  for (const f of fired) byOp.set(f.operationId, (byOp.get(f.operationId) ?? new Set()).add(f.stepId))
  const ops = snap.operations.map((op) => {
    const ids = byOp.get(op.id)
    if (!ids) return op
    return {
      ...op,
      status: op.status === 'planned' ? ('active' as const) : op.status,
      steps: op.steps.map((s) => (ids.has(s.id) ? { ...s, firedAt: s.dueAt } : s))
    }
  })
  // Species adjustment clocks and pool gains run on the game clock too (snapshots from before
  // Phase 17 have none). Ability maximums are left out here: the past view only shows the state.
  const defs = new Map(
    db
      .select()
      .from(speciesOverlays)
      .all()
      .map((o) => [o.key, validateOverlay(o.definition).overlay])
  )
  const characters = snap.characters.map((c) => {
    const state = normalizeOverlayState((c as { overlay?: unknown }).overlay)
    const def = state ? defs.get(state.overlayId) : undefined
    if (!state || !def) return c
    let next = def.exhaustionClock ? stepOverlayClock(def.exhaustionClock, state, to - from).state : state
    if (def.resourcePool?.gain?.everyHours) next = poolTimeStep(def, next, to - from, { abilities: c.abilities, level: c.level }).state
    return next === state ? c : { ...c, overlay: next }
  })
  return { ...snap, characters, trackers: movedTrackers, operations: ops }
}

/* -------------------------------- restore -------------------------------- */

/**
 * Replaces the campaign's state with a snapshot (one transaction). References to world content
 * deleted since (maps, shop pages, NPCs, wiki items) are dropped or cleared first.
 */
export function restoreSnapshot(db: WorldDb, campaignId: string, snap: CampaignSnapshot): void {
  const mapIds = new Set(db.select({ id: maps.id }).from(maps).all().map((r) => r.id))
  const wikiIds = new Set(db.select({ id: wikiPages.id }).from(wikiPages).all().map((r) => r.id))
  const creatureIds = new Set(db.select({ id: creatures.id }).from(creatures).all().map((r) => r.id))
  const charIds = new Set(snap.characters.map((c) => c.id))
  const encIds = new Set(snap.encounters.map((e) => e.id))
  const lootIds = new Set(snap.loot.map((l) => l.id))
  const keep = <T>(id: T | null, ok: Set<T>) => (id !== null && ok.has(id) ? id : null)
  const worldPinIds = new Set(db.select({ id: mapPins.id }).from(mapPins).where(isNull(mapPins.campaignId)).all().map((r) => r.id))
  const worldZoneIds = new Set(db.select({ id: mapZones.id }).from(mapZones).where(isNull(mapZones.campaignId)).all().map((r) => r.id))
  const ofSeries = <T extends { baseId: string | null; removed: boolean }>(r: T, world: Set<string>): T | null =>
    !r.baseId || world.has(r.baseId) ? r : r.removed ? null : { ...r, baseId: null }

  const rows: Record<SnapshotKey, unknown[]> = {
    // Older snapshots have no sheet or overlay; renown loses links to faction pages deleted since.
    characters: snap.characters.map((c) => ({
      ...c,
      campaignId,
      sheet: sheetWithoutMissingFactions(normalizeSheet((c as { sheet?: unknown }).sheet), wikiIds),
      overlay: normalizeOverlayState((c as { overlay?: unknown }).overlay)
    })),
    // Battle map tokens on maps deleted since come off the map.
    encounters: snap.encounters.map((e) => ({
      ...e,
      campaignId,
      combatants: e.combatants.map((c) => (c.token && !mapIds.has(c.token.mapId) ? { ...c, token: null } : c))
    })),
    quests: snap.quests.map((q) => ({ ...q, campaignId, giverId: keep(q.giverId, creatureIds) })),
    // Older snapshots have no weights or shop rate flags (a rate other than 50 % was the DM's).
    loot: snap.loot.map((l) => ({ ...l, campaignId, weightLb: l.weightLb ?? 0, ownerId: keep(l.ownerId, charIds), wikiId: keep(l.wikiId, wikiIds) })),
    xpAwards: snap.xpAwards.map((x) => ({ ...x, campaignId, encounterId: keep(x.encounterId, encIds), shares: x.shares ?? null })),
    // Snapshots from before Phase 26 have no door or light states.
    mapStates: snap.mapStates
      .filter((s) => mapIds.has(s.mapId))
      .map((s) => ({ ...s, campaignId, doors: cleanStateMap(s.doors), lights: cleanStateMap(s.lights, MAX_LIGHTS) })),
    calendarEvents: snap.calendarEvents.map((e) => ({ ...e, campaignId })),
    shopStates: snap.shopStates.filter((s: ShopStateRecord) => wikiIds.has(s.shopId)).map((s) => ({ ...s, campaignId, buyPctSet: s.buyPctSet ?? s.buyPct !== 50 })),
    shopTransactions: snap.shopTransactions
      .filter((t: ShopTransactionRecord) => wikiIds.has(t.shopId))
      .map((t) => ({ ...t, campaignId, characterId: keep(t.characterId, charIds) })),
    trackers: snap.trackers
      .filter((t) => mapIds.has(t.mapId))
      .map((t) => ({ ...t, campaignId, creatureId: keep(t.creatureId, creatureIds) })),
    operations: snap.operations.map((o) => ({ ...o, campaignId })),
    // Campaign versions of world pins and zones deleted since become the campaign's own (removals go).
    pins: snap.pins
      .filter((p) => mapIds.has(p.mapId))
      .map((p) => ofSeries(withVersionDefaults(p), worldPinIds))
      .filter((p) => p !== null)
      .map((p) => ({ ...p, campaignId, linkedMapId: keep(p.linkedMapId, mapIds) })),
    zones: snap.zones
      .filter((z) => mapIds.has(z.mapId))
      .map((z) => ofSeries(withVersionDefaults(z), worldZoneIds))
      .filter((z) => z !== null)
      .map((z) => ({ ...z, campaignId, resources: z.resources ?? [] })),
    links: snap.links.map((l) => ({ ...l, campaignId })),
    knowledge: snap.knowledge
      .filter((k) => (k.entityKind === 'wiki' ? wikiIds : creatureIds).has(k.entityId))
      .map((k) => ({ ...k, campaignId })),
    // Finds on maps deleted since are dropped; their loot rows may be gone too.
    finds: snap.finds
      .filter((f) => f.mapId === null || mapIds.has(f.mapId))
      .map((f) => ({ ...f, campaignId, characterId: keep(f.characterId, charIds), lootId: keep(f.lootId, lootIds) })),
    // Crafting projects lose links to recipe pages and characters deleted since; loot rows they name may be gone
    // (undo brings used-up materials back from their snapshot).
    crafting: snap.crafting.map((p) => ({ ...p, campaignId, characterId: keep(p.characterId, charIds), recipeId: keep(p.recipeId, wikiIds) }))
  }

  // Inserts reference each other (loot → characters, XP → encounters); check keys at commit.
  db.run(sql`PRAGMA defer_foreign_keys = ON`)
  for (const [, table] of [...TABLES].reverse()) db.delete(table).where(eq(table.campaignId, campaignId)).run()
  for (const [key, table] of TABLES) {
    const list = rows[key]
    for (let i = 0; i < list.length; i += 100) db.insert(table).values(list.slice(i, i + 100) as never).run()
  }
  db.update(campaigns)
    .set({ stashCoins: snap.stashCoins, gameTime: snap.gameTime, updatedAt: Date.now() })
    .where(eq(campaigns.id, campaignId))
    .run()

  // Lore reactions aren't part of snapshots: drop those on quests or PCs the state doesn't have.
  const questIds = new Set(snap.quests.map((q) => q.id))
  for (const r of db.select().from(loreReactions).where(eq(loreReactions.campaignId, campaignId)).all()) {
    const gone = (r.sourceKind === 'quest' && !questIds.has(r.sourceId)) || (r.trigger === 'character' && !(r.targetRef && charIds.has(r.targetRef)))
    if (gone) db.delete(loreReactions).where(eq(loreReactions.id, r.id)).run()
  }
  for (const a of db.select().from(loreAlerts).where(eq(loreAlerts.campaignId, campaignId)).all()) {
    if (a.characterId && !charIds.has(a.characterId)) db.update(loreAlerts).set({ characterId: null }).where(eq(loreAlerts.id, a.id)).run()
  }
}

export function insertSave(
  db: WorldDb,
  campaignId: string,
  name: string,
  snap: CampaignSnapshot,
  kind: SaveKind = 'manual',
  createdAt = Date.now()
): CampaignSaveInfo {
  const enc = encodeSnapshot(snap)
  const row = {
    id: randomUUID(),
    campaignId,
    name: name.trim().slice(0, 200) || 'Saved state',
    kind,
    gameTime: snap.gameTime,
    data: enc.data,
    size: enc.size,
    createdAt
  }
  db.insert(campaignSaves).values(row).run()
  const { data: _data, ...info } = row
  return info
}

/**
 * Keeps the current state before it is replaced: as a named save when the DM asked for one,
 * otherwise as an autosave (a safety net, pruned to MAX_AUTOSAVES).
 */
function keepCurrent(db: WorldDb, campaignId: string, saveAs: string | null, autoName: string) {
  if (saveAs !== null) insertSave(db, campaignId, saveAs, captureSnapshot(db, campaignId))
  else autoSave(db, campaignId, autoName)
}

/** Saves the current state as an autosave and prunes old autosaves. */
export function autoSave(db: WorldDb, campaignId: string, name: string): CampaignSaveInfo {
  return db.transaction((tx) => {
    const info = insertSave(tx, campaignId, name, captureSnapshot(tx, campaignId), 'auto')
    const old = tx
      .select({ id: campaignSaves.id })
      .from(campaignSaves)
      .where(and(eq(campaignSaves.campaignId, campaignId), eq(campaignSaves.kind, 'auto')))
      .orderBy(desc(campaignSaves.createdAt))
      .all()
      .slice(MAX_AUTOSAVES)
    for (const { id } of old) tx.delete(campaignSaves).where(eq(campaignSaves.id, id)).run()
    return info
  })
}

/** Snapshot stored in a save (for exporting or branching). */
export function readSave(db: WorldDb, campaignId: string, saveId: string): { info: CampaignSaveInfo; snapshot: CampaignSnapshot } | null {
  const row = db
    .select()
    .from(campaignSaves)
    .where(and(eq(campaignSaves.id, saveId), eq(campaignSaves.campaignId, campaignId)))
    .get()
  if (!row) return null
  const { data, ...info } = row
  return { info, snapshot: { ...decodeSnapshot(data), gameTime: row.gameTime } }
}

/** All checkpoints of a campaign, decoded (oldest first). */
export function readCheckpoints(db: WorldDb, campaignId: string): { gameTime: number; snapshot: CampaignSnapshot }[] {
  return db
    .select()
    .from(campaignCheckpoints)
    .where(eq(campaignCheckpoints.campaignId, campaignId))
    .orderBy(asc(campaignCheckpoints.gameTime))
    .all()
    .map((r) => ({ gameTime: r.gameTime, snapshot: { ...decodeSnapshot(r.data), gameTime: r.gameTime } }))
}

/** Writes a checkpoint as-is (copying a campaign's history). */
export function insertCheckpoint(db: WorldDb, campaignId: string, gameTime: number, snapshot: CampaignSnapshot): void {
  const enc = encodeSnapshot({ ...snapshot, gameTime: null })
  db.insert(campaignCheckpoints)
    .values({ id: randomUUID(), campaignId, gameTime, ...enc, createdAt: Date.now() })
    .onConflictDoNothing()
    .run()
}

/**
 * Reverts the campaign to in-game time `time`: its state becomes what the past view showed,
 * the clock is set to `time` and later checkpoints are dropped. With `saveAs`, the current
 * state is first kept as a named save. One transaction.
 */
export function revertCampaign(db: WorldDb, campaignId: string, time: number, saveAs: string | null): CampaignInfo {
  if (!Number.isFinite(time)) throw new Error('Expected an in-game time')
  return db.transaction((tx) => {
    const at = snapshotAt(tx, campaignId, time)
    if (!at) throw new Error('Nothing is recorded for that time yet')
    keepCurrent(tx, campaignId, saveAs, 'Before revert')
    restoreSnapshot(tx, campaignId, at.snapshot)
    tx.delete(campaignCheckpoints)
      .where(and(eq(campaignCheckpoints.campaignId, campaignId), gt(campaignCheckpoints.gameTime, at.snapshot.gameTime ?? 0)))
      .run()
    return getCampaign(tx, campaignId)!
  })
}

/* --------------------------------- saves --------------------------------- */

export function listSaves(db: WorldDb, campaignId: string): CampaignSaveInfo[] {
  return db
    .select({
      id: campaignSaves.id,
      campaignId: campaignSaves.campaignId,
      name: campaignSaves.name,
      kind: campaignSaves.kind,
      gameTime: campaignSaves.gameTime,
      size: campaignSaves.size,
      createdAt: campaignSaves.createdAt
    })
    .from(campaignSaves)
    .where(eq(campaignSaves.campaignId, campaignId))
    .orderBy(desc(campaignSaves.createdAt))
    .all()
}

export function saveCampaign(db: WorldDb, campaignId: string, name: string): CampaignSaveInfo {
  return db.transaction((tx) => insertSave(tx, campaignId, name, captureSnapshot(tx, campaignId)))
}

/**
 * Restores a named save (its state and clock). Checkpoints after the save's time are dropped.
 * With `saveAs`, the current state is saved first.
 */
export function restoreSave(db: WorldDb, campaignId: string, saveId: string, saveAs: string | null): CampaignInfo {
  return db.transaction((tx) => {
    const row = tx
      .select()
      .from(campaignSaves)
      .where(and(eq(campaignSaves.id, saveId), eq(campaignSaves.campaignId, campaignId)))
      .get()
    if (!row) throw new Error('That saved state no longer exists')
    keepCurrent(tx, campaignId, saveAs, `Before restoring “${row.name}”`)
    const snap = { ...decodeSnapshot(row.data), gameTime: row.gameTime }
    restoreSnapshot(tx, campaignId, snap)
    if (row.gameTime !== null) {
      tx.delete(campaignCheckpoints)
        .where(and(eq(campaignCheckpoints.campaignId, campaignId), gt(campaignCheckpoints.gameTime, row.gameTime)))
        .run()
    }
    return getCampaign(tx, campaignId)!
  })
}

export function renameSave(db: WorldDb, campaignId: string, saveId: string, name: string): void {
  const clean = name.trim().slice(0, 200)
  if (!clean) throw new Error('A name is required')
  // Naming an autosave keeps it: it becomes a manual save, which is never pruned.
  db.update(campaignSaves)
    .set({ name: clean, kind: 'manual' })
    .where(and(eq(campaignSaves.id, saveId), eq(campaignSaves.campaignId, campaignId)))
    .run()
}

export function deleteSave(db: WorldDb, campaignId: string, saveId: string): void {
  db.delete(campaignSaves)
    .where(and(eq(campaignSaves.id, saveId), eq(campaignSaves.campaignId, campaignId)))
    .run()
}

export function timelineInfo(db: WorldDb, campaignId: string): TimelineInfo {
  return { checkpoints: listCheckpointTimes(db, campaignId), saves: listSaves(db, campaignId) }
}
