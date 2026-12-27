/**
 * The last answer the update check got, kept in the app database. Every copy of the server reads the same one, and a
 * check that fails can still say what was last known. It is not an admin setting.
 */
import type { Database, ReleaseInfo } from "../platform/contracts";

export interface KeptRelease {
  /** What was asked: another repository or notes length makes the answer useless. */
  readonly key: string;
  /** The version that asked: after an update the answer is asked for again. */
  readonly askedBy: string;
  readonly atUtcMs: number;
  readonly release: ReleaseInfo | "none";
}

export interface ReleaseStore {
  read(): Promise<KeptRelease | null>;
  write(kept: KeptRelease): Promise<void>;
}

const KEY = "updates.latest";

export function createReleaseStore(database: Database): ReleaseStore {
  return {
    async read() {
      const row = (await database.query<{ value_json: string }>("SELECT value_json FROM app_settings WHERE key = ?", [KEY])).rows[0];
      return row === undefined ? null : (JSON.parse(row.value_json) as KeptRelease);
    },
    async write(kept) {
      await database.execute(
        "INSERT INTO app_settings (key, value_json, updated_at_utc_ms) VALUES (?, ?, ?) ON CONFLICT(key) DO UPDATE SET value_json = excluded.value_json, updated_at_utc_ms = excluded.updated_at_utc_ms",
        [KEY, JSON.stringify(kept), kept.atUtcMs],
      );
    },
  };
}
