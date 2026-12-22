import type { Database } from "../../contracts";
import type { StudioCommandLogState } from "../../../core/studio/protocolTypes";

/** One saved studio session: the log (with its snapshot), the highest lease epoch that wrote, and the save counter. */
export interface StoredStudioSession {
  readonly state: StudioCommandLogState;
  readonly epoch: number;
  readonly version: number;
}

/** `saved`: written. `conflict`: someone else saved first, read again. `fenced`: a newer lease epoch has written, this holder is stale. */
export type StudioSaveResult = "saved" | "conflict" | "fenced";

interface Row extends Record<string, unknown> {
  readonly log_json: string;
  readonly epoch: number;
  readonly version: number;
}

function parseLog(json: string): StudioCommandLogState | null {
  try {
    const value: unknown = JSON.parse(json);
    if (typeof value !== "object" || value === null) return null;
    const v = value as Partial<StudioCommandLogState>;
    const ok =
      typeof v.channelId === "string" &&
      typeof v.sessionId === "string" &&
      Number.isSafeInteger(v.lastSeq) &&
      Number.isSafeInteger(v.maxEntries) &&
      Array.isArray(v.entries) &&
      typeof v.snapshot === "object" &&
      v.snapshot !== null;
    return ok ? (value as StudioCommandLogState) : null;
  } catch {
    return null;
  }
}

/**
 * The command log of each channel's current live studio session, kept in the app database
 * (`studio_sessions`, migration 0013). Every save is a compare-and-set on `version`, so any number of
 * app instances can serve one show. The save also checks the lease epoch (a fencing token): a write
 * whose epoch is lower than the highest one stored is refused, so a holder that lost the lease
 * cannot write late, whatever its timing.
 */
export class SqlStudioSessionStore {
  constructor(private readonly db: Database) {}

  /** The channels a session is kept for: one row each. */
  async channelIds(): Promise<readonly string[]> {
    const result = await this.db.query<{ channel_id: string } & Record<string, unknown>>("SELECT channel_id FROM studio_sessions", []);
    return result.rows.map((row) => row.channel_id);
  }

  async load(channelId: string): Promise<StoredStudioSession | null> {
    const result = await this.db.query<Row>(
      "SELECT log_json, epoch, version FROM studio_sessions WHERE channel_id = ?",
      [channelId],
    );
    const row = result.rows[0];
    if (row === undefined) return null;
    const state = parseLog(row.log_json);
    if (state === null) {
      // A damaged row would block every later save, so it is dropped: the next start begins a new session.
      await this.db.execute("DELETE FROM studio_sessions WHERE channel_id = ? AND version = ?", [channelId, row.version]);
      return null;
    }
    return { state, epoch: row.epoch, version: row.version };
  }

  /**
   * Saves `state`. `expectedVersion` is the version that was read, or `null` for "there was no
   * session". Nothing is written unless the version still matches and `epoch` is not older than the stored one.
   */
  async save(
    state: StudioCommandLogState,
    epoch: number,
    expectedVersion: number | null,
    nowUtcMs: number,
  ): Promise<StudioSaveResult> {
    const json = JSON.stringify(state);
    const result =
      expectedVersion === null
        ? await this.db.execute(
            `INSERT INTO studio_sessions (channel_id, session_id, log_json, epoch, version, updated_at_utc_ms)
             VALUES (?, ?, ?, ?, 1, ?) ON CONFLICT(channel_id) DO NOTHING`,
            [state.channelId, state.sessionId, json, epoch, nowUtcMs],
          )
        : await this.db.execute(
            `UPDATE studio_sessions
             SET session_id = ?, log_json = ?, epoch = ?, version = version + 1, updated_at_utc_ms = ?
             WHERE channel_id = ? AND version = ? AND epoch <= ?`,
            [state.sessionId, json, epoch, nowUtcMs, state.channelId, expectedVersion, epoch],
          );
    if (result.rowsWritten > 0) return "saved";
    // Nothing written: a newer epoch, or just a lost race. Read the epoch to tell them apart.
    const current = await this.db.query<Row>("SELECT log_json, epoch, version FROM studio_sessions WHERE channel_id = ?", [state.channelId]);
    const row = current.rows[0];
    return row !== undefined && row.epoch > epoch ? "fenced" : "conflict";
  }
}
