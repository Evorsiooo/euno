CREATE TABLE `app_settings` (
	`key` text PRIMARY KEY NOT NULL,
	`value_json` text NOT NULL,
	`updated_at_utc_ms` integer NOT NULL
);
--> statement-breakpoint
CREATE TABLE `usage_limits` (
	`scope` text NOT NULL,
	`provider` text NOT NULL,
	`metric` text NOT NULL,
	`soft_limit` integer,
	`hard_limit` integer,
	`enabled` integer DEFAULT 1 NOT NULL,
	`updated_at_utc_ms` integer NOT NULL,
	PRIMARY KEY(`scope`, `provider`, `metric`)
);
