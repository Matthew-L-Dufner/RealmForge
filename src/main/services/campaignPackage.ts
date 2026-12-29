/**
 * Campaign packages: a whole campaign (its rows, sessions, handouts, saves and timeline) plus the
 * world content it uses, as one `.rfcampaign` file (a ZIP) or in memory. The same importer
 * duplicates a campaign, branches one from a saved state, copies or moves one to another world,
 * and imports a file into the open world.
 *
 * Importing gives every campaign row a new id (by replacing each old id wherever it appears,
 * including rich-text links and the snapshots inside saves), so a package can be imported into
 * the world it came from as often as needed. World rows keep their ids: a map, wiki page or NPC
 * that's already in the target world is used as it is, anything else is added.
 */
import { randomUUID } from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import { eq, isNull, sql } from 'drizzle-orm'
import type {
  CampaignInfo,
  CampaignSaveInfo,
  CampaignSnapshot,
  CreatureRecord,
  GameRules,
  HandoutRecord,
  LoreAlertRecord,
  LoreReactionRecord,
  MapRecord,
  PinRecord,
  RandomTableRecord,
  SessionLogRecord,
  SessionRecord,
  SnapshotLink,
  WikiPageRecord,
  ZoneRecord
} from '../../shared/domain'
import { isHouseRuleKind, normalizeEditions, normalizeParams, type HouseRuleRecord } from '../../shared/houseRules'
import { validateOverlay, type SpeciesOverlayRecord } from '../../shared/speciesOverlay'
import { normalizeSheet } from '../../shared/pcSheet'
import { isHomebrewType } from '../../shared/homebrew'
import { cleanDayOffset, normalizeCalendar, sameCalendar, withoutDayOffset, type CalendarConfig } from '../../shared/calendar'
import { normalizeHistoryDates, type HistoryEventRecord } from '../../shared/history'
import type { WorldDb } from '../db/client'
import * as repo from '../db/repo'
import {
  campaigns,
  houseRules,
  speciesOverlays,
  characters,
  creatures,
  entityLinks,
  handouts,
  loreAlerts,
  loreReactions,
  mapPins,
  mapZones,
  maps,
  quests,
  randomTables,
  sessionLog,
  sessions,
  wikiPages,
  worldEvents,
  worlds
} from '../db/schema'
import * as timeline from '../db/timeline'
import { ASSET_FOLDERS, resolveAssetPath } from './assetStore'
import { fitsInZip, tooLargeForZip, writeZip, ZipFile, type ZipInput } from './zip'

/** The largest JSON entry read from a campaign file (the snapshot, a save or a checkpoint). */
const MAX_JSON_BYTES = 1024 * 1024 * 1024

export const CAMPAIGN_FILE_EXTENSION = '.rfcampaign'
export const CAMPAIGN_FORMAT = 'realmforge-campaign'
export const CAMPAIGN_FORMAT_VERSION = 1

export interface PackageManifest {
  format: typeof CAMPAIGN_FORMAT
  version: number
  exportedAt: number
  /** The world; `calendar` is its calendar (files from before Phase 19 have none). */
  world: { id: string; name: string; calendar?: CalendarConfig; rules?: GameRules }
  /** `calendar` is the calendar the campaign reads dates in (with its today); `ownCalendar` = not the world's. */
  campaign: Pick<CampaignInfo, 'id' | 'name' | 'description' | 'xpMode' | 'calendar' | 'gameTime' | 'rules' | 'stashCoins' | 'createdAt'> &
    Partial<Pick<CampaignInfo, 'houseRulesOff' | 'ownCalendar'>>
  /** True when the whole world was included, not only what the campaign uses. */
  wholeWorld: boolean
  saves: Pick<CampaignSaveInfo, 'id' | 'name' | 'kind' | 'gameTime' | 'createdAt'>[]
  checkpoints: number[]
  /** World-relative asset paths stored under `files/`. */
  assets: string[]
}

export interface CampaignContent {
  snapshot: CampaignSnapshot
  sessions: SessionRecord[]
  sessionLog: SessionLogRecord[]
  /** The campaign's own handouts. */
  handouts: HandoutRecord[]
  /** The campaign's own lore reactions (to its PCs, on its quests). */
  reactions: LoreReactionRecord[]
  /** The Lore inbox. */
  loreAlerts: LoreAlertRecord[]
}

