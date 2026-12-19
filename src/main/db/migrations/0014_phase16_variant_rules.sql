ALTER TABLE `loot_items` ADD `weight_lb` real DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE `shop_states` ADD `buy_pct_set` integer DEFAULT false NOT NULL;--> statement-breakpoint
-- Shops whose buy rate was changed keep it; the others follow the shop selling rate rule.
UPDATE `shop_states` SET `buy_pct_set` = 1 WHERE `buy_pct` <> 50;
