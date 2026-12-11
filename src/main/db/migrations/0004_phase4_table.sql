CREATE TABLE `calendar_events` (
	`id` text PRIMARY KEY NOT NULL,
	`campaign_id` text NOT NULL,
	`title` text NOT NULL,
	`day` integer NOT NULL,
	`yearly` integer DEFAULT false NOT NULL,
	`notes` text DEFAULT '' NOT NULL,
	`created_at` integer DEFAULT (unixepoch() * 1000) NOT NULL,
	`updated_at` integer DEFAULT (unixepoch() * 1000) NOT NULL,
	FOREIGN KEY (`campaign_id`) REFERENCES `campaigns`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `calendar_events_campaign_idx` ON `calendar_events` (`campaign_id`,`day`);--> statement-breakpoint
CREATE TABLE `handouts` (
	`id` text PRIMARY KEY NOT NULL,
	`world_id` text NOT NULL,
	`campaign_id` text,
	`title` text NOT NULL,
	`kind` text DEFAULT 'image' NOT NULL,
	`image_path` text,
	`text` text DEFAULT '' NOT NULL,
	`notes` text DEFAULT '' NOT NULL,
	`sort_order` integer DEFAULT 0 NOT NULL,
	`created_at` integer DEFAULT (unixepoch() * 1000) NOT NULL,
	`updated_at` integer DEFAULT (unixepoch() * 1000) NOT NULL,
	FOREIGN KEY (`world_id`) REFERENCES `worlds`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`campaign_id`) REFERENCES `campaigns`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `handouts_world_idx` ON `handouts` (`world_id`);--> statement-breakpoint
CREATE INDEX `handouts_campaign_idx` ON `handouts` (`campaign_id`);--> statement-breakpoint
CREATE TABLE `map_states` (
	`campaign_id` text NOT NULL,
	`map_id` text NOT NULL,
	`fog_enabled` integer DEFAULT false NOT NULL,
	`fog` text DEFAULT '[]' NOT NULL,
	`party_x` real,
	`party_y` real,
	`updated_at` integer DEFAULT (unixepoch() * 1000) NOT NULL,
	PRIMARY KEY(`campaign_id`, `map_id`),
	FOREIGN KEY (`campaign_id`) REFERENCES `campaigns`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`map_id`) REFERENCES `maps`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE TABLE `session_log` (
	`id` text PRIMARY KEY NOT NULL,
	`session_id` text NOT NULL,
	`campaign_id` text NOT NULL,
	`at` integer NOT NULL,
	`game_time` integer,
	`kind` text DEFAULT 'note' NOT NULL,
	`text` text NOT NULL,
	FOREIGN KEY (`session_id`) REFERENCES `sessions`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`campaign_id`) REFERENCES `campaigns`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `session_log_session_idx` ON `session_log` (`session_id`,`at`);--> statement-breakpoint
CREATE TABLE `sessions` (
	`id` text PRIMARY KEY NOT NULL,
	`campaign_id` text NOT NULL,
	`number` integer NOT NULL,
	`title` text DEFAULT '' NOT NULL,
	`status` text DEFAULT 'planned' NOT NULL,
	`played_on` text DEFAULT '' NOT NULL,
	`prep` text,
	`recap` text,
	`started_at` integer,
	`ended_at` integer,
	`game_start` integer,
	`game_end` integer,
	`created_at` integer DEFAULT (unixepoch() * 1000) NOT NULL,
	`updated_at` integer DEFAULT (unixepoch() * 1000) NOT NULL,
	FOREIGN KEY (`campaign_id`) REFERENCES `campaigns`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `sessions_campaign_idx` ON `sessions` (`campaign_id`);--> statement-breakpoint
ALTER TABLE `campaigns` ADD `calendar` text;--> statement-breakpoint
ALTER TABLE `campaigns` ADD `game_time` integer;