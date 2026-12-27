import { sql } from "drizzle-orm";
import { check, index, integer, primaryKey, real, sqliteTable, text, uniqueIndex } from "drizzle-orm/sqlite-core";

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

/**
 * Built-in station accounts (ADR 0004): username + password, no email. `role` is one of
 * `admin`, `manager`, `dj`, `listener`. `channels_json` is `"all"` or a JSON list of channel ids.
 */
export const users = sqliteTable(
  "users",
  {
    id: text("id").primaryKey(),
    username: text("username").notNull().unique(),
    passwordHash: text("password_hash").notNull(),
    role: text("role").notNull(),
    channelsJson: text("channels_json").notNull(),
    createdAtUtcMs: integer("created_at_utc_ms").notNull(),
    updatedAtUtcMs: integer("updated_at_utc_ms").notNull(),
  },
  (table) => [check("users_role_check", sql`${table.role} IN ('admin', 'manager', 'dj', 'listener')`)],
);

/**
 * One-time account recovery codes (ADR 0004). Only the hash of a code is stored. One row per
 * account at most (the account id is the key), so expired rows cannot pile up.
 */
export const passwordResetCodes = sqliteTable(
  "password_reset_codes",
  {
    userId: text("user_id")
      .primaryKey()
      .references(() => users.id, { onDelete: "cascade" }),
    codeHash: text("code_hash").notNull().unique(),
    expiresAtUtcMs: integer("expires_at_utc_ms").notNull(),
  },
);

/**
 * The admin audit log (ux-spec 6.10): one row per admin action. It holds the action and its target, never a value.
 * `actor_name` is a copy, so a row still reads right after its account is deleted (there is no foreign key on purpose).
 */
export const auditLog = sqliteTable(
  "audit_log",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    atUtcMs: integer("at_utc_ms").notNull(),
    actorId: text("actor_id"),
    actorName: text("actor_name").notNull(),
    actorKind: text("actor_kind").notNull(),
    action: text("action").notNull(),
    target: text("target"),
  },
  (table) => [
    check("audit_log_actor_kind_check", sql`${table.actorKind} IN ('user', 'ai')`),
    index("audit_log_time_idx").on(table.atUtcMs, table.id),
    index("audit_log_actor_idx").on(table.actorName, table.atUtcMs),
  ],
);

/**
 * Content-addressed and bucket-pinned object inventory supporting multi-bucket
 * overflow routing and exact storage-byte usage tracking (ADR 0002, ADR 0003).
 */
export const storedObjects = sqliteTable(
  "stored_objects",
  {
    id: text("id").primaryKey(),
    targetId: text("target_id").notNull(),
    objectKey: text("object_key").notNull(),
    contentHashSha256: text("content_hash_sha256").notNull(),
    bytes: integer("bytes").notNull(),
    contentType: text("content_type").notNull(),
    refCount: integer("ref_count").notNull().default(1),
    createdAtUtcMs: integer("created_at_utc_ms").notNull(),
  },
  (table) => [
    uniqueIndex("stored_objects_target_key_uidx").on(table.targetId, table.objectKey),
    index("stored_objects_hash_idx").on(table.contentHashSha256),
    index("stored_objects_target_idx").on(table.targetId),
  ],
);

/** Which stored picture each owner shows: a show's artwork, the station logo, a track's cover. */
export const imageRefs = sqliteTable(
  "image_refs",
  {
    ownerKind: text("owner_kind").notNull(),
    ownerId: text("owner_id").notNull(),
    storedObjectId: text("stored_object_id").notNull(),
    updatedAtUtcMs: integer("updated_at_utc_ms").notNull(),
  },
  (table) => [
    primaryKey({ columns: [table.ownerKind, table.ownerId] }),
    index("image_refs_object_idx").on(table.storedObjectId),
  ],
);

/** Short-lived upload reservations swept on expiry to prevent orphan storage leaks. */
export const pendingUploads = sqliteTable(
  "pending_uploads",
  {
    id: text("id").primaryKey(),
    targetId: text("target_id").notNull(),
    objectKey: text("object_key").notNull(),
    expectedBytes: integer("expected_bytes").notNull(),
    contentType: text("content_type").notNull(),
    createdByUserId: text("created_by_user_id").notNull(),
    expiresAtUtcMs: integer("expires_at_utc_ms").notNull(),
    createdAtUtcMs: integer("created_at_utc_ms").notNull(),
  },
  (table) => [index("pending_uploads_expires_idx").on(table.expiresAtUtcMs)],
);

