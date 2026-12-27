/**
 * The one install in progress, kept in the app database so any copy of the server can carry it on. A revision number
 * stops two requests from working on it at once.
 */
import { FINISHED, type InstallJob } from "../../core/install/job";
import type { Database } from "../../platform/contracts";

export interface Stored<TData> {
  readonly job: InstallJob;
  /** What the installer needs to carry on; never shown. */
  readonly data: TData;
  /** Somebody is working on it until then. */
  readonly busyUntilUtcMs: number;
}

export interface Held<TData> {
  readonly value: Stored<TData>;
  readonly revision: number;
}

const KEY = "install.job";

export function createJobStore<TData>(database: Database, now: () => number) {
  const read = async (): Promise<Held<TData> | null> => {
    const row = (await database.query<{ value_json: string; updated_at_utc_ms: number }>("SELECT value_json, updated_at_utc_ms FROM app_settings WHERE key = ?", [KEY])).rows[0];
    return row === undefined ? null : { value: JSON.parse(row.value_json) as Stored<TData>, revision: row.updated_at_utc_ms };
  };
  /** Saves over the revision that was read. `null` when somebody else changed it first. */
  const write = async (value: Stored<TData>, over: number | null): Promise<Held<TData> | null> => {
    const revision = Math.max(now(), (over ?? 0) + 1);
    const json = JSON.stringify(value);
    const done =
      over === null
        ? await database.execute("INSERT OR IGNORE INTO app_settings (key, value_json, updated_at_utc_ms) VALUES (?, ?, ?)", [KEY, json, revision])
        : await database.execute("UPDATE app_settings SET value_json = ?, updated_at_utc_ms = ? WHERE key = ? AND updated_at_utc_ms = ?", [json, revision, KEY, over]);
    return done.rowsWritten > 0 ? { value, revision } : null;
  };
  /** A new install, unless one is still being worked on. */
  const start = async (job: InstallJob, data: TData): Promise<boolean> => {
    const held = await read();
    if (held !== null && !FINISHED.has(held.value.job.stage) && held.value.job.stage !== "building") return false;
    return (await write({ job, data, busyUntilUtcMs: 0 }, held?.revision ?? null)) !== null;
  };
  const clear = async (): Promise<void> => {
    await database.execute("DELETE FROM app_settings WHERE key = ?", [KEY]);
  };
  return { read, write, start, clear };
}

export type JobStore<TData> = ReturnType<typeof createJobStore<TData>>;
