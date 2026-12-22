CREATE TABLE `studio_cohosts` (
	`channel_id` text NOT NULL,
	`user_id` text NOT NULL,
	`lease_epoch` integer NOT NULL,
	`seen_at_utc_ms` integer NOT NULL,
	`removed` integer DEFAULT false NOT NULL,
	PRIMARY KEY(`channel_id`, `user_id`)
);
