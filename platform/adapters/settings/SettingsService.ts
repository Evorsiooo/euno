import type { Database } from "../../contracts";
import { SETTINGS_GROUPS, SETTINGS_GROUP_KEYS, type SettingsGroup, type SettingsGroupKey, type SettingsOf } from "../../settings";

/** Thrown by `save` when the values are not acceptable. The detail is for server logs only. */
export class SettingsValidationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "SettingsValidationError";
  }
}

const KEY_PREFIX = "settings.";

interface SettingsRow extends Record<string, unknown> {
  readonly key: string;
  readonly value_json: string;
}

export interface SettingsServiceOptions {
  readonly nowFn?: () => number;
  /** Receives detail for server logs. Never shown to visitors. */
  readonly log?: (detail: string) => void;
}

type Snapshot = { readonly [K in SettingsGroupKey]: SettingsOf<K> };

export function defaultsSnapshot(): Snapshot {
  return Object.fromEntries(SETTINGS_GROUP_KEYS.map((key) => [key, SETTINGS_GROUPS[key].defaults])) as unknown as Snapshot;
}

/**
 * Reads and saves the admin setting groups (ADR 0003, decision 5), kept in the
 * app's own database (`app_settings`, key `settings.<group>`).
 *
 * - A group nobody saved, or whose saved value is damaged or out of range, gives its
 *   seed defaults, so a bad row never stops the app.
 * - A saved value may omit fields added later; the defaults fill the gap.
 * - Values are cached in memory for `server.settingsCacheSeconds` (itself a setting).
 *   `save` drops this instance's cache at once; other instances catch up within that time.
 * - If the database cannot be read or does not answer within `server.settingsReadTimeoutMs`, the
 *   last known values are kept (or the defaults on
 *   first use) and the next read tries again after the same cache time.
 */
export class SettingsService {
  private snapshot: Snapshot = defaultsSnapshot();
  /** The stored rows as read, for groups that are not built in (optional modules). */
  private stored: ReadonlyMap<string, string> = new Map();
  private loadedAtMs: number | null = null;
  private loading: Promise<void> | null = null;
  private generation = 0;
  private readonly nowFn: () => number;
  private readonly log: (detail: string) => void;

  constructor(
    private readonly db: Database,
    options: SettingsServiceOptions = {},
  ) {
    this.nowFn = options.nowFn ?? Date.now;
    this.log = options.log ?? (() => undefined);
  }

  /** The current values of one group. */
  async get<K extends SettingsGroupKey>(key: K): Promise<SettingsOf<K>> {
    await this.ensureFresh();
    return this.snapshot[key];
  }

  /**
   * The values held right now, without waiting for a read: the last loaded values, or the
   * defaults before the first load. For code that cannot wait (for example a timer length).
   */
  peek<K extends SettingsGroupKey>(key: K): SettingsOf<K> {
    return this.snapshot[key];
  }

  /** The current values of every group. */
  async getAll(): Promise<Snapshot> {
    await this.ensureFresh();
    return this.snapshot;
  }

  /** Drops the cache so the next read goes to the database. */
  invalidate(): void {
    this.generation += 1;
    this.loadedAtMs = null;
    this.loading = null;
  }

  /**
   * The current values of a group that is not one of the built-in ones (an optional module's own
   * settings). Same rules: missing or damaged values give the group's seed defaults.
   */
  async read<T>(group: SettingsGroup<T>): Promise<T> {
    await this.ensureFresh();
    return this.parseGroup(group, this.stored.get(KEY_PREFIX + group.key));
  }

  /**
   * Checks `input` against the group's rules and stores it. Throws
   * `SettingsValidationError` without writing anything when it is not acceptable.
   * `input` replaces the whole group, so it must name every field.
   */
  async save<K extends SettingsGroupKey>(key: K, input: unknown): Promise<SettingsOf<K>> {
    const saved = await this.write(SETTINGS_GROUPS[key] as unknown as SettingsGroup<SettingsOf<K>>, input);
    // This instance shows the new value at once (even to `peek`); others catch up when their cache expires.
    this.snapshot = { ...this.snapshot, [key]: saved };
    return saved;
  }

  /** `save` for a group that is not built in (see `read`). */
  async write<T>(group: SettingsGroup<T>, input: unknown): Promise<T> {
    const parsed = group.schema.safeParse(input);
    if (!parsed.success) {
      throw new SettingsValidationError(`${group.key}: ${parsed.error.issues.map((i) => i.path.join(".") || "value").join(", ")}`);
    }
    const json = JSON.stringify(parsed.data);
    await this.db.execute(
      `INSERT INTO app_settings (key, value_json, updated_at_utc_ms) VALUES (?, ?, ?)
       ON CONFLICT(key) DO UPDATE SET value_json = excluded.value_json, updated_at_utc_ms = excluded.updated_at_utc_ms`,
      [KEY_PREFIX + group.key, json, Math.trunc(this.nowFn())],
    );
    this.stored = new Map(this.stored).set(KEY_PREFIX + group.key, json);
    this.invalidate();
    return parsed.data;
  }

  private cacheMs(): number {
    return this.snapshot.server.settingsCacheSeconds * 1_000;
  }

  private async ensureFresh(): Promise<void> {
    const now = this.nowFn();
    if (this.loadedAtMs !== null && now - this.loadedAtMs < this.cacheMs()) {
      return;
    }
    this.loading ??= this.load(this.generation);
    await this.loading;
  }

  private async load(generation: number): Promise<void> {
    const startedAt = this.nowFn();
    try {
      const result = await this.withTimeout(
        this.db.query<SettingsRow>("SELECT key, value_json FROM app_settings WHERE key LIKE ?", [`${KEY_PREFIX}%`]),
      );
      if (generation !== this.generation) {
        return;
      }
      this.snapshot = this.parseRows(result.rows);
    } catch {
      this.log("settings could not be read; keeping the last known values");
    }
    if (generation === this.generation) {
      this.loadedAtMs = startedAt;
      this.loading = null;
    }
  }

  /** A read that hangs gives up after `server.settingsReadTimeoutMs`, so one stuck query cannot stall every request. */
  private withTimeout<T>(work: Promise<T>): Promise<T> {
    const ms = this.snapshot.server.settingsReadTimeoutMs;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const timeout = new Promise<never>((_, reject) => {
      timer = setTimeout(() => reject(new Error("settings read timed out")), ms);
    });
    return Promise.race([work, timeout]).finally(() => clearTimeout(timer));
  }

  private parseRows(rows: readonly SettingsRow[]): Snapshot {
    this.stored = new Map(rows.map((row) => [row.key, row.value_json] as const));
    const next: Record<string, unknown> = {};
    for (const key of SETTINGS_GROUP_KEYS) {
      next[key] = this.parseGroup<unknown>(SETTINGS_GROUPS[key], this.stored.get(KEY_PREFIX + key));
    }
    return next as unknown as Snapshot;
  }

  private parseGroup<T>(group: SettingsGroup<T>, json: string | undefined): T {
    if (json === undefined) {
      return group.defaults;
    }
    try {
      const merged = { ...(group.defaults as object), ...(JSON.parse(json) as Record<string, unknown>) };
      const parsed = group.schema.safeParse(merged);
      if (parsed.success) {
        return parsed.data;
      }
    } catch {
      // Falls through to the log line and the defaults below.
    }
    this.log(`saved ${group.key} settings are damaged; using the defaults`);
    return group.defaults;
  }
}
