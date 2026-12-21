CREATE TABLE `auto_dj_state` (
	`channel_id` text PRIMARY KEY NOT NULL,
	`revision` integer NOT NULL,
	`state_json` text NOT NULL,
	`updated_at_utc_ms` integer NOT NULL
);
--> statement-breakpoint
ALTER TABLE `shows` ADD `playlist_id` text REFERENCES playlists(id) ON DELETE set null;