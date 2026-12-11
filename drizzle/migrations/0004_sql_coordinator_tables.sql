CREATE TABLE `rate_limits` (
	`bucket_key` text PRIMARY KEY NOT NULL,
	`count` integer NOT NULL,
	`reset_at_utc_ms` integer NOT NULL
);
--> statement-breakpoint
CREATE INDEX `rate_limits_reset_idx` ON `rate_limits` (`reset_at_utc_ms`);--> statement-breakpoint
CREATE TABLE `usage_counters` (
	`provider` text NOT NULL,
	`metric` text NOT NULL,
	`window_kind` text NOT NULL,
	`window_key` text NOT NULL,
	`used` integer NOT NULL,
	`updated_at_utc_ms` integer NOT NULL,
	PRIMARY KEY(`provider`, `metric`, `window_kind`, `window_key`)
);