export interface WorldContent {
  maps: MapRecord[]
  pins: PinRecord[]
  zones: ZoneRecord[]
  wiki: WikiPageRecord[]
  creatures: CreatureRecord[]
  tables: RandomTableRecord[]
  /** World handouts (whole-world packages only). */
  handouts: HandoutRecord[]
  /** World lore reactions of the included wiki pages and NPCs. */
  reactions: LoreReactionRecord[]
  /** The world's house rules (a campaign is played with them). */
  houseRules: HouseRuleRecord[]
  /** Species adjustment overlays the campaign's characters and creatures use (all of them for a whole world). */
  overlays: SpeciesOverlayRecord[]
  /** Link index rows of the included world entries. */
  links: SnapshotLink[]
  /** World History (every entry: a campaign is played in the world's history). */
  history: HistoryEventRecord[]
}

export interface CampaignPackage {
  manifest: PackageManifest
  content: CampaignContent
  world: WorldContent
  saves: { id: string; name: string; kind: CampaignSaveInfo['kind']; gameTime: number | null; createdAt: number; snapshot: CampaignSnapshot }[]
  checkpoints: { gameTime: number; snapshot: CampaignSnapshot }[]
  /**
   * Writes an asset (by its world-relative path) to `dest`; false when it's missing. Files are copied
   * from disk or out of the archive in parts, so map videos never sit in memory whole.
   */
  copyAsset(rel: string, dest: string): boolean
}

export interface BuildOptions {
  /** Include every map, wiki page, NPC, table and world handout, not only what the campaign uses. */
  wholeWorld?: boolean
  /** Use this save's state instead of the current one (branching). */
  fromSaveId?: string | null
  /** Include saves and timeline checkpoints (default true). */
  history?: boolean
  /** Leave world content out (duplicating inside the same world). */
  noWorld?: boolean
}

const emptyWorld = (): WorldContent => ({ maps: [], pins: [], zones: [], wiki: [], creatures: [], tables: [], handouts: [], reactions: [], houseRules: [], overlays: [], links: [], history: [] })

/** Overlays (by their own id) on the snapshots' characters and monsters and on the included creatures. */
function usedOverlays(db: WorldDb, snapshots: CampaignSnapshot[], worldCreatures: Pick<CreatureRecord, 'overlay'>[]): SpeciesOverlayRecord[] {
  const keys = new Set<string>()
  const add = (v: unknown) => {
    const id = (v as { overlayId?: unknown } | null | undefined)?.overlayId
    if (typeof id === 'string') keys.add(id)
  }
  for (const s of snapshots) {
    for (const c of s.characters) add((c as { overlay?: unknown }).overlay)
    for (const e of s.encounters) for (const x of e.combatants) add(x.overlay)
  }
  for (const c of worldCreatures) add(c.overlay)
  return keys.size ? repo.listSpeciesOverlays(db).filter((o) => keys.has(o.key)) : []
}

/** Wiki pages and NPCs a lore reaction points at: its source and the item page it is about. */
function reactionRefs(r: Pick<LoreReactionRecord, 'sourceKind' | 'sourceId' | 'trigger' | 'targetRef'>): { entityKind: string; entityId: string }[] {
  const refs = [{ entityKind: r.sourceKind, entityId: r.sourceId }]
  if (r.trigger === 'item' && r.targetRef) refs.push({ entityKind: 'wiki', entityId: r.targetRef })
  return refs
}

/* --------------------------------- build --------------------------------- */

