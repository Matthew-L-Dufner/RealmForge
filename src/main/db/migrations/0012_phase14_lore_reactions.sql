CREATE TABLE `lore_alerts` (
	`id` text PRIMARY KEY NOT NULL,
	`campaign_id` text NOT NULL,
	`reaction_id` text NOT NULL,
	`character_id` text,
	`context` text NOT NULL,
	`detail` text DEFAULT '' NOT NULL,
	`session_id` text,
	`game_time` integer,
	`dismissed` integer DEFAULT false NOT NULL,
	`created_at` integer DEFAULT (unixepoch() * 1000) NOT NULL,
	FOREIGN KEY (`campaign_id`) REFERENCES `campaigns`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`reaction_id`) REFERENCES `lore_reactions`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `lore_alerts_campaign_idx` ON `lore_alerts` (`campaign_id`,`created_at`);--> statement-breakpoint
CREATE TABLE `lore_reactions` (
	`id` text PRIMARY KEY NOT NULL,
	`world_id` text NOT NULL,
	`campaign_id` text,
	`source_kind` text NOT NULL,
	`source_id` text NOT NULL,
	`trigger_kind` text NOT NULL,
	`target_ref` text,
	`target` text DEFAULT '' NOT NULL,
	`attitude` text DEFAULT 'other' NOT NULL,
	`reaction` text DEFAULT '' NOT NULL,
	`check_text` text DEFAULT '' NOT NULL,
	`muted` integer DEFAULT false NOT NULL,
	`sort_order` integer DEFAULT 0 NOT NULL,
	`created_at` integer DEFAULT (unixepoch() * 1000) NOT NULL,
	`updated_at` integer DEFAULT (unixepoch() * 1000) NOT NULL,
	FOREIGN KEY (`world_id`) REFERENCES `worlds`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`campaign_id`) REFERENCES `campaigns`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `lore_reactions_source_idx` ON `lore_reactions` (`source_kind`,`source_id`);--> statement-breakpoint
CREATE INDEX `lore_reactions_campaign_idx` ON `lore_reactions` (`campaign_id`);--> statement-breakpoint
CREATE INDEX `lore_reactions_target_idx` ON `lore_reactions` (`target_ref`);