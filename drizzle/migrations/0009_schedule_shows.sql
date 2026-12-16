CREATE TABLE `schedule_state` (
	`id` integer PRIMARY KEY NOT NULL,
	`revision` integer NOT NULL,
	`last_token` text NOT NULL
);
--> statement-breakpoint
CREATE TABLE `shows` (
	`id` text PRIMARY KEY NOT NULL,
	`title` text NOT NULL,
	`description` text NOT NULL,
	`dj_ids_json` text NOT NULL,
	`start_date` text NOT NULL,
	`start_time` text NOT NULL,
	`duration_minutes` integer NOT NULL,
	`repeat` text NOT NULL,
	`until_date` text,
	`skip_dates_json` text NOT NULL,
	`created_at_utc_ms` integer NOT NULL,
	CONSTRAINT "shows_duration_check" CHECK("shows"."duration_minutes" > 0),
	CONSTRAINT "shows_repeat_check" CHECK("shows"."repeat" IN ('none', 'weekly', 'biweekly'))
);

--> statement-breakpoint
INSERT INTO `schedule_state` (`id`, `revision`, `last_token`) VALUES (1, 0, '');
