CREATE TABLE `encounters` (
	`id` text PRIMARY KEY NOT NULL,
	`campaign_id` text NOT NULL,
	`name` text NOT NULL,
	`status` text DEFAULT 'planned' NOT NULL,
	`rules` text DEFAULT '2024' NOT NULL,
	`round` integer DEFAULT 0 NOT NULL,
	`turn_id` text,
	`combatants` text NOT NULL,
	`notes` text,
	`xp_awarded` integer DEFAULT false NOT NULL,
	`sort_order` integer DEFAULT 0 NOT NULL,
	`created_at` integer DEFAULT (unixepoch() * 1000) NOT NULL,
	`updated_at` integer DEFAULT (unixepoch() * 1000) NOT NULL,
	FOREIGN KEY (`campaign_id`) REFERENCES `campaigns`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `encounters_campaign_idx` ON `encounters` (`campaign_id`);--> statement-breakpoint
CREATE TABLE `loot_items` (
	`id` text PRIMARY KEY NOT NULL,
	`campaign_id` text NOT NULL,
	`name` text NOT NULL,
	`qty` integer DEFAULT 1 NOT NULL,
	`value_gp` real DEFAULT 0 NOT NULL,
	`owner_id` text,
	`requires_attunement` integer DEFAULT false NOT NULL,
	`attuned` integer DEFAULT false NOT NULL,
	`wiki_id` text,
	`notes` text DEFAULT '' NOT NULL,
	`sort_order` integer DEFAULT 0 NOT NULL,
	`created_at` integer DEFAULT (unixepoch() * 1000) NOT NULL,
	`updated_at` integer DEFAULT (unixepoch() * 1000) NOT NULL,
	FOREIGN KEY (`campaign_id`) REFERENCES `campaigns`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`owner_id`) REFERENCES `characters`(`id`) ON UPDATE no action ON DELETE set null,
	FOREIGN KEY (`wiki_id`) REFERENCES `wiki_pages`(`id`) ON UPDATE no action ON DELETE set null
);
--> statement-breakpoint
CREATE INDEX `loot_items_campaign_idx` ON `loot_items` (`campaign_id`);--> statement-breakpoint
CREATE TABLE `random_tables` (
	`id` text PRIMARY KEY NOT NULL,
	`world_id` text NOT NULL,
	`name` text NOT NULL,
	`folder` text DEFAULT '' NOT NULL,
	`description` text DEFAULT '' NOT NULL,
	`dice` text DEFAULT '' NOT NULL,
	`entries` text NOT NULL,
	`created_at` integer DEFAULT (unixepoch() * 1000) NOT NULL,
	`updated_at` integer DEFAULT (unixepoch() * 1000) NOT NULL,
	FOREIGN KEY (`world_id`) REFERENCES `worlds`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `random_tables_world_idx` ON `random_tables` (`world_id`);--> statement-breakpoint
CREATE TABLE `xp_awards` (
	`id` text PRIMARY KEY NOT NULL,
	`campaign_id` text NOT NULL,
	`amount` integer NOT NULL,
	`each` integer NOT NULL,
	`reason` text DEFAULT '' NOT NULL,
	`recipient_ids` text NOT NULL,
	`encounter_id` text,
	`created_at` integer DEFAULT (unixepoch() * 1000) NOT NULL,
	FOREIGN KEY (`campaign_id`) REFERENCES `campaigns`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`encounter_id`) REFERENCES `encounters`(`id`) ON UPDATE no action ON DELETE set null
);
--> statement-breakpoint
CREATE INDEX `xp_awards_campaign_idx` ON `xp_awards` (`campaign_id`);--> statement-breakpoint
ALTER TABLE `campaigns` ADD `xp_mode` text DEFAULT 'xp' NOT NULL;--> statement-breakpoint
ALTER TABLE `campaigns` ADD `stash_coins` text DEFAULT '{"pp":0,"gp":0,"ep":0,"sp":0,"cp":0}' NOT NULL;--> statement-breakpoint
ALTER TABLE `characters` ADD `xp` integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE `characters` ADD `coins` text DEFAULT '{"pp":0,"gp":0,"ep":0,"sp":0,"cp":0}' NOT NULL;