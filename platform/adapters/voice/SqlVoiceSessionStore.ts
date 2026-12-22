import type { Database } from "../../contracts";
import type { VoiceSessionState } from "./VoiceRouter";

/** One stored show with the counter a save must quote. */
export interface StoredVoiceSession {
  readonly state: VoiceSessionState;
  readonly version: number;
  readonly updatedAtUtcMs: number;
}

interface Row extends Record<string, unknown> {
  readonly state_json: string;
  readonly version: number;
  readonly updated_at_utc_ms: number;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** Reads the stored JSON back into a state, or `null` for anything that is not one (a damaged row counts as no show). */
function parseState(json: string): VoiceSessionState | null {
  let value: unknown;
  try {
    value = JSON.parse(json);
  } catch {
    return null;
  }
  if (!isRecord(value) || !isRecord(value.rooms) || !Array.isArray(value.usedProviderIds)) return null;
  const { channelId, sessionId, activeProviderId } = value;
  if (typeof channelId !== "string" || typeof sessionId !== "string") return null;
  if (activeProviderId !== null && typeof activeProviderId !== "string") return null;
  const used = value.usedProviderIds.filter((id): id is string => typeof id === "string");
  const rooms: Record<string, string> = {};
  for (const [provider, room] of Object.entries(value.rooms)) {
    if (typeof room === "string") rooms[provider] = room;
  }
  const { leaseEpoch } = value;
  const state = { channelId, sessionId, activeProviderId, usedProviderIds: used, rooms };
  return typeof leaseEpoch === "number" ? { ...state, leaseEpoch } : state;
}

/**
 * Keeps each channel's live voice show in the app database, so every instance of the app sees the
 * same room references. Every write is a compare-and-set on `version` (one conditional statement),
 * so concurrent requests cannot both open a room for one show.
 */
export class SqlVoiceSessionStore {
  constructor(private readonly db: Database) {}

  async load(channelId: string): Promise<StoredVoiceSession | null> {
    const result = await this.db.query<Row>(
      "SELECT state_json, version, updated_at_utc_ms FROM voice_sessions WHERE channel_id = ?",
      [channelId],
    );
    const row = result.rows[0];
    if (row === undefined) return null;
    const state = parseState(row.state_json);
    if (state === null) {
      // A damaged row would block every later save, so it is dropped: the show starts again.
      await this.db.execute("DELETE FROM voice_sessions WHERE channel_id = ? AND version = ?", [channelId, row.version]);
      return null;
    }
    return { state, version: row.version, updatedAtUtcMs: row.updated_at_utc_ms };
  }

  /**
   * Saves `state`. `expectedVersion` is the version that was read, or `null` for "there was no
   * show". Resolves `false` when someone else saved first (nothing is written); the caller reads again.
   */
  async save(state: VoiceSessionState, expectedVersion: number | null, nowUtcMs: number): Promise<boolean> {
    const json = JSON.stringify(state);
    const result =
      expectedVersion === null
        ? await this.db.execute(
            `INSERT INTO voice_sessions (channel_id, state_json, version, updated_at_utc_ms) VALUES (?, ?, 1, ?)
             ON CONFLICT(channel_id) DO NOTHING`,
            [state.channelId, json, nowUtcMs],
          )
        : await this.db.execute(
            `UPDATE voice_sessions SET state_json = ?, version = version + 1, updated_at_utc_ms = ?
             WHERE channel_id = ? AND version = ?`,
            [json, nowUtcMs, state.channelId, expectedVersion],
          );
    return result.rowsWritten > 0;
  }

  /**
   * Forgets a channel's show, but only the version the caller read. Resolves `false` when someone
   * saved or removed it first, so a late cleanup can never delete a newer show. A damaged row is
   * removed without a version (nobody can read it, so nobody can hold its version).
   */
  async remove(channelId: string, expectedVersion: number): Promise<boolean> {
    const result = await this.db.execute("DELETE FROM voice_sessions WHERE channel_id = ? AND version = ?", [channelId, expectedVersion]);
    return result.rowsWritten > 0;
  }
}