/** Which world rows a campaign uses: everything its snapshots point at, plus what those point at. */
function usedWorld(db: WorldDb, snapshots: CampaignSnapshot[], handoutRefs: { entityKind: string | null; entityId: string | null }[] = []): WorldContent {
  const ids = { map: new Set<string>(), wiki: new Set<string>(), creature: new Set<string>(), table: new Set<string>() }
  const add = (kind: string | null | undefined, id: string | null | undefined) => {
    if (!kind || !id) return
    if (kind === 'map' || kind === 'wiki' || kind === 'creature' || kind === 'table') ids[kind].add(id)
  }
  for (const s of snapshots) {
    for (const p of s.pins) {
      add('map', p.mapId)
      add('map', p.linkedMapId)
      add(p.entityKind, p.entityId)
    }
    for (const z of s.zones) {
      add('map', z.mapId)
      add('table', z.randomTableId)
    }
    for (const m of s.mapStates) add('map', m.mapId)
    for (const t of s.trackers) {
      add('map', t.mapId)
      add('creature', t.creatureId)
    }
    for (const q of s.quests) add('creature', q.giverId)
    for (const l of s.loot) add('wiki', l.wikiId)
    for (const x of s.shopStates) add('wiki', x.shopId)
    for (const x of s.shopTransactions) add('wiki', x.shopId)
    for (const e of s.encounters)
      for (const c of e.combatants) {
        if (c.kind === 'creature') add('creature', c.refId)
        // Battle maps the fight's tokens stand on.
        add('map', c.token?.mapId)
      }
    for (const o of s.operations) add(o.ownerKind, o.ownerId)
    for (const l of s.links) add(l.toKind, l.toId)
    for (const k of s.knowledge ?? []) add(k.entityKind, k.entityId)
    for (const f of s.finds ?? []) add('map', f.mapId)
    for (const p of s.crafting ?? []) {
      add('wiki', p.recipeId)
      for (const m of p.materials) add('wiki', m.item?.wikiId ?? null)
    }
    // Factions the PCs have renown with.
    for (const c of s.characters) for (const r of normalizeSheet((c as { sheet?: unknown }).sheet).renown) add('wiki', r.factionId)
  }
  // Campaign handouts made from a wiki page or NPC ("Show to players"), and lore reactions.
  for (const h of handoutRefs) add(h.entityKind, h.entityId)

  const allMaps = new Map(db.select().from(maps).all().map((m) => [m.id, m]))
  const allWiki = new Map(db.select().from(wikiPages).all().map((w) => [w.id, w]))
  // The homebrew library (spells, classes, subclasses, species, feats) goes with every campaign, like house rules:
  // characters name its classes and species in plain text, so "used" can't be told reliably.
  for (const w of allWiki.values()) if (w.type !== 'item' && isHomebrewType(w.type)) add('wiki', w.id)
  // World History goes with every campaign too, with the pages and NPCs it mentions.
  const history = repo.listHistory(db)
  const historyIds = new Set(history.map((h) => h.id))
  const worldPins = db.select().from(mapPins).where(isNull(mapPins.campaignId)).all()
  const worldZones = db.select().from(mapZones).where(isNull(mapZones.campaignId)).all()
  const worldLinks = db.select().from(entityLinks).where(isNull(entityLinks.campaignId)).all()
  const worldReactions = db.select().from(loreReactions).where(isNull(loreReactions.campaignId)).all()
  const sourceUsed = (r: LoreReactionRecord) => (ids as Record<string, Set<string>>)[r.sourceKind]?.has(r.sourceId) ?? false

  // A shared pin that points at one of the campaign's quests, PCs or encounters puts its map in use.
  const own = new Set(snapshots.flatMap((s) => [...s.quests, ...s.characters, ...s.encounters].map((r) => r.id)))
  for (const p of worldPins) if (p.entityId && own.has(p.entityId)) add('map', p.mapId)

  // Expand until nothing new turns up: parent maps and pages, world pins and zones on used
  // maps, and links out of used world entries.
  for (let changed = true; changed; ) {
    const before = ids.map.size + ids.wiki.size + ids.creature.size + ids.table.size
    for (const id of [...ids.map]) add('map', allMaps.get(id)?.parentMapId)
    // A building travels whole: every floor of a used floor's building.
    for (const id of [...ids.map]) {
      const m = allMaps.get(id)
      if (!m || m.floor === null) continue
      const main = m.floorOf ?? m.id
      for (const x of allMaps.values()) if (x.id === main || x.floorOf === main) add('map', x.id)
    }
    for (const id of [...ids.wiki]) add('wiki', allWiki.get(id)?.parentId)
    for (const p of worldPins) {
      if (!ids.map.has(p.mapId)) continue
      add('map', p.linkedMapId)
      add(p.entityKind, p.entityId)
    }
    for (const z of worldZones) if (ids.map.has(z.mapId)) add('table', z.randomTableId)
    for (const l of worldLinks) if ((ids as Record<string, Set<string>>)[l.fromKind]?.has(l.fromId) || (l.fromKind === 'history' && historyIds.has(l.fromId))) add(l.toKind, l.toId)
    for (const r of worldReactions) if (sourceUsed(r) && r.trigger === 'item') add('wiki', r.targetRef)
    changed = ids.map.size + ids.wiki.size + ids.creature.size + ids.table.size !== before
  }

  const pick = <T extends { id: string }>(rows: T[], set: Set<string>) => rows.filter((r) => set.has(r.id))
  return {
    maps: pick([...allMaps.values()], ids.map),
    wiki: pick([...allWiki.values()], ids.wiki),
    creatures: pick(db.select().from(creatures).all(), ids.creature),
    tables: pick(db.select().from(randomTables).all(), ids.table),
    pins: worldPins.filter((p) => ids.map.has(p.mapId)),
    zones: worldZones.filter((z) => ids.map.has(z.mapId)),
    handouts: [],
    reactions: worldReactions.filter(sourceUsed),
    houseRules: repo.listHouseRules(db),
    overlays: [],
    links: worldLinks.filter((l) => (ids as Record<string, Set<string>>)[l.fromKind]?.has(l.fromId) || (l.fromKind === 'history' && historyIds.has(l.fromId))),
    history
  }
}

