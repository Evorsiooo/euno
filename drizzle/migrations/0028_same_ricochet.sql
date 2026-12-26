CREATE TABLE `backup_files` (
	`object_key` text NOT NULL,
	`backup_id` text NOT NULL,
	PRIMARY KEY(`object_key`, `backup_id`)
);
--> statement-breakpoint
CREATE INDEX `backup_files_backup_idx` ON `backup_files` (`backup_id`);--> statement-breakpoint
CREATE TABLE `backup_job` (
	`id` text PRIMARY KEY NOT NULL,
	`state_json` text,
	`last_started_utc_ms` integer NOT NULL,
	`last_finished_utc_ms` integer,
	`last_error` text,
	`lease_until_utc_ms` integer NOT NULL
);
--> statement-breakpoint
CREATE TABLE `backup_storage` (
	`id` text PRIMARY KEY NOT NULL,
	`endpoint_url` text NOT NULL,
	`region` text NOT NULL,
	`bucket` text NOT NULL,
	`access_key_id` text NOT NULL,
	`secret_sealed` text NOT NULL
);
