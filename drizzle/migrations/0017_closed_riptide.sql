CREATE TABLE `replays` (
	`id` text PRIMARY KEY NOT NULL,
	`channel_id` text NOT NULL,
	`host_user_id` text NOT NULL,
	`host_name` text NOT NULL,
	`title` text NOT NULL,
	`description` text NOT NULL,
	`started_at_utc_ms` integer NOT NULL,
	`seen_at_utc_ms` integer NOT NULL,
	`ended_at_utc_ms` integer,
	`tracks_json` text NOT NULL,
	`published` integer NOT NULL,
	`allow_jumping` integer NOT NULL
);
--> statement-breakpoint
CREATE INDEX `replays_started_idx` ON `replays` (`started_at_utc_ms`);--> statement-breakpoint
CREATE INDEX `replays_open_idx` ON `replays` (`channel_id`,`ended_at_utc_ms`);