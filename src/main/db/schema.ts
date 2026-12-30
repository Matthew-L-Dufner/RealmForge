import { sql } from 'drizzle-orm'
import { blob, index, integer, primaryKey, real, sqliteTable, text, uniqueIndex } from 'drizzle-orm/sqlite-core'
import type { CalendarConfig } from '../../shared/calendar'
import type { HistoryKind, HistoryPrecision } from '../../shared/history'
import type { FloorAlign } from '../../shared/floors'
import type {
  Attitude,
  LoreContext,
  ReactionSourceKind,
  ReactionTrigger,
  GameRules,
  SaveKind,
  OperationStatus,
  OperationStep,
  TrackerMode,
  TrackerRoutine,
  Coins,
  LootItemRecord,
  ProfessionGain,
  CraftCheck,
  CraftKind,
  CraftMaterial,
  CraftOutput,
  CraftStatus,
  ShopItem,
  TradeKind,
  FogShape,
  HandoutKind,
  HandoutSourceKind,
  KnowledgeKind,
  LogKind,
  SessionStatus,
  Combatant,
  CreatureKind,
  EncounterRules,
  EncounterStatus,
  TableEntry,
  XpMode,
  XpShare,
  GridType,
  MapFootprint,
  MapLayer,
  MapLighting,
  MapMedia,
  PinCategory,
  QuestStage,
  QuestStatus,
  Roleplay,
  VttData,
  WikiData,
  WikiType
} from '../../shared/domain'
import type { EntityKind, RichDoc } from '../../shared/richtext'
import type { CharacterOverlayState, SpeciesOverlayDefinition } from '../../shared/speciesOverlay'
import type { Spellcasting } from '../../shared/spellcasting'
import type { HouseRuleKind, HouseRuleParams } from '../../shared/houseRules'
import type { PcSheet } from '../../shared/pcSheet'
import type { ZoneResource } from '../../shared/professions'
import type { MarkerDate } from '../../shared/markerVersions'
import type { AbilityKey, StatBlock } from '../../shared/statblock'

const timestamps = {
  createdAt: integer('created_at').notNull().default(sql`(unixepoch() * 1000)`),
  updatedAt: integer('updated_at').notNull().default(sql`(unixepoch() * 1000)`)
}

/** One row per world database: the shared setting that campaigns are played in. */
export const worlds = sqliteTable('worlds', {
  id: text('id').primaryKey(),
  name: text('name').notNull(),
  description: text('description').notNull().default(''),
  /** The world calendar every campaign follows unless it keeps its own; null = Calendar of Harptos. */
  calendar: text('calendar', { mode: 'json' }).$type<CalendarConfig>(),
  /** Game rules for new campaigns and for the World pages when no campaign is open. */
  rules: text('rules').$type<GameRules>().notNull().default('5.5e'),
  ...timestamps
})

export const campaigns = sqliteTable(
  'campaigns',
  {
    id: text('id').primaryKey(),
    worldId: text('world_id')
      .notNull()
      .references(() => worlds.id, { onDelete: 'cascade' }),
    name: text('name').notNull(),
    description: text('description').notNull().default(''),
    lastOpenedAt: integer('last_opened_at'),
    xpMode: text('xp_mode').$type<XpMode>().notNull().default('xp'),
    stashCoins: text('stash_coins', { mode: 'json' })
      .$type<Coins>()
      .notNull()
      .default(sql`'{"pp":0,"gp":0,"ep":0,"sp":0,"cp":0}'`),
    /** The campaign's own calendar; null = it follows the world calendar. */
    calendar: text('calendar', { mode: 'json' }).$type<CalendarConfig>(),
    /** Days added before the clock is read as a date: the campaign's own today (CalendarConfig.dayOffset). */
    dayOffset: integer('day_offset').notNull().default(0),
    gameTime: integer('game_time'),
    /** Rules system the campaign is played with (Settings › Game rules). */
    rules: text('rules').$type<GameRules>().notNull().default('5.5e'),
    /** World house rules switched off in this campaign (rule ids). */
    houseRulesOff: text('house_rules_off', { mode: 'json' }).$type<string[]>().notNull().default(sql`'[]'`),
    ...timestamps
  },
  (t) => [index('campaigns_world_idx').on(t.worldId)]
)