function wholeWorld(db: WorldDb): WorldContent {
  return {
    maps: db.select().from(maps).all(),
    wiki: db.select().from(wikiPages).all(),
    creatures: db.select().from(creatures).all(),
    tables: db.select().from(randomTables).all(),
    pins: db.select().from(mapPins).where(isNull(mapPins.campaignId)).all(),
    zones: db.select().from(mapZones).where(isNull(mapZones.campaignId)).all(),
    handouts: db.select().from(handouts).where(isNull(handouts.campaignId)).all(),
    reactions: db.select().from(loreReactions).where(isNull(loreReactions.campaignId)).all(),
    houseRules: repo.listHouseRules(db),
    overlays: repo.listSpeciesOverlays(db),
    links: db.select().from(entityLinks).where(isNull(entityLinks.campaignId)).all(),
    history: repo.listHistory(db)
  }
}

/** Reads a campaign (and the world content it uses) from a world database. */
export function buildCampaignPackage(db: WorldDb, worldDir: string, campaignId: string, opts: BuildOptions = {}): CampaignPackage {
  const campaign = repo.getCampaign(db, campaignId)
  if (!campaign) throw new Error('That campaign no longer exists')
  const world = repo.getWorldRow(db)!
  const history = opts.history ?? true

  let snapshot = timeline.captureSnapshot(db, campaignId)
  if (opts.fromSaveId) {
    const save = timeline.readSave(db, campaignId, opts.fromSaveId)
    if (!save) throw new Error('That saved state no longer exists')
    snapshot = save.snapshot
  }
  const content: CampaignContent = {
    snapshot,
    sessions: db.select().from(sessions).where(eq(sessions.campaignId, campaignId)).all(),
    sessionLog: db.select().from(sessionLog).where(eq(sessionLog.campaignId, campaignId)).all(),
    handouts: db.select().from(handouts).where(eq(handouts.campaignId, campaignId)).all(),
    reactions: db.select().from(loreReactions).where(eq(loreReactions.campaignId, campaignId)).all(),
    loreAlerts: db.select().from(loreAlerts).where(eq(loreAlerts.campaignId, campaignId)).all()
  }
  // The world reactions behind the inbox's alerts put their sources in use.
  const alerted = new Set(content.loreAlerts.map((a) => a.reactionId))
  const alertedWorld = alerted.size ? db.select().from(loreReactions).where(isNull(loreReactions.campaignId)).all().filter((r) => alerted.has(r.id)) : []
  const worldRefs = [...content.handouts, ...[...content.reactions, ...alertedWorld].flatMap(reactionRefs)]
  const saves = history
    ? timeline.listSaves(db, campaignId).map((s) => ({ ...s, snapshot: timeline.readSave(db, campaignId, s.id)!.snapshot }))
    : []
  const checkpoints = history ? timeline.readCheckpoints(db, campaignId) : []
  const allSnapshots = [snapshot, ...saves.map((s) => s.snapshot), ...checkpoints.map((c) => c.snapshot)]
  const worldContent = opts.noWorld ? emptyWorld() : opts.wholeWorld ? wholeWorld(db) : usedWorld(db, allSnapshots, worldRefs)
  if (!opts.noWorld && !opts.wholeWorld) worldContent.overlays = usedOverlays(db, allSnapshots, worldContent.creatures)

  const assets = new Set<string>()
  for (const m of worldContent.maps) {
    assets.add(m.imagePath)
    // Phase 25: a video map's still frame.
    if (m.posterPath) assets.add(m.posterPath)
  }
  for (const c of worldContent.creatures) if (c.portraitPath) assets.add(c.portraitPath)
  for (const h of [...worldContent.handouts, ...content.handouts]) if (h.imagePath) assets.add(h.imagePath)
  for (const s of allSnapshots) for (const c of s.characters) if (c.portraitPath) assets.add(c.portraitPath)

  return {
    manifest: {
      format: CAMPAIGN_FORMAT,
      version: CAMPAIGN_FORMAT_VERSION,
      exportedAt: Date.now(),
      world: { id: world.id, name: world.name, calendar: repo.worldFields(db).calendar, rules: world.rules },
      campaign: {
        id: campaign.id,
        name: campaign.name,
        description: campaign.description,
        xpMode: campaign.xpMode,
        calendar: campaign.calendar,
        ownCalendar: campaign.ownCalendar,
        gameTime: opts.fromSaveId ? snapshot.gameTime : campaign.gameTime,
        rules: campaign.rules,
        houseRulesOff: campaign.houseRulesOff,
        stashCoins: snapshot.stashCoins,
        createdAt: campaign.createdAt
      },
      wholeWorld: !!opts.wholeWorld,
      saves: saves.map(({ snapshot: _s, ...info }) => ({ id: info.id, name: info.name, kind: info.kind, gameTime: info.gameTime, createdAt: info.createdAt })),
      checkpoints: checkpoints.map((c) => c.gameTime),
      assets: [...assets].sort()
    },
    content,
    world: worldContent,
    saves: saves.map((s) => ({ id: s.id, name: s.name, kind: s.kind, gameTime: s.gameTime, createdAt: s.createdAt, snapshot: s.snapshot })),
    checkpoints,
    copyAsset: (rel, dest) => {
      const abs = resolveAssetPath(worldDir, rel)
      if (!abs || !fs.existsSync(abs)) return false
      fs.copyFileSync(abs, dest)
      return true
    }
  }
}

