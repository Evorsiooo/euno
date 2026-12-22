CREATE TABLE `play_history` (
	`channel_id` text NOT NULL,
	`started_at_utc_ms` integer NOT NULL,
	`track_id` text NOT NULL,
	`title` text NOT NULL,
	`artist` text NOT NULL,
	`duration_ms` integer NOT NULL,
	`is_jingle` integer NOT NULL,
	`dj_name` text,
	PRIMARY KEY(`channel_id`, `started_at_utc_ms`)
);