export const maps = sqliteTable(
  'maps',
  {
    id: text('id').primaryKey(),
    worldId: text('world_id')
      .notNull()
      .references(() => worlds.id, { onDelete: 'cascade' }),
    parentMapId: text('parent_map_id'),
    /** Map layer (world, region, local, place, site); null = not set. */
    layer: text('layer').$type<MapLayer>(),
    /** Where the map sits on its parent map, in the parent's pixels. */
    footprint: text('footprint', { mode: 'json' }).$type<MapFootprint>(),
    /** Zoom factor from one layer to the next. */
    layerZoom: real('layer_zoom').notNull().default(2),
    /** Phase 24: floor number in a building (0 = ground); null = not part of a building. */
    floor: integer('floor'),
    /** The building's main floor; null on the main floor. */
    floorOf: text('floor_of'),
    floorName: text('floor_name').notNull().default(''),
    /** Where the floor's image sits in the main floor's pixels. */
    floorAlign: text('floor_align', { mode: 'json' }).$type<FloorAlign>(),
    /** Phase 25: the picture moves (a video or an animated GIF); null = a still image. */
    media: text('media').$type<MapMedia>(),
    /** A still frame of a video map (PNG in `maps/`); null until the DM's window has made one. */
    posterPath: text('poster_path'),
    name: text('name').notNull(),
    kind: text('kind', { enum: ['image', 'vtt'] }).notNull(),
    imagePath: text('image_path').notNull(),
    width: integer('width').notNull(),
    height: integer('height').notNull(),
    gridType: text('grid_type').$type<GridType>().notNull().default('square'),
    gridVisible: integer('grid_visible', { mode: 'boolean' }).notNull().default(true),
    gridSize: real('grid_size').notNull().default(70),
    gridOffsetX: real('grid_offset_x').notNull().default(0),
    gridOffsetY: real('grid_offset_y').notNull().default(0),
    gridColor: text('grid_color').notNull().default('#ffffff'),
    gridOpacity: real('grid_opacity').notNull().default(0.25),
    distancePerCell: real('distance_per_cell').notNull().default(5),
    distanceUnit: text('distance_unit').notNull().default('ft'),
    vtt: text('vtt', { mode: 'json' }).$type<VttData>(),
    /** Phase 26: day | dark | clock; null = daylight. */
    lighting: text('lighting').$type<MapLighting>(),
    /** Phase 26: walls and closed doors stop the party's sight. */
    wallsBlockSight: integer('walls_block_sight', { mode: 'boolean' }).notNull().default(true),
    sortOrder: integer('sort_order').notNull().default(0),
    ...timestamps
  },
  (t) => [index('maps_world_idx').on(t.worldId), index('maps_parent_idx').on(t.parentMapId)]
)

export const mapPins = sqliteTable(
  'map_pins',
  {
    id: text('id').primaryKey(),
    mapId: text('map_id')
      .notNull()
      .references(() => maps.id, { onDelete: 'cascade' }),
    x: real('x').notNull(),
    y: real('y').notNull(),
    category: text('category').$type<PinCategory>().notNull().default('location'),
    title: text('title').notNull().default(''),
    description: text('description').notNull().default(''),
    playerVisible: integer('player_visible', { mode: 'boolean' }).notNull().default(false),
    linkedMapId: text('linked_map_id').references(() => maps.id, { onDelete: 'set null' }),
    /** Layer the marker shows at (null = every zoom). */
    layer: text('layer').$type<MapLayer>(),
    /** null = shared by every campaign in the world; otherwise visible only in that campaign. */
    campaignId: text('campaign_id').references(() => campaigns.id, { onDelete: 'cascade' }),
    /** Polymorphic link to a wiki page / creature / quest (cleared when that entity is deleted). */
    entityKind: text('entity_kind').$type<EntityKind>(),
    entityId: text('entity_id'),
    /** Phase 23: the first item of this one's series (a later dated version), or the world series a campaign row replaces. */
    baseId: text('base_id'),
    /** Phase 23: dates of the world calendar the item shows from / is gone from (null = no limit). */
    validFrom: text('valid_from', { mode: 'json' }).$type<MarkerDate | null>(),
    validUntil: text('valid_until', { mode: 'json' }).$type<MarkerDate | null>(),
    /** Phase 23: a World History era the item lasts for (its dates are then ignored). */
    eraId: text('era_id'),
    /** Phase 23, campaign rows: the world series is gone in this campaign. */
    removed: integer('removed', { mode: 'boolean' }).notNull().default(false),
    ...timestamps
  },
  (t) => [
    index('map_pins_map_idx').on(t.mapId),
    index('map_pins_campaign_idx').on(t.campaignId),
    index('map_pins_entity_idx').on(t.entityKind, t.entityId),
    index('map_pins_base_idx').on(t.baseId)
  ]
)

export const mapZones = sqliteTable(
  'map_zones',
  {
    id: text('id').primaryKey(),
    mapId: text('map_id')
      .notNull()
      .references(() => maps.id, { onDelete: 'cascade' }),
    name: text('name').notNull().default(''),
    points: text('points', { mode: 'json' }).$type<number[]>().notNull(),
    color: text('color').notNull().default('#f59e0b'),
    playerVisible: integer('player_visible', { mode: 'boolean' }).notNull().default(false),
    randomTableId: text('random_table_id'),
    notes: text('notes').notNull().default(''),
    /** Resources gathered in the zone (Phase 18). */
    resources: text('resources', { mode: 'json' }).$type<ZoneResource[]>().notNull().default(sql`'[]'`),
    /** null = shared by every campaign in the world; otherwise visible only in that campaign. */
    campaignId: text('campaign_id').references(() => campaigns.id, { onDelete: 'cascade' }),
    /** Phase 23: the first item of this one's series (a later dated version), or the world series a campaign row replaces. */
    baseId: text('base_id'),
    /** Phase 23: dates of the world calendar the item shows from / is gone from (null = no limit). */
    validFrom: text('valid_from', { mode: 'json' }).$type<MarkerDate | null>(),
    validUntil: text('valid_until', { mode: 'json' }).$type<MarkerDate | null>(),
    /** Phase 23: a World History era the item lasts for (its dates are then ignored). */
    eraId: text('era_id'),
    /** Phase 23, campaign rows: the world series is gone in this campaign. */
    removed: integer('removed', { mode: 'boolean' }).notNull().default(false),
    ...timestamps
  },
  (t) => [index('map_zones_map_idx').on(t.mapId), index('map_zones_campaign_idx').on(t.campaignId), index('map_zones_base_idx').on(t.baseId)]
)

