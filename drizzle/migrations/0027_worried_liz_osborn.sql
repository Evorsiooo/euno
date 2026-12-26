CREATE TABLE `track_trash` (
	`id` text PRIMARY KEY NOT NULL,
	`stored_object_id` text NOT NULL,
	`track_json` text NOT NULL,
	`playlists_json` text NOT NULL,
	`deleted_at_utc_ms` integer NOT NULL
);
--> statement-breakpoint
CREATE INDEX `track_trash_deleted_idx` ON `track_trash` (`deleted_at_utc_ms`,`id`);--> statement-breakpoint
CREATE INDEX `track_trash_object_idx` ON `track_trash` (`stored_object_id`);