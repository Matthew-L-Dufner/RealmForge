CREATE TABLE `party_knowledge` (
	`id` text PRIMARY KEY NOT NULL,
	`campaign_id` text NOT NULL,
	`entity_kind` text NOT NULL,
	`entity_id` text NOT NULL,
	`note` text DEFAULT '' NOT NULL,
	`discovered_at` integer,
	`sort_order` integer DEFAULT 0 NOT NULL,
	`created_at` integer DEFAULT (unixepoch() * 1000) NOT NULL,
	`updated_at` integer DEFAULT (unixepoch() * 1000) NOT NULL,
	FOREIGN KEY (`campaign_id`) REFERENCES `campaigns`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `party_knowledge_entity_idx` ON `party_knowledge` (`campaign_id`,`entity_kind`,`entity_id`);--> statement-breakpoint
ALTER TABLE `handouts` ADD `entity_kind` text;--> statement-breakpoint
ALTER TABLE `handouts` ADD `entity_id` text;--> statement-breakpoint
ALTER TABLE `quests` ADD `player_visible` integer DEFAULT false NOT NULL;