CREATE TABLE `replay_voice` (
	`id` text PRIMARY KEY NOT NULL,
	`replay_id` text NOT NULL,
	`at_ms` integer NOT NULL,
	`duration_ms` integer NOT NULL,
	`stored_object_id` text NOT NULL
);
--> statement-breakpoint
CREATE INDEX `replay_voice_replay_idx` ON `replay_voice` (`replay_id`,`at_ms`);