import type { Database, NewStoredObject, ReplayVoiceFile } from "../../contracts";

/** One query carries at most this many values on the smallest supported database. */
const MOST_VALUES = 90;

interface Row extends Record<string, unknown> {
  readonly stored_object_id: string;
  readonly target_id: string;
  readonly object_key: string;
}

export interface NewReplayVoice {
  readonly pendingId: string;
  readonly object: NewStoredObject;
  readonly replayId: string;
  readonly atMs: number;
  readonly durationMs: number;
}

/** The voice files of replays (`replay_voice` over `stored_objects`). */
export class SqlReplayVoiceStore {
  constructor(private readonly db: Database) {}

  async count(replayId: string): Promise<number> {
    const result = await this.db.query<{ total: number } & Record<string, unknown>>("SELECT COUNT(*) AS total FROM replay_voice WHERE replay_id = ?", [replayId]);
    return Number(result.rows[0]?.total ?? 0);
  }

  /** False when the replay has been deleted meanwhile: nothing is noted, and the caller removes the file. */
  async add(voice: NewReplayVoice): Promise<boolean> {
    const { object, replayId } = voice;
    const results = await this.db.batch([
      {
        sql: "INSERT INTO stored_objects (id, target_id, object_key, content_hash_sha256, bytes, content_type, ref_count, created_at_utc_ms) SELECT ?, ?, ?, ?, ?, ?, 1, ? FROM replays WHERE id = ?",
        params: [object.id, object.targetId, object.objectKey, object.hash, object.bytes, object.contentType, object.createdAtUtcMs, replayId],
      },
      {
        sql: "INSERT INTO replay_voice (id, replay_id, at_ms, duration_ms, stored_object_id) SELECT ?, ?, ?, ?, id FROM stored_objects WHERE id = ?",
        params: [object.id, replayId, Math.trunc(voice.atMs), Math.trunc(voice.durationMs), object.id],
      },
      { sql: "DELETE FROM pending_uploads WHERE id = ?", params: [voice.pendingId] },
    ]);
    return (results[0]?.rowsWritten ?? 0) > 0;
  }

  /** All of a replay's files with their places, in order. */
  async placed(replayId: string): Promise<readonly (ReplayVoiceFile & { readonly atMs: number; readonly durationMs: number })[]> {
    const result = await this.db.query<Row & { readonly at_ms: number; readonly duration_ms: number }>(
      "SELECT v.stored_object_id, v.at_ms, v.duration_ms, o.target_id, o.object_key FROM replay_voice v JOIN stored_objects o ON o.id = v.stored_object_id WHERE v.replay_id = ? ORDER BY v.at_ms",
      [replayId],
    );
    return result.rows.map((row) => ({ storedObjectId: row.stored_object_id, targetId: row.target_id, objectKey: row.object_key, atMs: Number(row.at_ms), durationMs: Number(row.duration_ms) }));
  }

  /** Up to `limit` of a replay's files. */
  async files(replayId: string, limit: number): Promise<readonly ReplayVoiceFile[]> {
    const result = await this.db.query<Row>(
      "SELECT v.stored_object_id, o.target_id, o.object_key FROM replay_voice v JOIN stored_objects o ON o.id = v.stored_object_id WHERE v.replay_id = ? ORDER BY v.at_ms LIMIT ?",
      [replayId, limit],
    );
    return result.rows.map((row) => ({ storedObjectId: row.stored_object_id, targetId: row.target_id, objectKey: row.object_key }));
  }

  /** Forgets files that are gone from storage, in two statements however many there are. */
  async forget(storedObjectIds: readonly string[]): Promise<void> {
    for (let from = 0; from < storedObjectIds.length; from += MOST_VALUES) {
      const part = storedObjectIds.slice(from, from + MOST_VALUES);
      const places = part.map(() => "?").join(", ");
      await this.db.batch([
        { sql: `DELETE FROM replay_voice WHERE stored_object_id IN (${places})`, params: part },
        { sql: `DELETE FROM stored_objects WHERE id IN (${places})`, params: part },
      ]);
    }
  }
}