/**
 * Per-channel live broadcast leases (ADR 0004). `SqlCoordinator` keeps them here on hosts without a
 * Durable Object; there `session_id` is the holder id, because the coordinator contract has no session.
 */
export const channelLeases = sqliteTable(
  "channel_leases",
  {
    channelId: text("channel_id").primaryKey(),
    holderId: text("holder_id").notNull(),
    sessionId: text("session_id").notNull(),
    acquiredAtUtcMs: integer("acquired_at_utc_ms").notNull(),
    expiresAtUtcMs: integer("expires_at_utc_ms").notNull(),
    /** Fencing epoch: grows on every takeover, see `LeaseAcquireResult.epoch`. */
    epoch: integer("epoch").notNull().default(0),
  },
  (table) => [index("channel_leases_expires_idx").on(table.expiresAtUtcMs)],
);

/** Admin-editable settings as JSON per key (for example `usage`: master switches and timings, ADR 0003). */
export const appSettings = sqliteTable("app_settings", {
  key: text("key").primaryKey(),
  valueJson: text("value_json").notNull(),
  updatedAtUtcMs: integer("updated_at_utc_ms").notNull(),
});

/** Admin limits per usage source; no rows by default, so nothing is limited until an admin sets it (ADR 0003). */
export const usageLimits = sqliteTable(
  "usage_limits",
  {
    scope: text("scope").notNull(),
    provider: text("provider").notNull(),
    metric: text("metric").notNull(),
    softLimit: integer("soft_limit"),
    hardLimit: integer("hard_limit"),
    enabled: integer("enabled").notNull().default(1),
    updatedAtUtcMs: integer("updated_at_utc_ms").notNull(),
  },
  (table) => [primaryKey({ columns: [table.scope, table.provider, table.metric] })],
);

/** Fixed-window request counters kept by `SqlCoordinator`. Expired rows are removed by the cleanup sweep. */
export const rateLimits = sqliteTable(
  "rate_limits",
  {
    bucketKey: text("bucket_key").primaryKey(),
    count: integer("count").notNull(),
    resetAtUtcMs: integer("reset_at_utc_ms").notNull(),
  },
  (table) => [index("rate_limits_reset_idx").on(table.resetAtUtcMs)],
);

/** Usage counters per provider, metric and UTC window, kept by `SqlCoordinator`. */
export const usageCounters = sqliteTable(
  "usage_counters",
  {
    provider: text("provider").notNull(),
    metric: text("metric").notNull(),
    windowKind: text("window_kind").notNull(),
    windowKey: text("window_key").notNull(),
    used: integer("used").notNull(),
    updatedAtUtcMs: integer("updated_at_utc_ms").notNull(),
  },
  (table) => [primaryKey({ columns: [table.provider, table.metric, table.windowKind, table.windowKey] })],
);

/**
 * The live voice show of each channel: which provider it is on and each provider's room.
 * `state_json` is the router's `VoiceSessionState`. `version` is a counter that makes every
 * save a compare-and-set, so two requests cannot both open a room for the same show.
 */
export const voiceSessions = sqliteTable("voice_sessions", {
  channelId: text("channel_id").primaryKey(),
  stateJson: text("state_json").notNull(),
  version: integer("version").notNull(),
  updatedAtUtcMs: integer("updated_at_utc_ms").notNull(),
});

/**
 * The studio command log of each channel's current live session (Phase 4 step 4): the bounded log with its
 * current snapshot, as JSON. `version` makes every save a compare-and-set. `epoch` is the highest lease epoch that
 * wrote, so a holder that lost the lease cannot write late (a fencing token checked by the save itself).
 */
export const studioSessions = sqliteTable("studio_sessions", {
  channelId: text("channel_id").primaryKey(),
  sessionId: text("session_id").notNull(),
  logJson: text("log_json").notNull(),
  epoch: integer("epoch").notNull(),
  version: integer("version").notNull(),
  updatedAtUtcMs: integer("updated_at_utc_ms").notNull(),
});

/**
 * The track library (ux-spec 5.2). A row exists once the audio is stored and checked (`finalize`), so there is no
 * "preparing" or "failed" row. `stored_object_id` points at the audio; one stored object may serve several tracks, so
 * the bytes are removed only when the last track that uses them goes. Cue points are whole milliseconds from the start.
 */
