CREATE TABLE `storage_targets` (
	`id` text PRIMARY KEY NOT NULL,
	`name` text NOT NULL,
	`endpoint_url` text NOT NULL,
	`region` text NOT NULL,
	`bucket` text NOT NULL,
	`public_base_url` text NOT NULL,
	`access_key_id` text NOT NULL,
	`secret_sealed` text NOT NULL,
	`soft_cap_bytes` integer NOT NULL,
	`priority` integer NOT NULL,
	`enabled` integer NOT NULL,
	`created_at_utc_ms` integer NOT NULL
);
