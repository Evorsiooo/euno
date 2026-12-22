import type { ShowRepeat } from "../../../core";
import type { Database, ScheduleSnapshot, ScheduleStore, StoredShow } from "../../contracts";

interface ShowRow extends Record<string, unknown> {
  readonly id: string;
  readonly title: string;
  readonly description: string;
  readonly dj_ids_json: string;
  readonly start_date: string;
  readonly start_time: string;
  readonly duration_minutes: number;
  readonly repeat: string;
  readonly until_date: string | null;
  readonly skip_dates_json: string;
  readonly playlist_id: string | null;
  readonly created_at_utc_ms: number;
}

const COLUMNS = "id, title, description, dj_ids_json, start_date, start_time, duration_minutes, repeat, until_date, skip_dates_json, playlist_id, created_at_utc_ms";

function stringList(json: string): readonly string[] {
  try {
    const value: unknown = JSON.parse(json);
    return Array.isArray(value) ? value.filter((item): item is string => typeof item === "string") : [];
  } catch {
    return [];
  }
}

function toShow(row: ShowRow): StoredShow {
  return {
    id: row.id,
    title: row.title,
    description: row.description,
    djIds: stringList(row.dj_ids_json),
    startDate: row.start_date,
    startTime: row.start_time,
    durationMinutes: row.duration_minutes,
    repeat: row.repeat as ShowRepeat,
    untilDate: row.until_date,
    skipDates: stringList(row.skip_dates_json),
    playlistId: row.playlist_id,
    createdAtUtcMs: row.created_at_utc_ms,
  };
}

const DEFAULT_CHANNEL = "default";

/** The first statement of every write: moves the revision on only if the caller saw the current one. */
const GUARD = "UPDATE schedule_state SET revision = revision + 1, last_token = ? WHERE id = 1 AND revision = ?";
const STILL_MINE = "EXISTS (SELECT 1 FROM schedule_state WHERE id = 1 AND last_token = ?)";

/** The show schedule in the app's own database (`shows` and `schedule_state`). */
export class SqlScheduleStore implements ScheduleStore {
  constructor(private readonly db: Database) {}

  async read(channelId: string | null = DEFAULT_CHANNEL): Promise<ScheduleSnapshot> {
    // Revision first: a write that lands between the two reads only makes this snapshot look older, so its writes are refused.
    const state = await this.db.query<{ revision: number }>("SELECT revision FROM schedule_state WHERE id = 1");
    const rows = await this.db.query<ShowRow>(
      `SELECT ${COLUMNS} FROM shows${channelId === null ? "" : " WHERE channel_id = ?"} ORDER BY created_at_utc_ms, id`,
      channelId === null ? [] : [channelId],
    );
    return { revision: state.rows[0]?.revision ?? 0, shows: rows.rows.map(toShow) };
  }

  async save(show: StoredShow, expectedRevision: number, channelId: string = DEFAULT_CHANNEL): Promise<boolean> {
    const token = crypto.randomUUID();
    const [guard] = await this.db.batch([
      { sql: GUARD, params: [token, expectedRevision] },
      {
        sql: `INSERT OR REPLACE INTO shows (${COLUMNS}, channel_id) SELECT ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ? WHERE ${STILL_MINE}`,
        params: [
          show.id,
          show.title,
          show.description,
          JSON.stringify(show.djIds),
          show.startDate,
          show.startTime,
          show.durationMinutes,
          show.repeat,
          show.untilDate,
          JSON.stringify(show.skipDates),
          show.playlistId,
          Math.trunc(show.createdAtUtcMs),
          channelId,
          token,
        ],
      },
    ]);
    return (guard?.rowsWritten ?? 0) > 0;
  }

  async remove(id: string, expectedRevision: number): Promise<boolean> {
    const token = crypto.randomUUID();
    const [guard] = await this.db.batch([
      { sql: GUARD, params: [token, expectedRevision] },
      { sql: `DELETE FROM shows WHERE id = ? AND ${STILL_MINE}`, params: [id, token] },
    ]);
    return (guard?.rowsWritten ?? 0) > 0;
  }
}