export const tracks = sqliteTable(
  "tracks",
  {
    id: text("id").primaryKey(),
    // No foreign key on purpose: the store checks for other tracks before the audio goes, and removes the row last.
    storedObjectId: text("stored_object_id").notNull(),
    title: text("title").notNull(),
    artist: text("artist").notNull(),
    album: text("album").notNull(),
    artistKey: text("artist_key").notNull(),
    albumKey: text("album_key").notNull(),
    durationMs: integer("duration_ms").notNull(),
    bpm: real("bpm"),
    energy: real("energy"),
    camelotKey: text("camelot_key"),
    beatOffsetMs: integer("beat_offset_ms"),
    integratedLufs: real("integrated_lufs"),
    cueStartMs: integer("cue_start_ms"),
    cueIntroMs: integer("cue_intro_ms"),
    cueOutroMs: integer("cue_outro_ms"),
    cueEndMs: integer("cue_end_ms"),
    isJingle: integer("is_jingle").notNull().default(0),
    allowLoopMix: integer("allow_loop_mix").notNull().default(0),
    createdAtUtcMs: integer("created_at_utc_ms").notNull(),
    /** Title, artist and album folded for searching (`searchText`): SQLite lower-cases plain letters only. */
    searchText: text("search_text").notNull().default(""),
    /** Taken off the air (a rights complaint, for example): never played to listeners until it is put back. */
    blocked: integer("blocked").notNull().default(0),
  },
  (table) => [
    check("tracks_duration_check", sql`${table.durationMs} > 0`),
    index("tracks_created_idx").on(table.createdAtUtcMs, table.id),
    index("tracks_object_idx").on(table.storedObjectId),
  ],
);

/**
 * What each channel is playing now, for the public now-playing route. Written by the Auto-DJ `advance` step and the
 * live studio; `payload_json` is a `NowPlayingSnapshot`. One row per channel, replaced on each change.
 */
export const nowPlaying = sqliteTable("now_playing", {
  channelId: text("channel_id").primaryKey(),
  payloadJson: text("payload_json").notNull(),
  updatedAtUtcMs: integer("updated_at_utc_ms").notNull(),
});

/**
 * Playlists (ux-spec 5.3). `mode` is how the playlist plays; `interval_value` is the X of the two "once per X" modes and
 * is empty for the others. At most one playlist is the fallback, which the partial unique index enforces. `weight`
 * is the relative chance among playlists of the same priority in general rotation.
 */
export const playlists = sqliteTable(
  "playlists",
  {
    id: text("id").primaryKey(),
    name: text("name").notNull(),
    mode: text("mode").notNull(),
    intervalValue: integer("interval_value"),
    weight: integer("weight").notNull().default(1),
    jingleMode: integer("jingle_mode").notNull().default(0),
    enabled: integer("enabled").notNull().default(1),
    /** "When it plays" as JSON; null means all the time. */
    playHoursJson: text("play_hours_json"),
    createdAtUtcMs: integer("created_at_utc_ms").notNull(),
  },
  (table) => [
    check("playlists_mode_check", sql`${table.mode} IN ('general', 'once_per_x_songs', 'once_per_x_minutes', 'sequential', 'fallback')`),
    check("playlists_weight_check", sql`${table.weight} >= 1`),
    uniqueIndex("playlists_one_fallback_idx").on(table.mode).where(sql`${table.mode} = 'fallback'`),
  ],
);

/** The tracks of a playlist in play order (`position`, then the track id). A track leaves every playlist when it is deleted. */
export const playlistTracks = sqliteTable(
  "playlist_tracks",
  {
    playlistId: text("playlist_id")
      .notNull()
      .references(() => playlists.id, { onDelete: "cascade" }),
    trackId: text("track_id")
      .notNull()
      .references(() => tracks.id, { onDelete: "cascade" }),
    position: integer("position").notNull(),
  },
  (table) => [primaryKey({ columns: [table.playlistId, table.trackId] }), index("playlist_tracks_order_idx").on(table.playlistId, table.position)],
);

/**
 * The show schedule (Phase 4 step 3). One row per show rule; repeats are worked out when read, nothing is stored per
 * airing. DJ ids and skipped dates are JSON lists inside the row so one show is always one atomic write. Dates are the
 * station's local civil dates (`YYYY-MM-DD`), the start time is `HH:MM`.
 */
