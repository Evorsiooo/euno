CREATE TABLE `studio_sessions` (
	`channel_id` text PRIMARY KEY NOT NULL,
	`session_id` text NOT NULL,
	`log_json` text NOT NULL,
	`epoch` integer NOT NULL,
	`version` integer NOT NULL,
	`updated_at_utc_ms` integer NOT NULL
);
--> statement-breakpoint
ALTER TABLE `channel_leases` ADD `epoch` integer DEFAULT 0 NOT NULL;