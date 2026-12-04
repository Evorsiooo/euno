PRAGMA foreign_keys=OFF;--> statement-breakpoint
CREATE TABLE `__new_users` (
	`id` text PRIMARY KEY NOT NULL,
	`username` text NOT NULL,
	`password_hash` text NOT NULL,
	`role` text NOT NULL,
	`channels_json` text NOT NULL,
	`created_at_utc_ms` integer NOT NULL,
	`updated_at_utc_ms` integer NOT NULL,
	CONSTRAINT "users_role_check" CHECK("__new_users"."role" IN ('admin', 'dj', 'listener'))
);
--> statement-breakpoint
-- Existing rows: the old "*" entry becomes the explicit "all" scope, and an unknown role becomes the least-privileged one. The email column is dropped.
INSERT INTO `__new_users`("id", "username", "password_hash", "role", "channels_json", "created_at_utc_ms", "updated_at_utc_ms") SELECT "id", "username", "password_hash", CASE WHEN "role" IN ('admin', 'dj', 'listener') THEN "role" ELSE 'listener' END, CASE WHEN "allowed_channel_ids_json" LIKE '%"*"%' THEN '"all"' ELSE "allowed_channel_ids_json" END, "created_at_utc_ms", "updated_at_utc_ms" FROM `users`;--> statement-breakpoint
DROP TABLE `users`;--> statement-breakpoint
ALTER TABLE `__new_users` RENAME TO `users`;--> statement-breakpoint
PRAGMA foreign_keys=ON;--> statement-breakpoint
CREATE UNIQUE INDEX `users_username_unique` ON `users` (`username`);