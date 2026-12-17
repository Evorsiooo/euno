CREATE TABLE `playlist_tracks` (
	`playlist_id` text NOT NULL,
	`track_id` text NOT NULL,
	`position` integer NOT NULL,
	PRIMARY KEY(`playlist_id`, `track_id`),
	FOREIGN KEY (`playlist_id`) REFERENCES `playlists`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`track_id`) REFERENCES `tracks`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `playlist_tracks_order_idx` ON `playlist_tracks` (`playlist_id`,`position`);--> statement-breakpoint
CREATE TABLE `playlists` (
	`id` text PRIMARY KEY NOT NULL,
	`name` text NOT NULL,
	`mode` text NOT NULL,
	`interval_value` integer,
	`weight` integer DEFAULT 1 NOT NULL,
	`jingle_mode` integer DEFAULT 0 NOT NULL,
	`enabled` integer DEFAULT 1 NOT NULL,
	`created_at_utc_ms` integer NOT NULL,
	CONSTRAINT "playlists_mode_check" CHECK("playlists"."mode" IN ('general', 'once_per_x_songs', 'once_per_x_minutes', 'sequential', 'fallback')),
	CONSTRAINT "playlists_weight_check" CHECK("playlists"."weight" >= 1)
);
--> statement-breakpoint
CREATE UNIQUE INDEX `playlists_one_fallback_idx` ON `playlists` (`mode`) WHERE "playlists"."mode" = 'fallback';