/* ---------------------------- World content ---------------------------- */

export const wikiPages = sqliteTable(
  'wiki_pages',
  {
    id: text('id').primaryKey(),
    worldId: text('world_id')
      .notNull()
      .references(() => worlds.id, { onDelete: 'cascade' }),
    type: text('type').$type<WikiType>().notNull(),
    title: text('title').notNull(),
    parentId: text('parent_id'),
    content: text('content', { mode: 'json' }).$type<RichDoc>(),
    data: text('data', { mode: 'json' }).$type<WikiData>().notNull(),
    tags: text('tags', { mode: 'json' }).$type<string[]>().notNull(),
    ...timestamps
  },
  (t) => [index('wiki_pages_world_idx').on(t.worldId), index('wiki_pages_parent_idx').on(t.parentId)]
)

export const creatures = sqliteTable(
  'creatures',
  {
    id: text('id').primaryKey(),
    worldId: text('world_id')
      .notNull()
      .references(() => worlds.id, { onDelete: 'cascade' }),
    kind: text('kind').$type<CreatureKind>().notNull(),
    name: text('name').notNull(),
    source: text('source').notNull().default(''),
    stats: text('stats', { mode: 'json' }).$type<StatBlock>(),
    roleplay: text('roleplay', { mode: 'json' }).$type<Roleplay>().notNull(),
    notes: text('notes', { mode: 'json' }).$type<RichDoc>(),
    tags: text('tags', { mode: 'json' }).$type<string[]>().notNull(),
    portraitPath: text('portrait_path'),
    /** Species adjustment overlay on this NPC or monster, with its level (Phase 17). */
    overlay: text('overlay', { mode: 'json' }).$type<CharacterOverlayState>(),
    ...timestamps
  },
  (t) => [index('creatures_world_idx').on(t.worldId)]
)

/* --------------------------- Campaign content --------------------------- */

export const quests = sqliteTable(
  'quests',
  {
    id: text('id').primaryKey(),
    campaignId: text('campaign_id')
      .notNull()
      .references(() => campaigns.id, { onDelete: 'cascade' }),
    title: text('title').notNull(),
    status: text('status').$type<QuestStatus>().notNull().default('active'),
    summary: text('summary').notNull().default(''),
    giverId: text('giver_id').references(() => creatures.id, { onDelete: 'set null' }),
    stages: text('stages', { mode: 'json' }).$type<QuestStage[]>().notNull(),
    rewards: text('rewards').notNull().default(''),
    xp: integer('xp'),
    notes: text('notes', { mode: 'json' }).$type<RichDoc>(),
    /** Shown on the Player View quest board (title, status, summary, giver, stages not hidden). */
    playerVisible: integer('player_visible', { mode: 'boolean' }).notNull().default(false),
    sortOrder: integer('sort_order').notNull().default(0),
    ...timestamps
  },
  (t) => [index('quests_campaign_idx').on(t.campaignId)]
)

export const characters = sqliteTable(
  'characters',
  {
    id: text('id').primaryKey(),
    campaignId: text('campaign_id')
      .notNull()
      .references(() => campaigns.id, { onDelete: 'cascade' }),
    name: text('name').notNull(),
    player: text('player').notNull().default(''),
    species: text('species').notNull().default(''),
    classes: text('classes').notNull().default(''),
    level: integer('level').notNull().default(1),
    ac: integer('ac').notNull().default(10),
    hpMax: integer('hp_max').notNull().default(10),
    hpCurrent: integer('hp_current').notNull().default(10),
    hpTemp: integer('hp_temp').notNull().default(0),
    speed: integer('speed').notNull().default(30),
    initiativeBonus: integer('initiative_bonus').notNull().default(0),
    passivePerception: integer('passive_perception').notNull().default(10),
    passiveInsight: integer('passive_insight').notNull().default(10),
    passiveInvestigation: integer('passive_investigation').notNull().default(10),
    spellSaveDc: integer('spell_save_dc'),
    senses: text('senses').notNull().default(''),
    abilities: text('abilities', { mode: 'json' }).$type<Record<AbilityKey, number>>().notNull(),
    xp: integer('xp').notNull().default(0),
    coins: text('coins', { mode: 'json' })
      .$type<Coins>()
      .notNull()
      .default(sql`'{"pp":0,"gp":0,"ep":0,"sp":0,"cp":0}'`),
    inspiration: integer('inspiration', { mode: 'boolean' }).notNull().default(false),
    exhaustion: integer('exhaustion').notNull().default(0),
    conditions: text('conditions', { mode: 'json' }).$type<string[]>().notNull(),
    notes: text('notes', { mode: 'json' }).$type<RichDoc>(),
    portraitPath: text('portrait_path'),
    /** Spell slots, pact magic, spells and concentration (Phase 9). */
    spellcasting: text('spellcasting', { mode: 'json' })
      .$type<Spellcasting>()
      .notNull()
      .default(sql`'{"autoSlots":true,"slots":[0,0,0,0,0,0,0,0,0],"used":[0,0,0,0,0,0,0,0,0],"pact":null,"spells":[],"concentration":null}'`),
    /** Languages, saves, armor, attacks, scaling features, renown and death saves (Phase 15). */
    sheet: text('sheet', { mode: 'json' }).$type<PcSheet>().notNull().default(sql`'{}'`),
    /** Species adjustment overlay: variant, resource points, exhaustion clock, environment (Phase 17). */
    overlay: text('overlay', { mode: 'json' }).$type<CharacterOverlayState>(),
    sortOrder: integer('sort_order').notNull().default(0),
    ...timestamps
  },
  (t) => [index('characters_campaign_idx').on(t.campaignId)]
)

