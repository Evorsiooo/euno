import type { Database, NowPlayingMode, NowPlayingSnapshot, NowPlayingStore, NowPlayingTrack } from "../../contracts";

interface Row extends Record<string, unknown> {
  readonly payload_json: string;
  readonly updated_at_utc_ms: number;
}

const MODES: readonly NowPlayingMode[] = ["live", "auto_dj", "offline"];

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function parseTrack(t: unknown): NowPlayingTrack | null {
  if (!isRecord(t)) return null;
  const { title, artist, album, durationMs, startedAtUtcMs, coverUrl } = t;
  const texts = typeof title === "string" && typeof artist === "string" && typeof album === "string";
  const numbers = Number.isFinite(durationMs) && Number.isFinite(startedAtUtcMs) && typeof durationMs === "number" && typeof startedAtUtcMs === "number";
  const cover = typeof coverUrl === "string" ? { coverUrl } : {};
  return texts && numbers ? { title, artist, album, durationMs, startedAtUtcMs, ...cover } : null;
}

/** Reads stored JSON back into a snapshot, or null for anything that is not one. Only the known fields are kept. */
export function parseSnapshot(json: string): NowPlayingSnapshot | null {
  let value: unknown;
  try {
    value = JSON.parse(json);
  } catch {
    return null;
  }
  if (!isRecord(value) || typeof value.voiceLive !== "boolean") return null;
  const mode = MODES.find((m) => m === value.mode);
  if (mode === undefined) return null;
  if (value.track === null) return { mode, track: null, voiceLive: value.voiceLive };
  const track = parseTrack(value.track);
  return track === null ? null : { mode, track, voiceLive: value.voiceLive };
}

const UPSERT =
  "INSERT INTO now_playing (channel_id, payload_json, updated_at_utc_ms) VALUES (?, ?, ?) ON CONFLICT (channel_id) DO UPDATE SET payload_json = excluded.payload_json, updated_at_utc_ms = excluded.updated_at_utc_ms";

/** `mode` goes first, which `writeUnlessLive` relies on. */
const serialise = ({ mode, track, voiceLive }: NowPlayingSnapshot): string => JSON.stringify({ mode, track, voiceLive });

/** Keeps each channel's now-playing snapshot in the app database (`now_playing` table), one row per channel. */
export class SqlNowPlayingStore implements NowPlayingStore {
  constructor(private readonly db: Database) {}

  async read(channelId: string) {
    const result = await this.db.query<Row>("SELECT payload_json, updated_at_utc_ms FROM now_playing WHERE channel_id = ?", [channelId]);
    const row = result.rows[0];
    if (row === undefined) return null;
    const snapshot = parseSnapshot(row.payload_json);
    return snapshot === null ? null : { snapshot, updatedAtUtcMs: row.updated_at_utc_ms };
  }

  async write(channelId: string, snapshot: NowPlayingSnapshot, nowUtcMs: number): Promise<void> {
    await this.db.execute(UPSERT, [channelId, serialise(snapshot), nowUtcMs]);
  }

  async writeUnlessLive(channelId: string, snapshot: NowPlayingSnapshot, nowUtcMs: number): Promise<void> {
    await this.db.execute(`${UPSERT} WHERE now_playing.payload_json NOT LIKE '{"mode":"live"%'`, [channelId, serialise(snapshot), nowUtcMs]);
  }
}