export const shows = sqliteTable(
  "shows",
  {
    id: text("id").primaryKey(),
    /** The channel whose schedule the show is on. */
    channelId: text("channel_id").notNull().default("default"),
    title: text("title").notNull(),
    description: text("description").notNull(),
    djIdsJson: text("dj_ids_json").notNull(),
    startDate: text("start_date").notNull(),
    startTime: text("start_time").notNull(),
    durationMinutes: integer("duration_minutes").notNull(),
    repeat: text("repeat").notNull(),
    untilDate: text("until_date"),
    skipDatesJson: text("skip_dates_json").notNull(),
    /** What Auto-DJ plays during the show when no DJ is live; null for the usual rotation. */
    playlistId: text("playlist_id").references(() => playlists.id, { onDelete: "set null" }),
    createdAtUtcMs: integer("created_at_utc_ms").notNull(),
  },
  (table) => [
    check("shows_duration_check", sql`${table.durationMinutes} > 0`),
    check("shows_repeat_check", sql`${table.repeat} IN ('none', 'weekly', 'biweekly')`),
  ],
);

/**
 * One row (`id = 1`). Every schedule write first moves `revision` forward only if the writer saw the current one, and
 * leaves its own `last_token`; the write itself applies only while that token is still there. Two admins saving at
 * the same moment therefore cannot both pass the overlap check.
 */
export const scheduleState = sqliteTable("schedule_state", {
  id: integer("id").primaryKey(),
  revision: integer("revision").notNull(),
  lastToken: text("last_token").notNull(),
});

/**
 * The Auto-DJ timeline of a channel (Phase 4 step 3): one JSON document, written only when it is filled further.
 * `revision` guards the write, so of two requests that advance at the same moment only one wins.
 */
export const autoDjState = sqliteTable("auto_dj_state", {
  channelId: text("channel_id").primaryKey(),
  revision: integer("revision").notNull(),
  stateJson: text("state_json").notNull(),
  updatedAtUtcMs: integer("updated_at_utc_ms").notNull(),
});

/**
 * What the station played (ux-spec 5.6): written when a track is put on the timeline, read once its start time has
 * passed. Titles are copies, so the list stays right after a track is deleted. It holds nothing about listeners.
 */
export const playHistory = sqliteTable(
  "play_history",
  {
    channelId: text("channel_id").notNull(),
    startedAtUtcMs: integer("started_at_utc_ms").notNull(),
    trackId: text("track_id").notNull(),
    title: text("title").notNull(),
    artist: text("artist").notNull(),
    durationMs: integer("duration_ms").notNull(),
    isJingle: integer("is_jingle").notNull(),
    /** The live DJ's name, or null when Auto-DJ played it. */
    djName: text("dj_name"),
  },
  (table) => [primaryKey({ columns: [table.channelId, table.startedAtUtcMs] })],
);

/**
 * One live show, kept so it can be published as a replay (F4). `tracks_json` is copied from the play history when the
 * show ends, so it outlives the history. `seen_at` is the last sign of the DJ: a show whose lease lapsed ended then.
 */
export const replays = sqliteTable(
  "replays",
  {
    id: text("id").primaryKey(),
    channelId: text("channel_id").notNull(),
    hostUserId: text("host_user_id").notNull(),
    hostName: text("host_name").notNull(),
    title: text("title").notNull(),
    description: text("description").notNull(),
    startedAtUtcMs: integer("started_at_utc_ms").notNull(),
    seenAtUtcMs: integer("seen_at_utc_ms").notNull(),
    endedAtUtcMs: integer("ended_at_utc_ms"),
    tracksJson: text("tracks_json").notNull(),
    published: integer("published").notNull(),
    allowJumping: integer("allow_jumping").notNull(),
  },
  (table) => [index("replays_started_idx").on(table.startedAtUtcMs), index("replays_open_idx").on(table.channelId, table.endedAtUtcMs)],
);

export { replayDesk, replayVoice } from "./replaySchema";
export { storageTargets } from "./storageSchema";
export { studioCohosts } from "./studioCohostSchema";
export { trackTrash } from "./trashSchema";
export { backupFiles, backupJob, backupStorage } from "./backupSchema";
