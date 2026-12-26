import { integer, sqliteTable, text } from "drizzle-orm/sqlite-core";

/**
 * Storage an admin added from the Storage page (ADR 0003, decision 3). Files a host keeps itself are not a row here.
 * The secret key is stored sealed (AES-GCM, `platform/adapters/storage/seal.ts`).
 */
export const storageTargets = sqliteTable("storage_targets", {
  id: text("id").primaryKey(),
  name: text("name").notNull(),
  endpointUrl: text("endpoint_url").notNull(),
  region: text("region").notNull(),
  bucket: text("bucket").notNull(),
  publicBaseUrl: text("public_base_url").notNull(),
  accessKeyId: text("access_key_id").notNull(),
  secretSealed: text("secret_sealed").notNull(),
  softCapBytes: integer("soft_cap_bytes").notNull(),
  priority: integer("priority").notNull(),
  enabled: integer("enabled", { mode: "boolean" }).notNull(),
  createdAtUtcMs: integer("created_at_utc_ms").notNull(),
});
