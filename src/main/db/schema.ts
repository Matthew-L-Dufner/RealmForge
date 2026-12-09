import { sql } from 'drizzle-orm'
import { index, integer, real, sqliteTable, text } from 'drizzle-orm/sqlite-core'
import type { GridType, PinCategory, VttData } from '../../shared/domain'

const timestamps = {
  createdAt: integer('created_at').notNull().default(sql`(unixepoch() * 1000)`),
  updatedAt: integer('updated_at').notNull().default(sql`(unixepoch() * 1000)`)
}

/** One row per world database: the shared setting that campaigns are played in. */
export const worlds = sqliteTable('worlds', {
  id: text('id').primaryKey(),
  name: text('name').notNull(),
  description: text('description').notNull().default(''),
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
    /** null = shared by every campaign in the world; otherwise visible only in that campaign. */
    campaignId: text('campaign_id').references(() => campaigns.id, { onDelete: 'cascade' }),
    ...timestamps
  },
  (t) => [index('map_pins_map_idx').on(t.mapId), index('map_pins_campaign_idx').on(t.campaignId)]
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
    /** null = shared by every campaign in the world; otherwise visible only in that campaign. */
    campaignId: text('campaign_id').references(() => campaigns.id, { onDelete: 'cascade' }),
    ...timestamps
  },
  (t) => [index('map_zones_map_idx').on(t.mapId), index('map_zones_campaign_idx').on(t.campaignId)]
)
