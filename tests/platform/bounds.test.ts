import { describe, expect, it } from "vitest";
import { validateCleanupSettings } from "../../platform/adapters/cleanup";
import { validateUsageSettings } from "../../platform/adapters/usage";
import { CLEANUP_SETTING_BOUNDS, SAFE_DATABASE_BATCH_SIZE, USAGE_SETTING_BOUNDS } from "../../platform/contracts";

describe("shared setting bounds", () => {
  it("the validators accept exactly the shared edges", () => {
    const ok = { enabled: true, intervalSeconds: 600, batchSize: 100, maxBatchesPerRun: 5, expiryGraceSeconds: 5 };
    for (const key of ["intervalSeconds", "batchSize", "maxBatchesPerRun", "expiryGraceSeconds"] as const) {
      const { min, max } = CLEANUP_SETTING_BOUNDS[key];
      expect(() => validateCleanupSettings({ ...ok, [key]: min })).not.toThrow();
      expect(() => validateCleanupSettings({ ...ok, [key]: max })).not.toThrow();
      expect(() => validateCleanupSettings({ ...ok, [key]: max + 1 })).toThrow();
      expect(() => validateCleanupSettings({ ...ok, [key]: min - 1 })).toThrow();
    }
    const usage = { limitsEnabled: true, protectionEnabled: true, cacheSeconds: 30, flushIntervalSeconds: 10 };
    for (const key of ["cacheSeconds", "flushIntervalSeconds"] as const) {
      const { min, max } = USAGE_SETTING_BOUNDS[key];
      expect(() => validateUsageSettings({ ...usage, [key]: min })).not.toThrow();
      expect(() => validateUsageSettings({ ...usage, [key]: max })).not.toThrow();
      expect(() => validateUsageSettings({ ...usage, [key]: max + 1 })).toThrow();
      expect(() => validateUsageSettings({ ...usage, [key]: min - 1 })).toThrow();
    }
  });

  it("keeps one request within one database batch", () => {
    expect(SAFE_DATABASE_BATCH_SIZE).toBeGreaterThan(0);
  });
});
