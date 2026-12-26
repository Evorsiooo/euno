import type {
  Database,
  PlanRecords,
  SqlStatement,
  UsageLimit,
  UsageSettings,
  UsageSettingsChange,
  UsageSettingsStore,
} from "../../contracts";
import { MAX_SETTINGS_CHANGE_STATEMENTS, validateUsageLimit, validateUsageSettings } from "./validate";

const SETTINGS_KEY = "usage";
const PLANS_KEY = "usage.plans";

interface SettingsRow extends Record<string, unknown> {
  readonly value_json: string;
}

interface LimitRow extends Record<string, unknown> {
  readonly scope: string;
  readonly provider: string;
  readonly metric: string;
  readonly soft_limit: number | null;
  readonly hard_limit: number | null;
  readonly enabled: number;
}

function parseSettings(json: string): UsageSettings | null {
  try {
    const raw = JSON.parse(json) as Partial<UsageSettings> | null;
    if (raw === null || typeof raw !== "object") {
      return null;
    }
    return validateUsageSettings({
      limitsEnabled: raw.limitsEnabled as boolean,
      protectionEnabled: raw.protectionEnabled as boolean,
      cacheSeconds: raw.cacheSeconds as number,
      flushIntervalSeconds: raw.flushIntervalSeconds as number,
    });
  } catch {
    return null;
  }
}

/** Admin usage settings in the app's own database (`app_settings`, `usage_limits`). */
export class SqlUsageSettingsStore implements UsageSettingsStore {
  constructor(
    private readonly db: Database,
    private readonly nowFn: () => number = Date.now,
  ) {}

  async loadSettings(): Promise<UsageSettings | null> {
    const result = await this.db.query<SettingsRow>("SELECT value_json FROM app_settings WHERE key = ?", [SETTINGS_KEY]);
    const row = result.rows[0];
    return row === undefined ? null : parseSettings(row.value_json);
  }

  async listLimits(): Promise<readonly UsageLimit[]> {
    const result = await this.db.query<LimitRow>(
      "SELECT scope, provider, metric, soft_limit, hard_limit, enabled FROM usage_limits ORDER BY scope, provider, metric",
    );
    return result.rows.map((row) => ({
      scope: row.scope,
      provider: row.provider,
      metric: row.metric,
      softLimit: row.soft_limit,
      hardLimit: row.hard_limit,
      enabled: row.enabled === 1,
    }));
  }

  async loadPlanRecords(): Promise<PlanRecords> {
    const result = await this.db.query<SettingsRow>("SELECT value_json FROM app_settings WHERE key = ?", [PLANS_KEY]);
    try {
      return (JSON.parse(result.rows[0]?.value_json ?? "{}") ?? {}) as PlanRecords;
    } catch {
      return {};
    }
  }

  /** One `batch` call, so a rejected statement rolls the whole change back. */
  async saveChange(change: UsageSettingsChange): Promise<void> {
    const now = Math.trunc(this.nowFn());
    const statements: SqlStatement[] = [];
    if (change.settings !== undefined) {
      statements.push({
        sql: `INSERT INTO app_settings (key, value_json, updated_at_utc_ms) VALUES (?, ?, ?)
              ON CONFLICT(key) DO UPDATE SET value_json = excluded.value_json, updated_at_utc_ms = excluded.updated_at_utc_ms`,
        params: [SETTINGS_KEY, JSON.stringify(validateUsageSettings(change.settings)), now],
      });
    }
    if (change.planRecords !== undefined) {
      // Merged by plan id in the statement itself, so two saves cannot drop each other's record.
      statements.push({
        sql: `INSERT INTO app_settings (key, value_json, updated_at_utc_ms) VALUES (?, ?, ?)
              ON CONFLICT(key) DO UPDATE SET value_json = json_patch(app_settings.value_json, excluded.value_json), updated_at_utc_ms = excluded.updated_at_utc_ms`,
        params: [PLANS_KEY, JSON.stringify(change.planRecords), now],
      });
    }
    for (const raw of change.upsertLimits ?? []) {
      const limit = validateUsageLimit(raw);
      statements.push({
        sql: `INSERT INTO usage_limits (scope, provider, metric, soft_limit, hard_limit, enabled, updated_at_utc_ms)
              VALUES (?, ?, ?, ?, ?, ?, ?)
              ON CONFLICT(scope, provider, metric) DO UPDATE SET soft_limit = excluded.soft_limit,
                hard_limit = excluded.hard_limit, enabled = excluded.enabled, updated_at_utc_ms = excluded.updated_at_utc_ms`,
        params: [limit.scope, limit.provider, limit.metric, limit.softLimit, limit.hardLimit, limit.enabled ? 1 : 0, now],
      });
    }
    for (const gone of change.deleteLimits ?? []) {
      statements.push({
        sql: "DELETE FROM usage_limits WHERE scope = ? AND provider = ? AND metric = ?",
        params: [gone.scope, gone.provider, gone.metric],
      });
    }
    if (statements.length > Math.min(MAX_SETTINGS_CHANGE_STATEMENTS, this.db.maxBatchSize)) {
      throw new RangeError("Too many changes in one request");
    }
    if (statements.length > 0) {
      await this.db.batch(statements);
    }
  }
}
