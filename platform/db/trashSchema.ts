import { index, integer, sqliteTable, text } from "drizzle-orm/sqlite-core";

/**
 * The song trash: a removed track leaves `tracks` (so nothing can play or list it) and waits here, with everything
 * needed to put it back. Its stored audio stays in `stored_objects` until the row is purged.
 */
export const trackTrash = sqliteTable(
  "track_trash",
  {
    id: text("id").primaryKey(),
    storedObjectId: text("stored_object_id").notNull(),
    /** The whole `tracks` row, as JSON by column name. */
    trackJson: text("track_json").notNull(),
    /** The playlists it was in, as JSON `[{"playlist": id, "position": n}]`. */
    playlistsJson: text("playlists_json").notNull(),
    deletedAtUtcMs: integer("deleted_at_utc_ms").notNull(),
  },
  (table) => [index("track_trash_deleted_idx").on(table.deletedAtUtcMs, table.id), index("track_trash_object_idx").on(table.storedObjectId)],
);
