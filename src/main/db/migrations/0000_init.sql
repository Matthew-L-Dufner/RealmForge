CREATE TABLE `campaigns` (
	`id` text PRIMARY KEY NOT NULL,
	`name` text NOT NULL,
	`description` text DEFAULT '' NOT NULL,
	`created_at` integer DEFAULT (unixepoch() * 1000) NOT NULL,
	`updated_at` integer DEFAULT (unixepoch() * 1000) NOT NULL
);
--> statement-breakpoint
CREATE TABLE `map_pins` (
	`id` text PRIMARY KEY NOT NULL,
	`map_id` text NOT NULL,
	`x` real NOT NULL,
	`y` real NOT NULL,
	`category` text DEFAULT 'location' NOT NULL,
	`title` text DEFAULT '' NOT NULL,
	`description` text DEFAULT '' NOT NULL,
	`player_visible` integer DEFAULT false NOT NULL,
	`linked_map_id` text,
	`created_at` integer DEFAULT (unixepoch() * 1000) NOT NULL,
	`updated_at` integer DEFAULT (unixepoch() * 1000) NOT NULL,
	FOREIGN KEY (`map_id`) REFERENCES `maps`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`linked_map_id`) REFERENCES `maps`(`id`) ON UPDATE no action ON DELETE set null
);
--> statement-breakpoint
CREATE INDEX `map_pins_map_idx` ON `map_pins` (`map_id`);--> statement-breakpoint
CREATE TABLE `map_zones` (
	`id` text PRIMARY KEY NOT NULL,
	`map_id` text NOT NULL,
	`name` text DEFAULT '' NOT NULL,
	`points` text NOT NULL,
	`color` text DEFAULT '#f59e0b' NOT NULL,
	`player_visible` integer DEFAULT false NOT NULL,
	`random_table_id` text,
	`notes` text DEFAULT '' NOT NULL,
	`created_at` integer DEFAULT (unixepoch() * 1000) NOT NULL,
	`updated_at` integer DEFAULT (unixepoch() * 1000) NOT NULL,
	FOREIGN KEY (`map_id`) REFERENCES `maps`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `map_zones_map_idx` ON `map_zones` (`map_id`);--> statement-breakpoint
CREATE TABLE `maps` (
	`id` text PRIMARY KEY NOT NULL,
	`campaign_id` text NOT NULL,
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
	FOREIGN KEY (`campaign_id`) REFERENCES `campaigns`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `maps_campaign_idx` ON `maps` (`campaign_id`);--> statement-breakpoint
CREATE INDEX `maps_parent_idx` ON `maps` (`parent_map_id`);