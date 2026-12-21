CREATE TABLE `world_events` (
	`id` text PRIMARY KEY NOT NULL,
	`world_id` text NOT NULL,
	`kind` text DEFAULT 'event' NOT NULL,
	`title` text NOT NULL,
	`precision` text DEFAULT 'year' NOT NULL,
	`year` integer,
	`month` integer,
	`day` integer,
	`end_year` integer,
	`era_id` text,
	`content` text,
	`sort_order` integer DEFAULT 0 NOT NULL,
	`created_at` integer DEFAULT (unixepoch() * 1000) NOT NULL,
	`updated_at` integer DEFAULT (unixepoch() * 1000) NOT NULL,
	FOREIGN KEY (`world_id`) REFERENCES `worlds`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `world_events_world_idx` ON `world_events` (`world_id`,`year`);--> statement-breakpoint
ALTER TABLE `campaigns` ADD `day_offset` integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE `worlds` ADD `calendar` text;--> statement-breakpoint
ALTER TABLE `worlds` ADD `rules` text DEFAULT '5.5e' NOT NULL;--> statement-breakpoint
-- Phase 19 data: a campaign's day offset (its own today) moves out of its calendar into day_offset.
UPDATE `campaigns` SET `day_offset` = CAST(json_extract(`calendar`, '$.dayOffset') AS INTEGER) WHERE `calendar` IS NOT NULL AND json_valid(`calendar`) AND json_type(`calendar`, '$.dayOffset') IN ('integer', 'real');--> statement-breakpoint
UPDATE `campaigns` SET `calendar` = json_remove(`calendar`, '$.dayOffset') WHERE `calendar` IS NOT NULL AND json_valid(`calendar`);--> statement-breakpoint
-- The most recently played campaign's calendar and game rules become the world's.
UPDATE `worlds` SET
  `calendar` = (SELECT `calendar` FROM `campaigns` ORDER BY coalesce(`last_opened_at`, 0) DESC, `created_at` DESC LIMIT 1),
  `rules` = coalesce((SELECT `rules` FROM `campaigns` ORDER BY coalesce(`last_opened_at`, 0) DESC, `created_at` DESC LIMIT 1), '5.5e');--> statement-breakpoint
-- A campaign on the default calendar (no calendar stored) keeps it when the world's is another one.
UPDATE `campaigns` SET `calendar` = '{"preset":"harptos","name":"Calendar of Harptos","months":[{"name":"Hammer","days":30},{"name":"Midwinter","days":1,"intercalary":true},{"name":"Alturiak","days":30},{"name":"Ches","days":30},{"name":"Tarsakh","days":30},{"name":"Greengrass","days":1,"intercalary":true},{"name":"Mirtul","days":30},{"name":"Kythorn","days":30},{"name":"Flamerule","days":30},{"name":"Midsummer","days":1,"intercalary":true},{"name":"Shieldmeet","days":0,"leapDays":1,"intercalary":true},{"name":"Eleasis","days":30},{"name":"Eleint","days":30},{"name":"Highharvestide","days":1,"intercalary":true},{"name":"Marpenoth","days":30},{"name":"Uktar","days":30},{"name":"Feast of the Moon","days":1,"intercalary":true},{"name":"Nightal","days":30}],"weekdays":["1st day","2nd day","3rd day","4th day","5th day","6th day","7th day","8th day","9th day","10th day"],"weekMode":"perMonth","weekdayOffset":0,"leapRule":"every4","yearSuffix":"DR","start":784732800}' WHERE `calendar` IS NULL AND (SELECT `calendar` FROM `worlds` LIMIT 1) IS NOT NULL;--> statement-breakpoint
-- Campaigns on the world's calendar follow it; the others keep their own.
UPDATE `campaigns` SET `calendar` = NULL WHERE `calendar` = (SELECT `calendar` FROM `worlds` LIMIT 1);