export const encounters = sqliteTable(
  'encounters',
  {
    id: text('id').primaryKey(),
    campaignId: text('campaign_id')
      .notNull()
      .references(() => campaigns.id, { onDelete: 'cascade' }),
    name: text('name').notNull(),
    status: text('status').$type<EncounterStatus>().notNull().default('planned'),
    rules: text('rules').$type<EncounterRules>().notNull().default('2024'),
    round: integer('round').notNull().default(0),
    turnId: text('turn_id'),
    combatants: text('combatants', { mode: 'json' }).$type<Combatant[]>().notNull(),
    notes: text('notes', { mode: 'json' }).$type<RichDoc>(),
    xpAwarded: integer('xp_awarded', { mode: 'boolean' }).notNull().default(false),
    sortOrder: integer('sort_order').notNull().default(0),
    ...timestamps
  },
  (t) => [index('encounters_campaign_idx').on(t.campaignId)]
)

export const lootItems = sqliteTable(
  'loot_items',
  {
    id: text('id').primaryKey(),
    campaignId: text('campaign_id')
      .notNull()
      .references(() => campaigns.id, { onDelete: 'cascade' }),
    name: text('name').notNull(),
    qty: integer('qty').notNull().default(1),
    valueGp: real('value_gp').notNull().default(0),
    /** Weight of one item in pounds (encumbrance). */
    weightLb: real('weight_lb').notNull().default(0),
    /** null = party stash. */
    ownerId: text('owner_id').references(() => characters.id, { onDelete: 'set null' }),
    requiresAttunement: integer('requires_attunement', { mode: 'boolean' }).notNull().default(false),
    attuned: integer('attuned', { mode: 'boolean' }).notNull().default(false),
    wikiId: text('wiki_id').references(() => wikiPages.id, { onDelete: 'set null' }),
    notes: text('notes').notNull().default(''),
    sortOrder: integer('sort_order').notNull().default(0),
    ...timestamps
  },
  (t) => [index('loot_items_campaign_idx').on(t.campaignId)]
)

export const xpAwards = sqliteTable(
  'xp_awards',
  {
    id: text('id').primaryKey(),
    campaignId: text('campaign_id')
      .notNull()
      .references(() => campaigns.id, { onDelete: 'cascade' }),
    amount: integer('amount').notNull(),
    each: integer('each').notNull(),
    reason: text('reason').notNull().default(''),
    recipientIds: text('recipient_ids', { mode: 'json' }).$type<string[]>().notNull(),
    /** Per-character amounts (3.5e awards); null = split evenly. */
    shares: text('shares', { mode: 'json' }).$type<XpShare[]>(),
    encounterId: text('encounter_id').references(() => encounters.id, { onDelete: 'set null' }),
    createdAt: integer('created_at').notNull().default(sql`(unixepoch() * 1000)`)
  },
  (t) => [index('xp_awards_campaign_idx').on(t.campaignId)]
)

/* ---------------------------- Random tables ---------------------------- */

export const randomTables = sqliteTable(
  'random_tables',
  {
    id: text('id').primaryKey(),
    worldId: text('world_id')
      .notNull()
      .references(() => worlds.id, { onDelete: 'cascade' }),
    name: text('name').notNull(),
    folder: text('folder').notNull().default(''),
    description: text('description').notNull().default(''),
    dice: text('dice').notNull().default(''),
    entries: text('entries', { mode: 'json' }).$type<TableEntry[]>().notNull(),
    ...timestamps
  },
  (t) => [index('random_tables_world_idx').on(t.worldId)]
)

/* -------------------------------- Links -------------------------------- */

/**
 * `[[wiki links]]` found in an entity's rich text, rebuilt whenever it saves. Powers the
 * "Linked from" backlinks panel. `campaign_id` is the scope of the *source* entity
 * (null for world content) so other campaigns' quests don't show up as backlinks.
 */
export const entityLinks = sqliteTable(
  'entity_links',
  {
    fromKind: text('from_kind').$type<EntityKind>().notNull(),
    fromId: text('from_id').notNull(),
    toKind: text('to_kind').$type<EntityKind>().notNull(),
    toId: text('to_id').notNull(),
    campaignId: text('campaign_id').references(() => campaigns.id, { onDelete: 'cascade' })
  },
  (t) => [
    primaryKey({ columns: [t.fromKind, t.fromId, t.toKind, t.toId] }),
    index('entity_links_to_idx').on(t.toKind, t.toId)
  ]
)

