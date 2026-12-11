import { SAFE_DATABASE_BATCH_SIZE, USAGE_SETTING_BOUNDS, type UsageIncrement, type UsageLimit, type UsageSettings } from "../../contracts";

/** One settings change must fit one database batch (a larger batch is rejected by the `Database` contract), so it stays atomic. */
export const MAX_SETTINGS_CHANGE_STATEMENTS = SAFE_DATABASE_BATCH_SIZE;
const MAX_SECONDS = USAGE_SETTING_BOUNDS.cacheSeconds.max;
const MAX_LIMIT = USAGE_SETTING_BOUNDS.limitValueMax;

/** Defaults when an admin has never saved settings. Limits themselves ship empty. */
export const DEFAULT_USAGE_SETTINGS: UsageSettings = {
  limitsEnabled: true,
  protectionEnabled: true,
  cacheSeconds: 30,
  flushIntervalSeconds: 10,
};

function assertSeconds(name: string, value: number, min: number): void {
  if (!Number.isInteger(value) || value < min || value > MAX_SECONDS) {
    throw new RangeError(`${name} must be a whole number of seconds between ${min} and ${MAX_SECONDS}`);
  }
}

function assertLimitValue(name: string, value: number | null): void {
  if (value === null) {
    return;
  }
  if (!Number.isInteger(value) || value < 0 || value > MAX_LIMIT) {
    throw new RangeError(`${name} must be a non-negative whole number or null`);
  }
}

export function validateUsageSettings(settings: UsageSettings): UsageSettings {
  if (typeof settings.limitsEnabled !== "boolean" || typeof settings.protectionEnabled !== "boolean") {
    throw new TypeError("Master switches must be true or false");
  }
  assertSeconds("cacheSeconds", settings.cacheSeconds, USAGE_SETTING_BOUNDS.cacheSeconds.min);
  assertSeconds("flushIntervalSeconds", settings.flushIntervalSeconds, USAGE_SETTING_BOUNDS.flushIntervalSeconds.min);
  return { ...settings };
}

export function validateUsageLimit(limit: UsageLimit): UsageLimit {
  if (limit.scope.trim() === "" || limit.provider.trim() === "" || limit.metric.trim() === "") {
    throw new RangeError("Limit scope, provider and metric must be non-empty");
  }
  assertLimitValue("softLimit", limit.softLimit);
  assertLimitValue("hardLimit", limit.hardLimit);
  if (limit.softLimit !== null && limit.hardLimit !== null && limit.softLimit > limit.hardLimit) {
    throw new RangeError("softLimit must not exceed hardLimit");
  }
  return { ...limit };
}

/** Validates increments the same way for every store. Throws before anything is written. */
export function assertValidIncrements(increments: readonly UsageIncrement[]): void {
  for (const item of increments) {
    if (!Number.isInteger(item.amount) || item.amount < 0) {
      throw new RangeError("Usage increment must be a non-negative whole number");
    }
    if (item.window !== "day" && item.window !== "month") {
      throw new RangeError("Usage window must be day or month");
    }
  }
}
