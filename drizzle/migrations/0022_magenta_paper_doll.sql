ALTER TABLE `tracks` ADD `search_text` text DEFAULT '' NOT NULL;--> statement-breakpoint
UPDATE `tracks` SET `search_text` = lower(`title` || char(10) || `artist` || char(10) || `album`);
