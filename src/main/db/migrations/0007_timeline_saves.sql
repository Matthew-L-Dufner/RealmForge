CREATE TABLE `campaign_checkpoints` (
	`id` text PRIMARY KEY NOT NULL,
	`campaign_id` text NOT NULL,
	`game_time` integer NOT NULL,
	`hash` text NOT NULL,
	`data` blob NOT NULL,
	`size` integer NOT NULL,
	`created_at` integer DEFAULT (unixepoch() * 1000) NOT NULL,
	FOREIGN KEY (`campaign_id`) REFERENCES `campaigns`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `campaign_checkpoints_time_idx` ON `campaign_checkpoints` (`campaign_id`,`game_time`);--> statement-breakpoint
CREATE TABLE `campaign_saves` (
	`id` text PRIMARY KEY NOT NULL,
	`campaign_id` text NOT NULL,
	`name` text NOT NULL,
	`game_time` integer,
	`data` blob NOT NULL,
	`size` integer NOT NULL,
	`created_at` integer DEFAULT (unixepoch() * 1000) NOT NULL,
	FOREIGN KEY (`campaign_id`) REFERENCES `campaigns`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `campaign_saves_campaign_idx` ON `campaign_saves` (`campaign_id`);--> statement-breakpoint
ALTER TABLE `campaigns` ADD `rules` text DEFAULT '5.5e' NOT NULL;