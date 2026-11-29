CREATE TABLE `channels` (
	`id` text PRIMARY KEY NOT NULL,
	`station_id` text NOT NULL,
	`slug` text NOT NULL,
	`name` text NOT NULL,
	`created_at_utc_ms` integer NOT NULL,
	`updated_at_utc_ms` integer NOT NULL
);