/* ------------------------------ Phase 4 ------------------------------ */

/** Campaign state of a map: fog of war and the party token (one row per campaign and map). */
export const mapStates = sqliteTable(
  'map_states',
  {
    campaignId: text('campaign_id')
      .notNull()
      .references(() => campaigns.id, { onDelete: 'cascade' }),
    mapId: text('map_id')
      .notNull()
      .references(() => maps.id, { onDelete: 'cascade' }),
    fogEnabled: integer('fog_enabled', { mode: 'boolean' }).notNull().default(false),
    fog: text('fog', { mode: 'json' }).$type<FogShape[]>().notNull().default(sql`'[]'`),
    partyX: real('party_x'),
    partyY: real('party_y'),
    /** Phase 26: door id → open, for doors this campaign changed. */
    doors: text('doors', { mode: 'json' }).$type<Record<string, boolean>>().notNull().default(sql`'{}'`),
    /** Phase 26: light id → on, for lights this campaign changed. */
    lights: text('lights', { mode: 'json' }).$type<Record<string, boolean>>().notNull().default(sql`'{}'`),
    updatedAt: integer('updated_at').notNull().default(sql`(unixepoch() * 1000)`)
  },
  (t) => [primaryKey({ columns: [t.campaignId, t.mapId] })]
)

/** Pictures and texts to show the players. `campaign_id` null = shared by the world (like pins). */
export const handouts = sqliteTable(
  'handouts',
  {
    id: text('id').primaryKey(),
    worldId: text('world_id')
      .notNull()
      .references(() => worlds.id, { onDelete: 'cascade' }),
    campaignId: text('campaign_id').references(() => campaigns.id, { onDelete: 'cascade' }),
    title: text('title').notNull(),
    kind: text('kind').$type<HandoutKind>().notNull().default('image'),
    imagePath: text('image_path'),
    text: text('text').notNull().default(''),
    notes: text('notes').notNull().default(''),
    /** Wiki page, NPC or World History entry the handout was made from ("Show to players"); null otherwise. */
    entityKind: text('entity_kind').$type<HandoutSourceKind>(),
    entityId: text('entity_id'),
    sortOrder: integer('sort_order').notNull().default(0),
    ...timestamps
  },
  (t) => [index('handouts_world_idx').on(t.worldId), index('handouts_campaign_idx').on(t.campaignId)]
)

export const calendarEvents = sqliteTable(
  'calendar_events',
  {
    id: text('id').primaryKey(),
    campaignId: text('campaign_id')
      .notNull()
      .references(() => campaigns.id, { onDelete: 'cascade' }),
    title: text('title').notNull(),
    day: integer('day').notNull(),
    yearly: integer('yearly', { mode: 'boolean' }).notNull().default(false),
    notes: text('notes').notNull().default(''),
    ...timestamps
  },
  (t) => [index('calendar_events_campaign_idx').on(t.campaignId, t.day)]
)

export const sessions = sqliteTable(
  'sessions',
  {
    id: text('id').primaryKey(),
    campaignId: text('campaign_id')
      .notNull()
      .references(() => campaigns.id, { onDelete: 'cascade' }),
    number: integer('number').notNull(),
    title: text('title').notNull().default(''),
    status: text('status').$type<SessionStatus>().notNull().default('planned'),
    playedOn: text('played_on').notNull().default(''),
    prep: text('prep', { mode: 'json' }).$type<RichDoc>(),
    recap: text('recap', { mode: 'json' }).$type<RichDoc>(),
    startedAt: integer('started_at'),
    endedAt: integer('ended_at'),
    gameStart: integer('game_start'),
    gameEnd: integer('game_end'),
    ...timestamps
  },
  (t) => [index('sessions_campaign_idx').on(t.campaignId)]
)

export const sessionLog = sqliteTable(
  'session_log',
  {
    id: text('id').primaryKey(),
    sessionId: text('session_id')
      .notNull()
      .references(() => sessions.id, { onDelete: 'cascade' }),
    campaignId: text('campaign_id')
      .notNull()
      .references(() => campaigns.id, { onDelete: 'cascade' }),
    at: integer('at').notNull(),
    gameTime: integer('game_time'),
    kind: text('kind').$type<LogKind>().notNull().default('note'),
    text: text('text').notNull()
  },
  (t) => [index('session_log_session_idx').on(t.sessionId, t.at)]
)

/* ------------------------------ Phase 5 ------------------------------ */

