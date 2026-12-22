import type { Database, PlayedTrack, PlayHistoryQuery, PlayHistoryStore } from "../../contracts";

interface Row extends Record<string, unknown> {
  readonly started_at_utc_ms: number;
  readonly track_id: string;
  readonly title: string;
  readonly artist: string;
  readonly duration_ms: number;
  readonly is_jingle: number;
  readonly dj_name: string | null;
}

export class SqlPlayHistoryStore implements PlayHistoryStore {
  constructor(private readonly db: Database) {}

  async record(channelId: string, tracks: readonly PlayedTrack[], keepFromUtcMs: number): Promise<void> {
    if (tracks.length === 0) return;
    await this.db.batch([
      ...tracks.map((track) => ({
        sql: "INSERT INTO play_history (channel_id, started_at_utc_ms, track_id, title, artist, duration_ms, is_jingle, dj_name) VALUES (?, ?, ?, ?, ?, ?, ?, ?) ON CONFLICT (channel_id, started_at_utc_ms) DO NOTHING",
        params: [channelId, Math.trunc(track.startedAtUtcMs), track.trackId, track.title, track.artist, Math.trunc(track.durationMs), track.isJingle ? 1 : 0, track.djName],
      })),
      { sql: "DELETE FROM play_history WHERE channel_id = ? AND started_at_utc_ms < ?", params: [channelId, Math.trunc(keepFromUtcMs)] },
    ]);
  }

  async list(query: PlayHistoryQuery): Promise<readonly PlayedTrack[]> {
    const result = await this.db.query<Row>(
      `SELECT started_at_utc_ms, track_id, title, artist, duration_ms, is_jingle, dj_name FROM play_history
        WHERE channel_id = ? AND started_at_utc_ms >= ? AND started_at_utc_ms < ? AND (? = 1 OR is_jingle = 0) ORDER BY started_at_utc_ms DESC LIMIT ?`,
      [query.channelId, Math.trunc(query.fromUtcMs ?? 0), Math.trunc(query.beforeUtcMs), query.includeJingles ? 1 : 0, Math.trunc(query.limit)],
    );
    return result.rows.map((row) => ({
      startedAtUtcMs: row.started_at_utc_ms,
      trackId: row.track_id,
      title: row.title,
      artist: row.artist,
      durationMs: row.duration_ms,
      isJingle: row.is_jingle === 1,
      djName: row.dj_name,
    }));
  }
}
