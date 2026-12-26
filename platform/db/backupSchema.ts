import { integer, sqliteTable, text } from "drizzle-orm/sqlite-core";

/**
 * Backups (ADR 0002). None of these three tables goes into a backup: they describe this install's backup storage and
 * the work on it.
 */

/** The one S3 storage backups go to. Kept apart from the song storages, so nothing uploads there or cleans it. */
export const backupStorage = sqliteTable("backup_storage", {
  id: text("id").primaryKey(),
  endpointUrl: text("endpoint_url").notNull(),
  region: text("region").notNull(),
  bucket: text("bucket").notNull(),
  accessKeyId: text("access_key_id").notNull(),
  /** AES-GCM, like the song storages (`platform/adapters/storage/seal.ts`). */
  secretSealed: text("secret_sealed").notNull(),
});

/** The one backup or restore under way (`state_json`), and when the last backup started. */
export const backupJob = sqliteTable("backup_job", {
  id: text("id").primaryKey(),
  stateJson: text("state_json"),
  lastStartedUtcMs: integer("last_started_utc_ms").notNull(),
  lastFinishedUtcMs: integer("last_finished_utc_ms"),
  lastError: text("last_error"),
  /** One request works on the job at a time, until this moment. */
  leaseUntilUtcMs: integer("lease_until_utc_ms").notNull(),
});

/** Files already copied to the backup storage, and the newest backup that uses each. */
export const backupFiles = sqliteTable("backup_files", {
  objectKey: text("object_key").primaryKey(),
  lastBackupId: text("last_backup_id").notNull(),
});