/* ------------------------------ file format ------------------------------ */

const json = (v: unknown) => Buffer.from(JSON.stringify(v), 'utf8')
const isAssetPath = (rel: unknown): rel is string =>
  typeof rel === 'string' && (ASSET_FOLDERS as readonly string[]).includes(rel.split('/')[0] ?? '') && !rel.split('/').includes('..')

/** Writes a package as a `.rfcampaign` file. Missing asset files are skipped. */
export function writeCampaignFile(pkg: CampaignPackage, dest: string, worldDir: string): void {
  const entries: ZipInput[] = [
    { name: 'manifest.json', data: json(pkg.manifest) },
    { name: 'campaign.json', data: json(pkg.content) },
    { name: 'world.json', data: json(pkg.world) },
    ...pkg.saves.map((s) => ({ name: `saves/${s.id}.json`, data: json(s.snapshot) })),
    ...pkg.checkpoints.map((c) => ({ name: `checkpoints/${c.gameTime}.json`, data: json(c.snapshot) }))
  ]
  const sizes: { rel: string; bytes: number }[] = []
  for (const rel of pkg.manifest.assets) {
    const abs = resolveAssetPath(worldDir, rel)
    if (abs && fs.existsSync(abs)) {
      entries.push({ name: `files/${rel}`, file: abs, store: true })
      sizes.push({ rel, bytes: fs.statSync(abs).size })
    }
  }
  // Phase 25: map videos can make a campaign file too large: say which maps before writing.
  const jsonBytes = entries.reduce((n, e) => n + ('data' in e && e.data ? e.data.length : 0), 0)
  if (!fitsInZip([{ name: 'campaign.json', bytes: jsonBytes }, ...sizes.map((s) => ({ name: `files/${s.rel}`, bytes: s.bytes }))])) {
    const names = new Map<string, string>()
    for (const m of pkg.world.maps) {
      names.set(m.imagePath, m.name)
      if (m.posterPath) names.set(m.posterPath, `${m.name} (still frame)`)
    }
    const maps = sizes.filter((s) => names.has(s.rel)).map((s) => ({ label: names.get(s.rel)!, bytes: s.bytes }))
    throw new Error(tooLargeForZip('campaign file', maps, 'Make those videos smaller (a shorter loop or a lower resolution), or export without the whole world.'))
  }
  const tmp = `${dest}.part`
  writeZip(tmp, entries)
  fs.renameSync(tmp, dest)
}

/** Reads a `.rfcampaign` file. Throws when it isn't one. */
export function readCampaignFile(file: string): CampaignPackage {
  const what = 'RealmForge campaign file'
  // Read from disk: only the directory and the JSON entries are loaded, never the map videos.
  const zip = ZipFile.open(file, what)
  try {
    return readCampaignZip(zip, file, what)
  } finally {
    zip.close()
  }
}

