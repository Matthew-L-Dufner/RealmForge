ALTER TABLE `map_pins` ADD `base_id` text;--> statement-breakpoint
ALTER TABLE `map_pins` ADD `valid_from` text;--> statement-breakpoint
ALTER TABLE `map_pins` ADD `valid_until` text;--> statement-breakpoint
ALTER TABLE `map_pins` ADD `era_id` text;--> statement-breakpoint
ALTER TABLE `map_pins` ADD `removed` integer DEFAULT false NOT NULL;--> statement-breakpoint
CREATE INDEX `map_pins_base_idx` ON `map_pins` (`base_id`);--> statement-breakpoint
ALTER TABLE `map_zones` ADD `base_id` text;--> statement-breakpoint
ALTER TABLE `map_zones` ADD `valid_from` text;--> statement-breakpoint
ALTER TABLE `map_zones` ADD `valid_until` text;--> statement-breakpoint
ALTER TABLE `map_zones` ADD `era_id` text;--> statement-breakpoint
ALTER TABLE `map_zones` ADD `removed` integer DEFAULT false NOT NULL;--> statement-breakpoint
CREATE INDEX `map_zones_base_idx` ON `map_zones` (`base_id`);