/** Campaign state of a shop (a `shop` wiki page): stock sold, prices, restocking, items bought from the party. */
export const shopStates = sqliteTable(
  'shop_states',
  {
    campaignId: text('campaign_id')
      .notNull()
      .references(() => campaigns.id, { onDelete: 'cascade' }),
    shopId: text('shop_id')
      .notNull()
      .references(() => wikiPages.id, { onDelete: 'cascade' }),
    attitudePct: integer('attitude_pct').notNull().default(100),
    buyPct: integer('buy_pct').notNull().default(50),
    /** The DM set this shop's buy rate; otherwise it follows the shop selling rate rule (50 %). */
    buyPctSet: integer('buy_pct_set', { mode: 'boolean' }).notNull().default(false),
    restockDays: integer('restock_days').notNull().default(0),
    lastRestock: integer('last_restock'),
    sold: text('sold', { mode: 'json' }).$type<Record<string, number>>().notNull().default(sql`'{}'`),
    extra: text('extra', { mode: 'json' }).$type<ShopItem[]>().notNull().default(sql`'[]'`),
    updatedAt: integer('updated_at').notNull().default(sql`(unixepoch() * 1000)`)
  },
  (t) => [primaryKey({ columns: [t.campaignId, t.shopId] })]
)

/** Purchases and sales at shops, newest last; undo marks a row undone. */
export const shopTransactions = sqliteTable(
  'shop_transactions',
  {
    id: text('id').primaryKey(),
    campaignId: text('campaign_id')
      .notNull()
      .references(() => campaigns.id, { onDelete: 'cascade' }),
    shopId: text('shop_id')
      .notNull()
      .references(() => wikiPages.id, { onDelete: 'cascade' }),
    kind: text('kind').$type<TradeKind>().notNull(),
    itemId: text('item_id'),
    itemName: text('item_name').notNull(),
    qty: integer('qty').notNull(),
    totalCp: integer('total_cp').notNull(),
    characterId: text('character_id').references(() => characters.id, { onDelete: 'set null' }),
    coins: text('coins', { mode: 'json' }).$type<Coins>().notNull(),
    lootItemId: text('loot_item_id'),
    lootSnapshot: text('loot_snapshot', { mode: 'json' }).$type<LootItemRecord | null>(),
    gameTime: integer('game_time'),
    undone: integer('undone', { mode: 'boolean' }).notNull().default(false),
    createdAt: integer('created_at').notNull().default(sql`(unixepoch() * 1000)`)
  },
  (t) => [index('shop_transactions_shop_idx').on(t.campaignId, t.shopId)]
)

/** NPC & monster tracker tokens: a position on a map plus a routine (campaign content). */
export const trackers = sqliteTable(
  'trackers',
  {
    id: text('id').primaryKey(),
    campaignId: text('campaign_id')
      .notNull()
      .references(() => campaigns.id, { onDelete: 'cascade' }),
    mapId: text('map_id')
      .notNull()
      .references(() => maps.id, { onDelete: 'cascade' }),
    creatureId: text('creature_id').references(() => creatures.id, { onDelete: 'set null' }),
    name: text('name').notNull(),
    playerLabel: text('player_label').notNull().default(''),
    color: text('color').notNull().default('#ef4444'),
    x: real('x').notNull(),
    y: real('y').notNull(),
    playerVisible: integer('player_visible', { mode: 'boolean' }).notNull().default(false),
    mode: text('mode').$type<TrackerMode>().notNull().default('idle'),
    speed: real('speed').notNull().default(264),
    progress: real('progress').notNull().default(0),
    routine: text('routine', { mode: 'json' }).$type<TrackerRoutine>().notNull(),
    notes: text('notes').notNull().default(''),
    sortOrder: integer('sort_order').notNull().default(0),
    createdAt: integer('created_at').notNull().default(sql`(unixepoch() * 1000)`),
    updatedAt: integer('updated_at').notNull().default(sql`(unixepoch() * 1000)`)
  },
  (t) => [index('trackers_campaign_map_idx').on(t.campaignId, t.mapId)]
)

/** Multi-step plans with deadlines on the in-game calendar (campaign content). */
export const operations = sqliteTable(
  'operations',
  {
    id: text('id').primaryKey(),
    campaignId: text('campaign_id')
      .notNull()
      .references(() => campaigns.id, { onDelete: 'cascade' }),
    name: text('name').notNull(),
    ownerKind: text('owner_kind').$type<EntityKind>(),
    ownerId: text('owner_id'),
    status: text('status').$type<OperationStatus>().notNull().default('planned'),
    steps: text('steps', { mode: 'json' }).$type<OperationStep[]>().notNull().default(sql`'[]'`),
    notes: text('notes').notNull().default(''),
    sortOrder: integer('sort_order').notNull().default(0),
    createdAt: integer('created_at').notNull().default(sql`(unixepoch() * 1000)`),
    updatedAt: integer('updated_at').notNull().default(sql`(unixepoch() * 1000)`)
  },
  (t) => [index('operations_campaign_idx').on(t.campaignId)]
)

/**
 * Campaign state as it was at an in-game time, recorded each time the clock moves forward
 * (label = the time being left). Used to view the past and to revert (campaign content).
 */
export const campaignCheckpoints = sqliteTable(
  'campaign_checkpoints',
  {
    id: text('id').primaryKey(),
    campaignId: text('campaign_id')
      .notNull()
      .references(() => campaigns.id, { onDelete: 'cascade' }),
    gameTime: integer('game_time').notNull(),
    /** SHA-1 of the uncompressed snapshot JSON (skips identical consecutive checkpoints). */
    hash: text('hash').notNull(),
    /** Deflated JSON `CampaignSnapshot`. */
    data: blob('data', { mode: 'buffer' }).notNull(),
    size: integer('size').notNull(),
    createdAt: integer('created_at').notNull().default(sql`(unixepoch() * 1000)`)
  },
  (t) => [uniqueIndex('campaign_checkpoints_time_idx').on(t.campaignId, t.gameTime)]
)

