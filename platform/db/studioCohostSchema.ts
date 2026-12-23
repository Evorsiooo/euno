import { integer, primaryKey, sqliteTable, text } from "drizzle-orm/sqlite-core";

/** The other DJs in a live show. A row belongs to the studio lease the show runs under; `removed` keeps them out of it. */
export const studioCohosts = sqliteTable(
  "studio_cohosts",
  {
    channelId: text("channel_id").notNull(),
    userId: text("user_id").notNull(),
    leaseEpoch: integer("lease_epoch").notNull(),
    seenAtUtcMs: integer("seen_at_utc_ms").notNull(),
    removed: integer("removed", { mode: "boolean" }).notNull().default(false),
    /** Where their voice was let in, so removing them can put them out there too: JSON, one entry per provider. */
    voiceRooms: text("voice_rooms"),
  },
  (table) => [primaryKey({ columns: [table.channelId, table.userId] })],
);
