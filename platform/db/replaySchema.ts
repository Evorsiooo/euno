import { index, integer, primaryKey, sqliteTable, text } from "drizzle-orm/sqlite-core";

/** The DJ's voice for a replay, in short files in object storage (`stored_objects`), placed on the show's clock. */
export const replayVoice = sqliteTable(
  "replay_voice",
  {
    id: text("id").primaryKey(),
    replayId: text("replay_id").notNull(),
    atMs: integer("at_ms").notNull(),
    durationMs: integer("duration_ms").notNull(),
    storedObjectId: text("stored_object_id").notNull(),
  },
  (table) => [index("replay_voice_replay_idx").on(table.replayId, table.atMs)],
);

/** What a DJ did at the desk in a kept show, placed on the show's clock, so a replay can do it again. */
export const replayDesk = sqliteTable(
  "replay_desk",
  {
    replayId: text("replay_id").notNull(),
    seq: integer("seq").notNull(),
    atMs: integer("at_ms").notNull(),
    eventJson: text("event_json").notNull(),
  },
  (table) => [primaryKey({ columns: [table.replayId, table.seq] })],
);
