CREATE TABLE `channel_leases` (
	`channel_id` text PRIMARY KEY NOT NULL,
	`holder_id` text NOT NULL,
	`session_id` text NOT NULL,
	`acquired_at_utc_ms` integer NOT NULL,
	`expires_at_utc_ms` integer NOT NULL
);
--> statement-breakpoint
CREATE INDEX `channel_leases_expires_idx` ON `channel_leases` (`expires_at_utc_ms`);--> statement-breakpoint
CREATE TABLE `pending_uploads` (
	`id` text PRIMARY KEY NOT NULL,
	`target_id` text NOT NULL,
	`object_key` text NOT NULL,
	`expected_bytes` integer NOT NULL,
	`content_type` text NOT NULL,
	`created_by_user_id` text NOT NULL,
	`expires_at_utc_ms` integer NOT NULL,
	`created_at_utc_ms` integer NOT NULL
);
--> statement-breakpoint
CREATE INDEX `pending_uploads_expires_idx` ON `pending_uploads` (`expires_at_utc_ms`);--> statement-breakpoint
CREATE TABLE `stored_objects` (
	`id` text PRIMARY KEY NOT NULL,
	`target_id` text NOT NULL,
	`object_key` text NOT NULL,
	`content_hash_sha256` text NOT NULL,
	`bytes` integer NOT NULL,
	`content_type` text NOT NULL,
	`ref_count` integer DEFAULT 1 NOT NULL,
	`created_at_utc_ms` integer NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `stored_objects_target_key_uidx` ON `stored_objects` (`target_id`,`object_key`);--> statement-breakpoint
CREATE INDEX `stored_objects_hash_idx` ON `stored_objects` (`content_hash_sha256`);--> statement-breakpoint
CREATE INDEX `stored_objects_target_idx` ON `stored_objects` (`target_id`);--> statement-breakpoint
CREATE TABLE `users` (
	`id` text PRIMARY KEY NOT NULL,
	`username` text NOT NULL,
	`email` text,
	`password_hash` text NOT NULL,
	`role` text NOT NULL,
	`allowed_channel_ids_json` text NOT NULL,
	`created_at_utc_ms` integer NOT NULL,
	`updated_at_utc_ms` integer NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `users_username_unique` ON `users` (`username`);--> statement-breakpoint
CREATE UNIQUE INDEX `users_email_unique` ON `users` (`email`);