/** Named campaign states the DM saved (e.g. before a revert) and can restore later. */
export const campaignSaves = sqliteTable(
  'campaign_saves',
  {
    id: text('id').primaryKey(),
    campaignId: text('campaign_id')
      .notNull()
      .references(() => campaigns.id, { onDelete: 'cascade' }),
    name: text('name').notNull(),
    /** 'manual' = saved by the DM; 'auto' = autosave (end of session, before a revert or import), pruned. */
    kind: text('kind').$type<SaveKind>().notNull().default('manual'),
    gameTime: integer('game_time'),
    data: blob('data', { mode: 'buffer' }).notNull(),
    size: integer('size').notNull(),
    createdAt: integer('created_at').notNull().default(sql`(unixepoch() * 1000)`)
  },
  (t) => [index('campaign_saves_campaign_idx').on(t.campaignId)]
)

/**
 * What the party knows (campaign content): world wiki pages and NPCs the DM marked as known,
 * with a player-facing note. Shown on the Player View quest board.
 */
export const partyKnowledge = sqliteTable(
  'party_knowledge',
  {
    id: text('id').primaryKey(),
    campaignId: text('campaign_id')
      .notNull()
      .references(() => campaigns.id, { onDelete: 'cascade' }),
    entityKind: text('entity_kind').$type<KnowledgeKind>().notNull(),
    entityId: text('entity_id').notNull(),
    /** What the players know about it (never the DM's notes). */
    note: text('note').notNull().default(''),
    /** In-game time it was discovered. */
    discoveredAt: integer('discovered_at'),
    sortOrder: integer('sort_order').notNull().default(0),
    ...timestamps
  },
  (t) => [uniqueIndex('party_knowledge_entity_idx').on(t.campaignId, t.entityKind, t.entityId)]
)

/* ------------------------------ Phase 14 ------------------------------ */

/**
 * Lore reactions: a wiki page, NPC/monster or quest reacting to a character, an item, a kind of
 * magic or a trait. `campaign_id` null = world content (like pins); set for reactions to one
 * campaign's character and for those of a quest.
 */
export const loreReactions = sqliteTable(
  'lore_reactions',
  {
    id: text('id').primaryKey(),
    worldId: text('world_id')
      .notNull()
      .references(() => worlds.id, { onDelete: 'cascade' }),
    campaignId: text('campaign_id').references(() => campaigns.id, { onDelete: 'cascade' }),
    sourceKind: text('source_kind').$type<ReactionSourceKind>().notNull(),
    sourceId: text('source_id').notNull(),
    trigger: text('trigger_kind').$type<ReactionTrigger>().notNull(),
    targetRef: text('target_ref'),
    target: text('target').notNull().default(''),
    attitude: text('attitude').$type<Attitude>().notNull().default('other'),
    reaction: text('reaction').notNull().default(''),
    check: text('check_text').notNull().default(''),
    muted: integer('muted', { mode: 'boolean' }).notNull().default(false),
    sortOrder: integer('sort_order').notNull().default(0),
    ...timestamps
  },
  (t) => [
    index('lore_reactions_source_idx').on(t.sourceKind, t.sourceId),
    index('lore_reactions_campaign_idx').on(t.campaignId),
    index('lore_reactions_target_idx').on(t.targetRef)
  ]
)

/** Reactions that came up in play (the DM's Lore inbox). Campaign content, kept like the session log. */
export const loreAlerts = sqliteTable(
  'lore_alerts',
  {
    id: text('id').primaryKey(),
    campaignId: text('campaign_id')
      .notNull()
      .references(() => campaigns.id, { onDelete: 'cascade' }),
    reactionId: text('reaction_id')
      .notNull()
      .references(() => loreReactions.id, { onDelete: 'cascade' }),
    characterId: text('character_id'),
    context: text('context').$type<LoreContext>().notNull(),
    detail: text('detail').notNull().default(''),
    sessionId: text('session_id'),
    gameTime: integer('game_time'),
    dismissed: integer('dismissed', { mode: 'boolean' }).notNull().default(false),
    createdAt: integer('created_at').notNull().default(sql`(unixepoch() * 1000)`)
  },
  (t) => [index('lore_alerts_campaign_idx').on(t.campaignId, t.createdAt)]
)

/** World content: the setting's house rules (Phase 15). Campaigns can switch single rules off. */
export const houseRules = sqliteTable(
  'house_rules',
  {
    id: text('id').primaryKey(),
    worldId: text('world_id')
      .notNull()
      .references(() => worlds.id, { onDelete: 'cascade' }),
    kind: text('kind').$type<HouseRuleKind>().notNull(),
    title: text('title').notNull(),
    text: text('text').notNull().default(''),
    params: text('params', { mode: 'json' }).$type<HouseRuleParams>().notNull(),
    editions: text('editions', { mode: 'json' }).$type<GameRules[]>().notNull().default(sql`'[]'`),
    enabled: integer('enabled', { mode: 'boolean' }).notNull().default(true),
    sortOrder: integer('sort_order').notNull().default(0),
    ...timestamps
  },
  (t) => [index('house_rules_world_idx').on(t.worldId)]
)