function readCampaignZip(zip: ZipFile, file: string, what: string): CampaignPackage {
  const read = (name: string) => {
    const buf = zip.read(name, MAX_JSON_BYTES)
    if (!buf) throw new Error(`Not a valid ${what} (${name} is missing).`)
    return JSON.parse(buf.toString('utf8')) as unknown
  }
  const manifest = read('manifest.json') as PackageManifest
  if (manifest?.format !== CAMPAIGN_FORMAT) throw new Error(`Not a ${what}.`)
  if (typeof manifest.version !== 'number' || manifest.version > CAMPAIGN_FORMAT_VERSION) {
    throw new Error('This campaign file was made by a newer version of RealmForge. Update the app to import it.')
  }
  const content = read('campaign.json') as CampaignContent
  const world = { ...emptyWorld(), ...(read('world.json') as Partial<WorldContent>) }
  if (!Array.isArray(world.houseRules)) world.houseRules = []
  if (!Array.isArray(world.overlays)) world.overlays = []
  if (!Array.isArray(world.history)) world.history = []
  const names = new Set(zip.names())
  const saves = (Array.isArray(manifest.saves) ? manifest.saves : [])
    .filter((s) => names.has(`saves/${s.id}.json`))
    .map((s) => ({ ...s, snapshot: timeline.fillSnapshot(read(`saves/${s.id}.json`) as Partial<CampaignSnapshot>) }))
  const checkpoints = (Array.isArray(manifest.checkpoints) ? manifest.checkpoints : [])
    .filter((t) => Number.isFinite(t) && names.has(`checkpoints/${t}.json`))
    .map((t) => ({ gameTime: t, snapshot: timeline.fillSnapshot(read(`checkpoints/${t}.json`) as Partial<CampaignSnapshot>) }))
  for (const key of ['quests', 'characters', 'encounters', 'loot', 'pins', 'zones'] as const) {
    if (!Array.isArray(content?.snapshot?.[key])) throw new Error(`Not a valid ${what} (campaign data is damaged).`)
  }
  return {
    manifest: { ...manifest, assets: (manifest.assets ?? []).filter(isAssetPath) },
    content: {
      snapshot: timeline.fillSnapshot(content.snapshot),
      sessions: content.sessions ?? [],
      sessionLog: content.sessionLog ?? [],
      handouts: content.handouts ?? [],
      reactions: Array.isArray(content.reactions) ? content.reactions : [],
      loreAlerts: Array.isArray(content.loreAlerts) ? content.loreAlerts : []
    },
    world,
    saves,
    checkpoints,
    copyAsset: (rel, dest) => {
      if (!isAssetPath(rel)) return false
      const z = ZipFile.open(file, what)
      try {
        return z.extractTo(`files/${rel}`, dest)
      } finally {
        z.close()
      }
    }
  }
}

/* -------------------------------- import -------------------------------- */

/** Replaces every string equal to a key of `map` (ids, asset paths) anywhere in `value`. */
export function remapIds<T>(value: T, map: Map<string, string>): T {
  const walk = (v: unknown): unknown => {
    if (typeof v === 'string') return map.get(v) ?? v
    if (Array.isArray(v)) return v.map(walk)
    if (v && typeof v === 'object') {
      const out: Record<string, unknown> = {}
      for (const [k, x] of Object.entries(v)) out[k] = walk(x)
      return out
    }
    return v
  }
  return walk(value) as T
}

function uniqueName(db: WorldDb, name: string): string {
  const taken = new Set(repo.listCampaigns(db).map((c) => c.name.toLowerCase()))
  const base = name.trim() || 'Imported campaign'
  if (!taken.has(base.toLowerCase())) return base
  for (let n = 2; ; n++) if (!taken.has(`${base} (${n})`.toLowerCase())) return `${base} (${n})`
}

export interface ImportOptions {
  /** Name of the new campaign (made unique in the target world). Defaults to the package's. */
  name?: string
}

/**
 * Adds a packaged campaign to a world as a new campaign. Asset files are copied into
 * `worldDir` first (campaign-only files get new names, so copies never share one), then every
 * row is written in one transaction.
 */
