ALTER TABLE `notes` ADD `remind_at` text;--> statement-breakpoint
CREATE INDEX `notes_remind_idx` ON `notes` (`remind_at`);