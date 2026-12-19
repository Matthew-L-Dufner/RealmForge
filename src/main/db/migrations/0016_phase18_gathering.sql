CREATE TABLE `gathering_finds` (
	`id` text PRIMARY KEY NOT NULL,
	`campaign_id` text NOT NULL,
	`map_id` text,
	`zone_id` text,
	`area_key` text NOT NULL,
	`resource` text NOT NULL,
	`tier` text NOT NULL,
	`profession` text DEFAULT '' NOT NULL,
	`character_id` text,
	`units` integer DEFAULT 0 NOT NULL,
	`minutes` integer DEFAULT 0 NOT NULL,
	`gains` text NOT NULL,
	`loot_id` text,
	`loot_qty` integer DEFAULT 0 NOT NULL,
	`found_at` integer NOT NULL,
	`note` text DEFAULT '' NOT NULL,
	`created_at` integer DEFAULT (unixepoch() * 1000) NOT NULL,
	`updated_at` integer DEFAULT (unixepoch() * 1000) NOT NULL,
	FOREIGN KEY (`campaign_id`) REFERENCES `campaigns`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`map_id`) REFERENCES `maps`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`character_id`) REFERENCES `characters`(`id`) ON UPDATE no action ON DELETE set null
);
--> statement-breakpoint
CREATE INDEX `gathering_finds_campaign_idx` ON `gathering_finds` (`campaign_id`,`map_id`);--> statement-breakpoint
ALTER TABLE `map_zones` ADD `resources` text DEFAULT '[]' NOT NULL;