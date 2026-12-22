CREATE TABLE `replay_desk` (
	`replay_id` text NOT NULL,
	`seq` integer NOT NULL,
	`at_ms` integer NOT NULL,
	`event_json` text NOT NULL,
	PRIMARY KEY(`replay_id`, `seq`)
);
