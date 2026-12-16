CREATE TABLE `audit_log` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`at_utc_ms` integer NOT NULL,
	`actor_id` text,
	`actor_name` text NOT NULL,
	`actor_kind` text NOT NULL,
	`action` text NOT NULL,
	`target` text,
	CONSTRAINT "audit_log_actor_kind_check" CHECK("audit_log"."actor_kind" IN ('user', 'ai'))
);
--> statement-breakpoint
CREATE INDEX `audit_log_time_idx` ON `audit_log` (`at_utc_ms`,`id`);--> statement-breakpoint
CREATE INDEX `audit_log_actor_idx` ON `audit_log` (`actor_name`,`at_utc_ms`);