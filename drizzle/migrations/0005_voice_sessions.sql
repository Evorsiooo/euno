CREATE TABLE `voice_sessions` (
	`channel_id` text PRIMARY KEY NOT NULL,
	`state_json` text NOT NULL,
	`version` integer NOT NULL,
	`updated_at_utc_ms` integer NOT NULL
);
