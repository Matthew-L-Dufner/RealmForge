ALTER TABLE `map_pins` ADD `layer` text;--> statement-breakpoint
ALTER TABLE `maps` ADD `layer` text;--> statement-breakpoint
ALTER TABLE `maps` ADD `footprint` text;--> statement-breakpoint
ALTER TABLE `maps` ADD `layer_zoom` real DEFAULT 2 NOT NULL;