export function importCampaignPackage(db: WorldDb, worldDir: string, pkg: CampaignPackage, opts: ImportOptions = {}): CampaignInfo {
  const world = repo.getWorldRow(db)
  if (!world) throw new Error('World row missing')
  const { manifest, content } = pkg

  // New ids for everything that belongs to the campaign, in every state it was saved in.
  const ids = new Map<string, string>([
    [manifest.campaign.id, randomUUID()],
    [manifest.world.id, world.id]
  ])
  const fresh = (id: unknown) => {
    if (typeof id === 'string' && !ids.has(id)) ids.set(id, randomUUID())
  }
  const snapshots = [content.snapshot, ...pkg.saves.map((s) => s.snapshot), ...pkg.checkpoints.map((c) => c.snapshot)]
  for (const s of snapshots) {
    for (const key of ['quests', 'characters', 'encounters', 'loot', 'xpAwards', 'calendarEvents', 'shopTransactions', 'trackers', 'operations', 'pins', 'zones', 'knowledge', 'finds', 'crafting'] as const) {
      for (const row of (s[key] ?? []) as { id: string }[]) fresh(row.id)
    }
  }
  for (const r of [...content.sessions, ...content.sessionLog, ...content.handouts, ...content.reactions, ...content.loreAlerts]) fresh(r.id)

  // Campaign-only files (portraits, handout images) are copied under new names.
  const campaignAssets = new Set<string>()
  for (const s of snapshots) for (const c of s.characters ?? []) if (c.portraitPath) campaignAssets.add(c.portraitPath)
  for (const h of content.handouts) if (h.imagePath) campaignAssets.add(h.imagePath)
  const written: string[] = []
  const copy = (from: string, to: string) => {
    const abs = resolveAssetPath(worldDir, to)
    if (!abs || !isAssetPath(to)) return
    if (fs.existsSync(abs)) return
    fs.mkdirSync(path.dirname(abs), { recursive: true })
    if (!pkg.copyAsset(from, abs)) return
    written.push(abs)
  }
  try {
    for (const rel of campaignAssets) {
      if (!isAssetPath(rel)) continue
      const next = `${rel.split('/')[0]}/${randomUUID()}${path.extname(rel).toLowerCase()}`
      ids.set(rel, next)
      copy(rel, next)
    }
    const worldAssets = [
      ...pkg.world.maps.map((m) => m.imagePath),
      ...pkg.world.maps.map((m) => m.posterPath),
      ...pkg.world.creatures.map((c) => c.portraitPath),
      ...pkg.world.handouts.map((h) => h.imagePath)
    ]
    for (const rel of worldAssets) if (rel && isAssetPath(rel) && !campaignAssets.has(rel)) copy(rel, rel)

    const campaignId = ids.get(manifest.campaign.id)!
    const w = remapIds(pkg.world, ids)
    const c = remapIds(content, ids)
    return db.transaction((tx) => {
      tx.run(sql`PRAGMA defer_foreign_keys = ON`)
      const insert = (table: Parameters<typeof tx.insert>[0], rows: unknown[]) => {
        for (let i = 0; i < rows.length; i += 100) tx.insert(table).values(rows.slice(i, i + 100) as never).onConflictDoNothing().run()
      }
      const worldRow = <T extends object>(r: T) => ({ ...r, worldId: world.id })
      insert(maps, w.maps.map(worldRow))
      insert(wikiPages, w.wiki.map(worldRow))
      insert(creatures, w.creatures.map(worldRow))
      insert(randomTables, w.tables.map(worldRow))
      const mapIds = new Set(tx.select({ id: maps.id }).from(maps).all().map((r) => r.id))
      insert(
        mapPins,
        w.pins.filter((p) => mapIds.has(p.mapId)).map((p) => ({ ...p, campaignId: null, linkedMapId: p.linkedMapId && mapIds.has(p.linkedMapId) ? p.linkedMapId : null }))
      )
      // World files from before Phase 18 have no zone resources.
      insert(mapZones, w.zones.filter((z) => mapIds.has(z.mapId)).map((z) => ({ ...z, campaignId: null, resources: z.resources ?? [] })))
      insert(handouts, w.handouts.map((h) => ({ ...worldRow(h), campaignId: null })))
      insert(entityLinks, w.links.map((l) => ({ ...l, campaignId: null })))
      // World History keeps its ids, like house rules: copying a campaign back adds nothing.
      insert(worldEvents, w.history.map((h) => ({ ...worldRow(h), ...normalizeHistoryDates(h) })))
      // World reactions only for entries the world has (it may have deleted some since).
      const worldHas: Record<'wiki' | 'creature', Set<string>> = {
        wiki: new Set(tx.select({ id: wikiPages.id }).from(wikiPages).all().map((r) => r.id)),
        creature: new Set(tx.select({ id: creatures.id }).from(creatures).all().map((r) => r.id))
      }
      const itemRef = (r: LoreReactionRecord) => (r.trigger === 'item' && r.targetRef && !worldHas.wiki.has(r.targetRef) ? null : r.targetRef)
      insert(
        loreReactions,
        w.reactions
          .filter((r) => r.sourceKind !== 'quest' && worldHas[r.sourceKind].has(r.sourceId) && r.trigger !== 'character')
          .map((r) => ({ ...worldRow(r), campaignId: null, targetRef: itemRef(r) }))
      )
      // House rules keep their ids, so copying a campaign back into its world adds nothing.
      insert(
        houseRules,
        w.houseRules.filter((r) => isHouseRuleKind(r.kind)).map((r) => ({ ...worldRow(r), params: normalizeParams(r.kind, r.params), editions: normalizeEditions(r.editions) }))
      )
      // Overlays too; a world that has an overlay with the same id keeps its own.
      insert(
        speciesOverlays,
        w.overlays.flatMap((o) => {
          const definition = validateOverlay(o.definition).overlay
          return definition ? [{ ...worldRow(o), key: definition.id, name: definition.name, definition }] : []
        })
      )

      const now = Date.now()
      // The campaign follows this world's calendar when it reads dates the same way; otherwise it keeps
      // its own. A world with no campaigns and no calendar of its own takes the file's world calendar.
      const fileCalendar = normalizeCalendar(manifest.campaign.calendar ?? null)
      const fileWorldCalendar = manifest.world.calendar ? normalizeCalendar(manifest.world.calendar) : null
      const freshWorld = !world.calendar && !tx.select({ id: campaigns.id }).from(campaigns).limit(1).get()
      if (freshWorld && (fileWorldCalendar || !sameCalendar(fileCalendar, null))) {
        tx.update(worlds).set({ calendar: withoutDayOffset(fileWorldCalendar ?? fileCalendar) }).where(eq(worlds.id, world.id)).run()
      }
      const targetCalendar = tx.select({ calendar: worlds.calendar }).from(worlds).where(eq(worlds.id, world.id)).get()?.calendar ?? null
      tx.insert(campaigns)
        .values({
          id: campaignId,
          worldId: world.id,
          name: uniqueName(tx, opts.name ?? manifest.campaign.name),
          description: manifest.campaign.description ?? '',
          xpMode: manifest.campaign.xpMode ?? 'xp',
          // A copy inside its own world keeps its own calendar even when the two read the same.
          calendar: sameCalendar(fileCalendar, targetCalendar) && !(manifest.campaign.ownCalendar && manifest.world.id === world.id) ? null : withoutDayOffset(fileCalendar),
          dayOffset: cleanDayOffset(fileCalendar.dayOffset),
          rules: manifest.campaign.rules ?? '5.5e',
          houseRulesOff: Array.isArray(manifest.campaign.houseRulesOff) ? manifest.campaign.houseRulesOff.filter((x) => typeof x === 'string') : [],
          gameTime: manifest.campaign.gameTime ?? null,
          lastOpenedAt: null,
          createdAt: now,
          updatedAt: now
        })
        .run()
      timeline.restoreSnapshot(tx, campaignId, { ...c.snapshot, gameTime: manifest.campaign.gameTime ?? null })
      insert(sessions, c.sessions.map((s) => ({ ...s, campaignId })))
      insert(sessionLog, c.sessionLog.map((l) => ({ ...l, campaignId })))
      insert(handouts, c.handouts.map((h) => ({ ...h, worldId: world.id, campaignId })))
      // The campaign's reactions, where their source and character came along.
      const questIds = new Set(tx.select({ id: quests.id }).from(quests).where(eq(quests.campaignId, campaignId)).all().map((r) => r.id))
      const characterIds = new Set(tx.select({ id: characters.id }).from(characters).where(eq(characters.campaignId, campaignId)).all().map((r) => r.id))
      const sourceOk = (r: LoreReactionRecord) => (r.sourceKind === 'quest' ? questIds.has(r.sourceId) : worldHas[r.sourceKind].has(r.sourceId))
      insert(
        loreReactions,
        c.reactions
          .filter((r) => sourceOk(r) && (r.trigger !== 'character' || (r.targetRef !== null && characterIds.has(r.targetRef))))
          .map((r) => ({ ...r, worldId: world.id, campaignId, targetRef: itemRef(r) }))
      )
      const reactionIds = new Set(tx.select({ id: loreReactions.id }).from(loreReactions).all().map((r) => r.id))
      insert(
        loreAlerts,
        c.loreAlerts
          .filter((a) => reactionIds.has(a.reactionId))
          .map((a) => ({ ...a, campaignId, characterId: a.characterId && characterIds.has(a.characterId) ? a.characterId : null }))
      )
      for (const s of pkg.saves) {
        timeline.insertSave(tx, campaignId, s.name, remapIds({ ...s.snapshot, gameTime: s.gameTime }, ids), s.kind === 'auto' ? 'auto' : 'manual', s.createdAt)
      }
      for (const cp of pkg.checkpoints) timeline.insertCheckpoint(tx, campaignId, cp.gameTime, remapIds(cp.snapshot, ids))
      return repo.getCampaign(tx, campaignId)!
    })
  } catch (err) {
    for (const f of written) fs.rmSync(f, { force: true })
    throw err
  }
}

/** Copies a campaign inside its own world (duplicate, or branch from a saved state). */
export function duplicateCampaign(
  db: WorldDb,
  worldDir: string,
  campaignId: string,
  opts: { name: string; fromSaveId?: string | null }
): CampaignInfo {
  const pkg = buildCampaignPackage(db, worldDir, campaignId, { noWorld: true, fromSaveId: opts.fromSaveId, history: !opts.fromSaveId })
  return importCampaignPackage(db, worldDir, pkg, { name: opts.name })
}
