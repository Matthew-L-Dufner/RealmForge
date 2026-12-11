CREATE TABLE `shop_states` (
	`campaign_id` text NOT NULL,
	`shop_id` text NOT NULL,
	`attitude_pct` integer DEFAULT 100 NOT NULL,
	`buy_pct` integer DEFAULT 50 NOT NULL,
	`restock_days` integer DEFAULT 0 NOT NULL,
	`last_restock` integer,
	`sold` text DEFAULT '{}' NOT NULL,
	`extra` text DEFAULT '[]' NOT NULL,
	`updated_at` integer DEFAULT (unixepoch() * 1000) NOT NULL,
	PRIMARY KEY(`campaign_id`, `shop_id`),
	FOREIGN KEY (`campaign_id`) REFERENCES `campaigns`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`shop_id`) REFERENCES `wiki_pages`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE TABLE `shop_transactions` (
	`id` text PRIMARY KEY NOT NULL,
	`campaign_id` text NOT NULL,
	`shop_id` text NOT NULL,
	`kind` text NOT NULL,
	`item_id` text,
	`item_name` text NOT NULL,
	`qty` integer NOT NULL,
	`total_cp` integer NOT NULL,
	`character_id` text,
	`coins` text NOT NULL,
	`loot_item_id` text,
	`loot_snapshot` text,
	`game_time` integer,
	`undone` integer DEFAULT false NOT NULL,
	`created_at` integer DEFAULT (unixepoch() * 1000) NOT NULL,
	FOREIGN KEY (`campaign_id`) REFERENCES `campaigns`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`shop_id`) REFERENCES `wiki_pages`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`character_id`) REFERENCES `characters`(`id`) ON UPDATE no action ON DELETE set null
);
--> statement-breakpoint
CREATE INDEX `shop_transactions_shop_idx` ON `shop_transactions` (`campaign_id`,`shop_id`);