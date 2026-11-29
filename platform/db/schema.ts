import { integer, sqliteTable, text } from "drizzle-orm/sqlite-core";

/**
 * Baseline SQLite schema shared across Cloudflare D1, Turso/libSQL, and local
 * SQLite (ADR 0003). Timestamps are stored as integer UTC epoch milliseconds.
 */
export const channels = sqliteTable("channels", {
  id: text("id").primaryKey(),
  stationId: text("station_id").notNull(),
  slug: text("slug").notNull(),
  name: text("name").notNull(),
  createdAtUtcMs: integer("created_at_utc_ms").notNull(),
  updatedAtUtcMs: integer("updated_at_utc_ms").notNull(),
});
