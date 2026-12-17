CREATE TABLE `now_playing` (
	`channel_id` text PRIMARY KEY NOT NULL,
	`payload_json` text NOT NULL,
	`updated_at_utc_ms` integer NOT NULL
);
