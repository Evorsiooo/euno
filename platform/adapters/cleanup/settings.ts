import { CLEANUP_SETTING_BOUNDS as BOUNDS, type Database } from "../../contracts";

/**
 * Admin settings for lazy cleanup (ADR 0003, decision 6). Stored as one JSON
 * value in `app_settings`; the values below are only the defaults until an
 * admin saves their own.
 */
export interface CleanupSettings {
  /** Master switch. Off means no sweep ever runs. */
  readonly enabled: boolean;
  /** Least time between two sweeps across the whole app. */
  readonly intervalSeconds: number;
  /** Expired upload rows handled per chunk. */
  readonly batchSize: number;
  /** Most chunks one sweep handles, so one request's background work stays small. */
  readonly maxBatchesPerRun: number;
  /** Extra time an upload reservation survives past its expiry. */
  readonly expiryGraceSeconds: number;
}

export const DEFAULT_CLEANUP_SETTINGS: CleanupSettings = {
  enabled: true,
  intervalSeconds: 600,
  batchSize: 100,
  maxBatchesPerRun: 5,
  expiryGraceSeconds: 5,
};

/** Safety bounds (`CLEANUP_SETTING_BOUNDS`, shared with the admin route) so a typo cannot disable cleanup in practice or flood the database. */

function boundedInt(value: unknown, min: number, max: number, name: string): number {
  if (typeof value !== "number" || !Number.isInteger(value) || value < min || value > max) {
    throw new RangeError(`${name} must be a whole number from ${min} to ${max}`);
  }
  return value;
}

/** Returns a clean copy or throws `RangeError`. Used for saves; loads fall back to defaults instead. */
export function validateCleanupSettings(raw: CleanupSettings): CleanupSettings {
  if (typeof raw.enabled !== "boolean") {
    throw new RangeError("enabled must be true or false");
  }
  return {
    enabled: raw.enabled,
    intervalSeconds: boundedInt(raw.intervalSeconds, BOUNDS.intervalSeconds.min, BOUNDS.intervalSeconds.max, "intervalSeconds"),
    batchSize: boundedInt(raw.batchSize, BOUNDS.batchSize.min, BOUNDS.batchSize.max, "batchSize"),
    maxBatchesPerRun: boundedInt(raw.maxBatchesPerRun, BOUNDS.maxBatchesPerRun.min, BOUNDS.maxBatchesPerRun.max, "maxBatchesPerRun"),
    expiryGraceSeconds: boundedInt(raw.expiryGraceSeconds, BOUNDS.expiryGraceSeconds.min, BOUNDS.expiryGraceSeconds.max, "expiryGraceSeconds"),
  };
}

export interface CleanupSettingsStore {
  load(): Promise<CleanupSettings>;
  save(settings: CleanupSettings): Promise<void>;
}

const SETTINGS_KEY = "cleanup";

interface SettingsRow extends Record<string, unknown> {
  readonly value_json: string;
}

function parseStored(json: string): CleanupSettings {
  try {
    return validateCleanupSettings({ ...DEFAULT_CLEANUP_SETTINGS, ...(JSON.parse(json) as Partial<CleanupSettings>) });
  } catch {
    // A damaged or out-of-range saved value must not stop cleanup or the app: use the defaults.
    return DEFAULT_CLEANUP_SETTINGS;
  }
}

/** Cleanup settings in the app's own database (`app_settings`). */
export class SqlCleanupSettingsStore implements CleanupSettingsStore {
  constructor(
    private readonly db: Database,
    private readonly nowFn: () => number = Date.now,
  ) {}

  async load(): Promise<CleanupSettings> {
    const result = await this.db.query<SettingsRow>("SELECT value_json FROM app_settings WHERE key = ?", [SETTINGS_KEY]);
    const row = result.rows[0];
    return row === undefined ? DEFAULT_CLEANUP_SETTINGS : parseStored(row.value_json);
  }

  async save(settings: CleanupSettings): Promise<void> {
    await this.db.execute(
      `INSERT INTO app_settings (key, value_json, updated_at_utc_ms) VALUES (?, ?, ?)
       ON CONFLICT(key) DO UPDATE SET value_json = excluded.value_json, updated_at_utc_ms = excluded.updated_at_utc_ms`,
      [SETTINGS_KEY, JSON.stringify(validateCleanupSettings(settings)), Math.trunc(this.nowFn())],
    );
  }
}
