-- Worlds: a world database holds the shared setting (maps, later wiki/NPCs) and any
-- number of campaigns. Upgrades Phase 1 databases: the single existing campaign row
-- becomes both the world and the first campaign in it.
-- Hand-written (data migration); the 0001 snapshot matches schema.ts.
CREATE TABLE `worlds` (
	`id` text PRIMARY KEY NOT NULL,
	`name` text NOT NULL,
	`description` text DEFAULT '' NOT NULL,
	`created_at` integer DEFAULT (unixepoch() * 1000) NOT NULL,
	`updated_at` integer DEFAULT (unixepoch() * 1000) NOT NULL
);
--> statement-breakpoint
INSERT INTO `worlds` (`id`, `name`, `description`, `created_at`, `updated_at`)
	SELECT `id`, `name`, `description`, `created_at`, `updated_at` FROM `campaigns` ORDER BY `created_at` LIMIT 1;
--> statement-breakpoint
CREATE TABLE `__new_campaigns` (
	`id` text PRIMARY KEY NOT NULL,
	`world_id` text NOT NULL,
	`name` text NOT NULL,
	`description` text DEFAULT '' NOT NULL,
	`last_opened_at` integer,
	`created_at` integer DEFAULT (unixepoch() * 1000) NOT NULL,
	`updated_at` integer DEFAULT (unixepoch() * 1000) NOT NULL,
	FOREIGN KEY (`world_id`) REFERENCES `worlds`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
INSERT INTO `__new_campaigns` (`id`, `world_id`, `name`, `description`, `last_opened_at`, `created_at`, `updated_at`)
	SELECT `id`, (SELECT `id` FROM `worlds` LIMIT 1), `name`, `description`, NULL, `created_at`, `updated_at` FROM `campaigns`;
--> statement-breakpoint
DROP TABLE `campaigns`;
--> statement-breakpoint
ALTER TABLE `__new_campaigns` RENAME TO `campaigns`;
--> statement-breakpoint
CREATE INDEX `campaigns_world_idx` ON `campaigns` (`world_id`);
--> statement-breakpoint
CREATE TABLE `__new_maps` (
	`id` text PRIMARY KEY NOT NULL,
	`world_id` text NOT NULL,
	`parent_map_id` text,
	`name` text NOT NULL,
	`kind` text NOT NULL,
	`image_path` text NOT NULL,
	`width` integer NOT NULL,
	`height` integer NOT NULL,
	`grid_type` text DEFAULT 'square' NOT NULL,
	`grid_visible` integer DEFAULT true NOT NULL,
	`grid_size` real DEFAULT 70 NOT NULL,
	`grid_offset_x` real DEFAULT 0 NOT NULL,
	`grid_offset_y` real DEFAULT 0 NOT NULL,
	`grid_color` text DEFAULT '#ffffff' NOT NULL,
	`grid_opacity` real DEFAULT 0.25 NOT NULL,
	`distance_per_cell` real DEFAULT 5 NOT NULL,
	`distance_unit` text DEFAULT 'ft' NOT NULL,
	`vtt` text,
	`sort_order` integer DEFAULT 0 NOT NULL,
	`created_at` integer DEFAULT (unixepoch() * 1000) NOT NULL,
	`updated_at` integer DEFAULT (unixepoch() * 1000) NOT NULL,
	FOREIGN KEY (`world_id`) REFERENCES `worlds`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
INSERT INTO `__new_maps` (`id`, `world_id`, `parent_map_id`, `name`, `kind`, `image_path`, `width`, `height`, `grid_type`, `grid_visible`, `grid_size`, `grid_offset_x`, `grid_offset_y`, `grid_color`, `grid_opacity`, `distance_per_cell`, `distance_unit`, `vtt`, `sort_order`, `created_at`, `updated_at`)
	SELECT `id`, (SELECT `id` FROM `worlds` LIMIT 1), `parent_map_id`, `name`, `kind`, `image_path`, `width`, `height`, `grid_type`, `grid_visible`, `grid_size`, `grid_offset_x`, `grid_offset_y`, `grid_color`, `grid_opacity`, `distance_per_cell`, `distance_unit`, `vtt`, `sort_order`, `created_at`, `updated_at` FROM `maps`;
--> statement-breakpoint
DROP TABLE `maps`;
--> statement-breakpoint
ALTER TABLE `__new_maps` RENAME TO `maps`;
--> statement-breakpoint
CREATE INDEX `maps_world_idx` ON `maps` (`world_id`);
--> statement-breakpoint
CREATE INDEX `maps_parent_idx` ON `maps` (`parent_map_id`);
--> statement-breakpoint
ALTER TABLE `map_pins` ADD `campaign_id` text REFERENCES campaigns(id) ON DELETE cascade;
--> statement-breakpoint
CREATE INDEX `map_pins_campaign_idx` ON `map_pins` (`campaign_id`);
--> statement-breakpoint
ALTER TABLE `map_zones` ADD `campaign_id` text REFERENCES campaigns(id) ON DELETE cascade;
--> statement-breakpoint
CREATE INDEX `map_zones_campaign_idx` ON `map_zones` (`campaign_id`);
