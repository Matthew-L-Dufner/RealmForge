CREATE TABLE `characters` (
	`id` text PRIMARY KEY NOT NULL,
	`campaign_id` text NOT NULL,
	`name` text NOT NULL,
	`player` text DEFAULT '' NOT NULL,
	`species` text DEFAULT '' NOT NULL,
	`classes` text DEFAULT '' NOT NULL,
	`level` integer DEFAULT 1 NOT NULL,
	`ac` integer DEFAULT 10 NOT NULL,
	`hp_max` integer DEFAULT 10 NOT NULL,
	`hp_current` integer DEFAULT 10 NOT NULL,
	`hp_temp` integer DEFAULT 0 NOT NULL,
	`speed` integer DEFAULT 30 NOT NULL,
	`initiative_bonus` integer DEFAULT 0 NOT NULL,
	`passive_perception` integer DEFAULT 10 NOT NULL,
	`passive_insight` integer DEFAULT 10 NOT NULL,
	`passive_investigation` integer DEFAULT 10 NOT NULL,
	`spell_save_dc` integer,
	`senses` text DEFAULT '' NOT NULL,
	`abilities` text NOT NULL,
	`inspiration` integer DEFAULT false NOT NULL,
	`exhaustion` integer DEFAULT 0 NOT NULL,
	`conditions` text NOT NULL,
	`notes` text,
	`portrait_path` text,
	`sort_order` integer DEFAULT 0 NOT NULL,
	`created_at` integer DEFAULT (unixepoch() * 1000) NOT NULL,
	`updated_at` integer DEFAULT (unixepoch() * 1000) NOT NULL,
	FOREIGN KEY (`campaign_id`) REFERENCES `campaigns`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `characters_campaign_idx` ON `characters` (`campaign_id`);--> statement-breakpoint
CREATE TABLE `creatures` (
	`id` text PRIMARY KEY NOT NULL,
	`world_id` text NOT NULL,
	`kind` text NOT NULL,
	`name` text NOT NULL,
	`source` text DEFAULT '' NOT NULL,
	`stats` text,
	`roleplay` text NOT NULL,
	`notes` text,
	`tags` text NOT NULL,
	`portrait_path` text,
	`created_at` integer DEFAULT (unixepoch() * 1000) NOT NULL,
	`updated_at` integer DEFAULT (unixepoch() * 1000) NOT NULL,
	FOREIGN KEY (`world_id`) REFERENCES `worlds`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `creatures_world_idx` ON `creatures` (`world_id`);--> statement-breakpoint
CREATE TABLE `entity_links` (
	`from_kind` text NOT NULL,
	`from_id` text NOT NULL,
	`to_kind` text NOT NULL,
	`to_id` text NOT NULL,
	`campaign_id` text,
	PRIMARY KEY(`from_kind`, `from_id`, `to_kind`, `to_id`),
	FOREIGN KEY (`campaign_id`) REFERENCES `campaigns`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `entity_links_to_idx` ON `entity_links` (`to_kind`,`to_id`);--> statement-breakpoint
CREATE TABLE `quests` (
	`id` text PRIMARY KEY NOT NULL,
	`campaign_id` text NOT NULL,
	`title` text NOT NULL,
	`status` text DEFAULT 'active' NOT NULL,
	`summary` text DEFAULT '' NOT NULL,
	`giver_id` text,
	`stages` text NOT NULL,
	`rewards` text DEFAULT '' NOT NULL,
	`xp` integer,
	`notes` text,
	`sort_order` integer DEFAULT 0 NOT NULL,
	`created_at` integer DEFAULT (unixepoch() * 1000) NOT NULL,
	`updated_at` integer DEFAULT (unixepoch() * 1000) NOT NULL,
	FOREIGN KEY (`campaign_id`) REFERENCES `campaigns`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`giver_id`) REFERENCES `creatures`(`id`) ON UPDATE no action ON DELETE set null
);
--> statement-breakpoint
CREATE INDEX `quests_campaign_idx` ON `quests` (`campaign_id`);--> statement-breakpoint
CREATE TABLE `wiki_pages` (
	`id` text PRIMARY KEY NOT NULL,
	`world_id` text NOT NULL,
	`type` text NOT NULL,
	`title` text NOT NULL,
	`parent_id` text,
	`content` text,
	`data` text NOT NULL,
	`tags` text NOT NULL,
	`created_at` integer DEFAULT (unixepoch() * 1000) NOT NULL,
	`updated_at` integer DEFAULT (unixepoch() * 1000) NOT NULL,
	FOREIGN KEY (`world_id`) REFERENCES `worlds`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `wiki_pages_world_idx` ON `wiki_pages` (`world_id`);--> statement-breakpoint
CREATE INDEX `wiki_pages_parent_idx` ON `wiki_pages` (`parent_id`);--> statement-breakpoint
ALTER TABLE `map_pins` ADD `entity_kind` text;--> statement-breakpoint
ALTER TABLE `map_pins` ADD `entity_id` text;--> statement-breakpoint
CREATE INDEX `map_pins_entity_idx` ON `map_pins` (`entity_kind`,`entity_id`);