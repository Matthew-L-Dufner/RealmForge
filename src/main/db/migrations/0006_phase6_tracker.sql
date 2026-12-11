CREATE TABLE `operations` (
	`id` text PRIMARY KEY NOT NULL,
	`campaign_id` text NOT NULL,
	`name` text NOT NULL,
	`owner_kind` text,
	`owner_id` text,
	`status` text DEFAULT 'planned' NOT NULL,
	`steps` text DEFAULT '[]' NOT NULL,
	`notes` text DEFAULT '' NOT NULL,
	`sort_order` integer DEFAULT 0 NOT NULL,
	`created_at` integer DEFAULT (unixepoch() * 1000) NOT NULL,
	`updated_at` integer DEFAULT (unixepoch() * 1000) NOT NULL,
	FOREIGN KEY (`campaign_id`) REFERENCES `campaigns`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `operations_campaign_idx` ON `operations` (`campaign_id`);--> statement-breakpoint
CREATE TABLE `trackers` (
	`id` text PRIMARY KEY NOT NULL,
	`campaign_id` text NOT NULL,
	`map_id` text NOT NULL,
	`creature_id` text,
	`name` text NOT NULL,
	`player_label` text DEFAULT '' NOT NULL,
	`color` text DEFAULT '#ef4444' NOT NULL,
	`x` real NOT NULL,
	`y` real NOT NULL,
	`player_visible` integer DEFAULT false NOT NULL,
	`mode` text DEFAULT 'idle' NOT NULL,
	`speed` real DEFAULT 264 NOT NULL,
	`progress` real DEFAULT 0 NOT NULL,
	`routine` text NOT NULL,
	`notes` text DEFAULT '' NOT NULL,
	`sort_order` integer DEFAULT 0 NOT NULL,
	`created_at` integer DEFAULT (unixepoch() * 1000) NOT NULL,
	`updated_at` integer DEFAULT (unixepoch() * 1000) NOT NULL,
	FOREIGN KEY (`campaign_id`) REFERENCES `campaigns`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`map_id`) REFERENCES `maps`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`creature_id`) REFERENCES `creatures`(`id`) ON UPDATE no action ON DELETE set null
);
--> statement-breakpoint
CREATE INDEX `trackers_campaign_map_idx` ON `trackers` (`campaign_id`,`map_id`);