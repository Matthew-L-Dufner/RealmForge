ALTER TABLE `map_states` ADD `doors` text DEFAULT '{}' NOT NULL;--> statement-breakpoint
ALTER TABLE `map_states` ADD `lights` text DEFAULT '{}' NOT NULL;--> statement-breakpoint
ALTER TABLE `maps` ADD `lighting` text;--> statement-breakpoint
ALTER TABLE `maps` ADD `walls_block_sight` integer DEFAULT true NOT NULL;