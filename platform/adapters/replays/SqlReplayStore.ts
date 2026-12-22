import type { Database, NewReplay, Replay, ReplayDeskEvent, ReplayEdit, ReplayTrack } from "../../contracts";

interface Row extends Record<string, unknown> {
  readonly id: string;
  readonly channel_id: string;
  readonly host_user_id: string;
  readonly host_name: string;
  readonly title: string;
  readonly description: string;
  readonly started_at_utc_ms: number;
  readonly seen_at_utc_ms: number;
  readonly ended_at_utc_ms: number | null;
  readonly published: number;
  readonly allow_jumping: number;
}

const COLUMNS = "id, channel_id, host_user_id, host_name, title, description, started_at_utc_ms, seen_at_utc_ms, ended_at_utc_ms, published, allow_jumping";

const toReplay = (row: Row): Replay => ({
  id: row.id,
  channelId: row.channel_id,
  hostUserId: row.host_user_id,
  hostName: row.host_name,
  title: row.title,
  description: row.description,
  startedAtUtcMs: row.started_at_utc_ms,
  seenAtUtcMs: row.seen_at_utc_ms,
  endedAtUtcMs: row.ended_at_utc_ms,
  published: row.published === 1,
  allowJumping: row.allow_jumping === 1,
});

/** The record of each live show, in the app's own database. */
export class SqlReplayStore {
  constructor(private readonly db: Database) {}

  async add(replay: NewReplay): Promise<void> {
    await this.db.execute(
      `INSERT INTO replays (id, channel_id, host_user_id, host_name, title, description, started_at_utc_ms, seen_at_utc_ms, tracks_json, published, allow_jumping)
       VALUES (?, ?, ?, ?, ?, '', ?, ?, '[]', 0, 1)`,
      [replay.id, replay.channelId, replay.hostUserId, replay.hostName, replay.title, replay.startedAtUtcMs, replay.startedAtUtcMs],
    );
  }

  /** The DJ of the channel's running show is still there. */
  async seen(channelId: string, hostUserId: string, nowUtcMs: number): Promise<void> {
    await this.db.execute("UPDATE replays SET seen_at_utc_ms = ? WHERE channel_id = ? AND host_user_id = ? AND ended_at_utc_ms IS NULL", [nowUtcMs, channelId, hostUserId]);
  }

  /** Shows not yet closed: of one channel, or of all. */
  async open(channelId: string | null): Promise<readonly Replay[]> {
    const result = await this.db.query<Row>(`SELECT ${COLUMNS} FROM replays WHERE ended_at_utc_ms IS NULL AND (? IS NULL OR channel_id = ?)`, [channelId, channelId]);
    return result.rows.map(toReplay);
  }

  async close(id: string, endedAtUtcMs: number, tracks: readonly ReplayTrack[]): Promise<void> {
    await this.db.execute("UPDATE replays SET ended_at_utc_ms = ?, tracks_json = ? WHERE id = ? AND ended_at_utc_ms IS NULL", [endedAtUtcMs, JSON.stringify(tracks), id]);
  }

  async get(id: string): Promise<Replay | null> {
    const result = await this.db.query<Row>(`SELECT ${COLUMNS} FROM replays WHERE id = ?`, [id]);
    const row = result.rows[0];
    return row === undefined ? null : toReplay(row);
  }

  /** Newest first. `hostUserId` null lists everyone's. */
  async list(channelId: string, hostUserId: string | null, limit: number, beforeUtcMs: number): Promise<readonly Replay[]> {
    const result = await this.db.query<Row>(
      `SELECT ${COLUMNS} FROM replays WHERE channel_id = ? AND started_at_utc_ms < ? AND (? IS NULL OR host_user_id = ?) ORDER BY started_at_utc_ms DESC LIMIT ?`,
      [channelId, beforeUtcMs, hostUserId, hostUserId, limit],
    );
    return result.rows.map(toReplay);
  }

  /** What listeners may see: finished and published shows, newest first. */
  async listPublished(channelId: string, limit: number, beforeUtcMs: number): Promise<readonly Replay[]> {
    const result = await this.db.query<Row>(
      `SELECT ${COLUMNS} FROM replays WHERE channel_id = ? AND published = 1 AND ended_at_utc_ms IS NOT NULL AND started_at_utc_ms < ? ORDER BY started_at_utc_ms DESC LIMIT ?`,
      [channelId, beforeUtcMs, limit],
    );
    return result.rows.map(toReplay);
  }

  /** The tracks noted when the show ended. A damaged record reads as none. */
  async tracks(id: string): Promise<readonly ReplayTrack[]> {
    const result = await this.db.query<{ tracks_json: string } & Record<string, unknown>>("SELECT tracks_json FROM replays WHERE id = ?", [id]);
    try {
      const parsed: unknown = JSON.parse(result.rows[0]?.tracks_json ?? "[]");
      return Array.isArray(parsed) ? (parsed as ReplayTrack[]) : [];
    } catch {
      return [];
    }
  }

  async edit(id: string, edit: ReplayEdit): Promise<void> {
    const flag = (value: boolean | undefined): number | null => (value === undefined ? null : Number(value));
    await this.db.execute(
      "UPDATE replays SET title = COALESCE(?, title), description = COALESCE(?, description), published = COALESCE(?, published), allow_jumping = COALESCE(?, allow_jumping) WHERE id = ?",
      [edit.title ?? null, edit.description ?? null, flag(edit.published), flag(edit.allowJumping), id],
    );
  }

  /**
   * Keeps one desk event, from the show's first `max` commands, so no row is read to count them. Past that, one last
   * entry stops the decks, so the replay does not leave one playing. A second copy of a command changes nothing.
   */
  async addDesk(id: string, seq: number, event: ReplayDeskEvent, max: number): Promise<void> {
    if (max <= 0) return;
    const kept: ReplayDeskEvent = seq <= max ? event : { atMs: event.atMs, type: "broadcast.end", payload: {} };
    await this.db.execute("INSERT OR IGNORE INTO replay_desk (replay_id, seq, at_ms, event_json) VALUES (?, ?, ?, ?)", [id, Math.min(seq, max + 1), event.atMs, JSON.stringify(kept)]);
  }

  /** The desk events in the order they were made. A damaged one is left out. */
  async desk(id: string): Promise<readonly ReplayDeskEvent[]> {
    const result = await this.db.query<{ event_json: string } & Record<string, unknown>>("SELECT event_json FROM replay_desk WHERE replay_id = ? ORDER BY seq", [id]);
    return result.rows.flatMap((row) => {
      try {
        return [JSON.parse(row.event_json) as ReplayDeskEvent];
      } catch {
        return [];
      }
    });
  }

  async remove(id: string): Promise<void> {
    await this.db.execute("DELETE FROM replay_desk WHERE replay_id = ?", [id]);
    await this.db.execute("DELETE FROM replays WHERE id = ?", [id]);
  }
}
