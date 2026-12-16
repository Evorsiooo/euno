CREATE TABLE `tracks` (
	`id` text PRIMARY KEY NOT NULL,
	`stored_object_id` text NOT NULL,
	`title` text NOT NULL,
	`artist` text NOT NULL,
	`album` text NOT NULL,
	`artist_key` text NOT NULL,
	`album_key` text NOT NULL,
	`duration_ms` integer NOT NULL,
	`bpm` real,
	`energy` real,
	`camelot_key` text,
	`integrated_lufs` real,
	`cue_start_ms` integer,
	`cue_intro_ms` integer,
	`cue_outro_ms` integer,
	`cue_end_ms` integer,
	`is_jingle` integer DEFAULT 0 NOT NULL,
	`allow_loop_mix` integer DEFAULT 0 NOT NULL,
	`created_at_utc_ms` integer NOT NULL,
	CONSTRAINT "tracks_duration_check" CHECK("tracks"."duration_ms" > 0)
);
--> statement-breakpoint
CREATE INDEX `tracks_created_idx` ON `tracks` (`created_at_utc_ms`,`id`);--> statement-breakpoint
CREATE INDEX `tracks_object_idx` ON `tracks` (`stored_object_id`);