/** World content: species adjustment overlays imported from `.overlay.json` packs (Phase 17). */
export const speciesOverlays = sqliteTable(
  'species_overlays',
  {
    id: text('id').primaryKey(),
    worldId: text('world_id')
      .notNull()
      .references(() => worlds.id, { onDelete: 'cascade' }),
    /** The definition's own id, which characters refer to. */
    key: text('key').notNull(),
    name: text('name').notNull(),
    definition: text('definition', { mode: 'json' }).$type<SpeciesOverlayDefinition>().notNull(),
    ...timestamps
  },
  (t) => [uniqueIndex('species_overlays_key_idx').on(t.worldId, t.key)]
)

/** Campaign content: successful searches and what they gathered (Phase 18). Earlier finds raise the DC. */
export const gatheringFinds = sqliteTable(
  'gathering_finds',
  {
    id: text('id').primaryKey(),
    campaignId: text('campaign_id')
      .notNull()
      .references(() => campaigns.id, { onDelete: 'cascade' }),
    mapId: text('map_id').references(() => maps.id, { onDelete: 'cascade' }),
    /** A world or campaign zone; no foreign key, so finds outlive a redrawn zone. */
    zoneId: text('zone_id'),
    areaKey: text('area_key').notNull(),
    resource: text('resource').notNull(),
    tier: text('tier').notNull(),
    profession: text('profession').notNull().default(''),
    characterId: text('character_id').references(() => characters.id, { onDelete: 'set null' }),
    units: integer('units').notNull().default(0),
    minutes: integer('minutes').notNull().default(0),
    gains: text('gains', { mode: 'json' }).$type<ProfessionGain[]>().notNull(),
    lootId: text('loot_id'),
    lootQty: integer('loot_qty').notNull().default(0),
    foundAt: integer('found_at').notNull(),
    note: text('note').notNull().default(''),
    ...timestamps
  },
  (t) => [index('gathering_finds_campaign_idx').on(t.campaignId, t.mapId)]
)

/** Campaign content: crafting projects worked in blocks on the clock, and items taken apart (Phase 20). */
export const craftingProjects = sqliteTable(
  'crafting_projects',
  {
    id: text('id').primaryKey(),
    campaignId: text('campaign_id')
      .notNull()
      .references(() => campaigns.id, { onDelete: 'cascade' }),
    kind: text('kind').$type<CraftKind>().notNull().default('craft'),
    recipeId: text('recipe_id').references(() => wikiPages.id, { onDelete: 'set null' }),
    name: text('name').notNull(),
    profession: text('profession').notNull().default(''),
    characterId: text('character_id').references(() => characters.id, { onDelete: 'set null' }),
    tier: text('tier').notNull().default(''),
    complexity: text('complexity').notNull().default(''),
    dc: integer('dc').notNull().default(0),
    blocksTotal: integer('blocks_total').notNull().default(1),
    blocksDone: integer('blocks_done').notNull().default(0),
    crew: integer('crew').notNull().default(1),
    materials: text('materials', { mode: 'json' }).$type<CraftMaterial[]>().notNull(),
    resultName: text('result_name').notNull().default(''),
    resultQty: integer('result_qty').notNull().default(1),
    carry: integer('carry', { mode: 'boolean' }).notNull().default(true),
    status: text('status').$type<CraftStatus>().notNull().default('active'),
    check: text('check_roll', { mode: 'json' }).$type<CraftCheck | null>(),
    outputs: text('outputs', { mode: 'json' }).$type<CraftOutput[]>().notNull(),
    gains: text('gains', { mode: 'json' }).$type<ProfessionGain[]>().notNull(),
    salvagePct: integer('salvage_pct'),
    startedAt: integer('started_at').notNull(),
    finishedAt: integer('finished_at'),
    note: text('note').notNull().default(''),
    ...timestamps
  },
  (t) => [index('crafting_projects_campaign_idx').on(t.campaignId, t.status)]
)

/** World content: World History, the dated events, eras and yearly holidays every campaign shares (Phase 19). */
export const worldEvents = sqliteTable(
  'world_events',
  {
    id: text('id').primaryKey(),
    worldId: text('world_id')
      .notNull()
      .references(() => worlds.id, { onDelete: 'cascade' }),
    kind: text('kind').$type<HistoryKind>().notNull().default('event'),
    title: text('title').notNull(),
    precision: text('precision').$type<HistoryPrecision>().notNull().default('year'),
    year: integer('year'),
    month: integer('month'),
    day: integer('day'),
    endYear: integer('end_year'),
    /** The era an event is dated to when its year is unknown; no foreign key (cleared on delete). */
    eraId: text('era_id'),
    content: text('content', { mode: 'json' }).$type<RichDoc>(),
    sortOrder: integer('sort_order').notNull().default(0),
    ...timestamps
  },
  (t) => [index('world_events_world_idx').on(t.worldId, t.year)]
)
