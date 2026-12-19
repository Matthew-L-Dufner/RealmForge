CREATE TABLE `species_overlays` (
	`id` text PRIMARY KEY NOT NULL,
	`world_id` text NOT NULL,
	`key` text NOT NULL,
	`name` text NOT NULL,
	`definition` text NOT NULL,
	`created_at` integer DEFAULT (unixepoch() * 1000) NOT NULL,
	`updated_at` integer DEFAULT (unixepoch() * 1000) NOT NULL,
	FOREIGN KEY (`world_id`) REFERENCES `worlds`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `species_overlays_key_idx` ON `species_overlays` (`world_id`,`key`);--> statement-breakpoint
ALTER TABLE `characters` ADD `overlay` text;--> statement-breakpoint
ALTER TABLE `creatures` ADD `overlay` text;