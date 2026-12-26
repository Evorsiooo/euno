import type {
  PlanRecords,
  UsageLimit,
  UsageSettings,
  UsageSettingsChange,
  UsageSettingsStore,
} from "../../contracts";
import { MAX_SETTINGS_CHANGE_STATEMENTS, validateUsageLimit, validateUsageSettings } from "./validate";

function limitKey(limit: Pick<UsageLimit, "scope" | "provider" | "metric">): string {
  return [limit.scope, limit.provider, limit.metric].join("\u0000");
}

function assertChangeSize(change: UsageSettingsChange): void {
  const total = (change.settings === undefined ? 0 : 1) + (change.upsertLimits?.length ?? 0) + (change.deleteLimits?.length ?? 0);
  if (total > MAX_SETTINGS_CHANGE_STATEMENTS) {
    throw new RangeError("Too many changes in one request");
  }
}

/** In-memory settings store for tests and single-process use. */
export class MemoryUsageSettingsStore implements UsageSettingsStore {
  private settings: UsageSettings | null = null;
  private planRecords: PlanRecords = {};
  private readonly limits = new Map<string, UsageLimit>();

  loadSettings(): Promise<UsageSettings | null> {
    return Promise.resolve(this.settings === null ? null : { ...this.settings });
  }

  listLimits(): Promise<readonly UsageLimit[]> {
    return Promise.resolve([...this.limits.values()].map((limit) => ({ ...limit })));
  }

  loadPlanRecords(): Promise<PlanRecords> {
    return Promise.resolve(this.planRecords);
  }

  async saveChange(change: UsageSettingsChange): Promise<void> {
    assertChangeSize(change);
    // Validate everything first so a bad entry changes nothing (atomic like the SQL store).
    const settings = change.settings === undefined ? null : validateUsageSettings(change.settings);
    const upserts = (change.upsertLimits ?? []).map(validateUsageLimit);
    if (settings !== null) {
      this.settings = settings;
    }
    this.planRecords = { ...this.planRecords, ...change.planRecords };
    for (const limit of upserts) {
      this.limits.set(limitKey(limit), limit);
    }
    for (const gone of change.deleteLimits ?? []) {
      this.limits.delete(limitKey(gone));
    }
  }
}
