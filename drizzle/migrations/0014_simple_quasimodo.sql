CREATE TABLE `image_refs` (
	`owner_kind` text NOT NULL,
	`owner_id` text NOT NULL,
	`stored_object_id` text NOT NULL,
	`updated_at_utc_ms` integer NOT NULL,
	PRIMARY KEY(`owner_kind`, `owner_id`)
);
--> statement-breakpoint
CREATE INDEX `image_refs_object_idx` ON `image_refs` (`stored_object_id`);