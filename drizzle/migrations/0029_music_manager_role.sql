-- Allows the Music manager role. SQLite cannot change a check, so the table is rebuilt. Foreign keys cannot be switched
-- off inside the transaction a migration runs in, so dropping the old table would take the reset codes with it: they are
-- set aside and put back.
CREATE TABLE `__kept_reset_codes` AS SELECT * FROM `password_reset_codes`;--> statement-breakpoint
PRAGMA foreign_keys=OFF;--> statement-breakpoint
CREATE TABLE `__new_users` (
	`id` text PRIMARY KEY NOT NULL,
	`username` text NOT NULL,
	`password_hash` text NOT NULL,
	`role` text NOT NULL,
	`channels_json` text NOT NULL,
	`created_at_utc_ms` integer NOT NULL,
	`updated_at_utc_ms` integer NOT NULL,
	CONSTRAINT "users_role_check" CHECK("__new_users"."role" IN ('admin', 'manager', 'dj', 'listener'))
);
--> statement-breakpoint
INSERT INTO `__new_users`("id", "username", "password_hash", "role", "channels_json", "created_at_utc_ms", "updated_at_utc_ms") SELECT "id", "username", "password_hash", "role", "channels_json", "created_at_utc_ms", "updated_at_utc_ms" FROM `users`;--> statement-breakpoint
DROP TABLE `users`;--> statement-breakpoint
ALTER TABLE `__new_users` RENAME TO `users`;--> statement-breakpoint
PRAGMA foreign_keys=ON;--> statement-breakpoint
INSERT OR IGNORE INTO `password_reset_codes` SELECT * FROM `__kept_reset_codes`;--> statement-breakpoint
DROP TABLE `__kept_reset_codes`;--> statement-breakpoint
CREATE UNIQUE INDEX `users_username_unique` ON `users` (`username`);