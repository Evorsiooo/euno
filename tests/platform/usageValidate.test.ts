import { describe, expect, it } from "vitest";
import {
  DEFAULT_USAGE_SETTINGS,
  assertValidIncrements,
  currentWindowKeys,
  usageWindowKey,
  validateUsageLimit,
  validateUsageSettings,
} from "../../platform/adapters/usage";
import type { UsageIncrement, UsageLimit, UsageSettings } from "../../platform/contracts";
import { limit, settings } from "./usageHelpers";

describe("validateUsageSettings", () => {
  it("accepts the defaults and the edges of every timing, and returns a copy", () => {
    expect(validateUsageSettings(DEFAULT_USAGE_SETTINGS)).toEqual(DEFAULT_USAGE_SETTINGS);
    expect(validateUsageSettings(DEFAULT_USAGE_SETTINGS)).not.toBe(DEFAULT_USAGE_SETTINGS);
    expect(() => validateUsageSettings(settings({ cacheSeconds: 0, flushIntervalSeconds: 1 }))).not.toThrow();
    expect(() => validateUsageSettings(settings({ cacheSeconds: 86_400, flushIntervalSeconds: 86_400 }))).not.toThrow();
  });

  it("names the field that is out of range", () => {
    expect(() => validateUsageSettings(settings({ cacheSeconds: -1 }))).toThrow(/cacheSeconds .* between 0 and 86400/);
    expect(() => validateUsageSettings(settings({ cacheSeconds: 86_401 }))).toThrow(/cacheSeconds/);
    expect(() => validateUsageSettings(settings({ flushIntervalSeconds: 0 }))).toThrow(/flushIntervalSeconds .* between 1 and 86400/);
    expect(() => validateUsageSettings(settings({ flushIntervalSeconds: 1.5 }))).toThrow(/flushIntervalSeconds/);
  });

  it("needs both master switches to be real booleans", () => {
    const bad = (patch: Partial<Record<keyof UsageSettings, unknown>>) => ({ ...DEFAULT_USAGE_SETTINGS, ...patch }) as UsageSettings;
    expect(() => validateUsageSettings(bad({ limitsEnabled: "yes" }))).toThrow(TypeError);
    expect(() => validateUsageSettings(bad({ protectionEnabled: 1 }))).toThrow(TypeError);
    expect(() => validateUsageSettings(bad({ limitsEnabled: undefined }))).toThrow(TypeError);
    expect(() => validateUsageSettings(settings({ limitsEnabled: false, protectionEnabled: false }))).not.toThrow();
  });
});

describe("validateUsageLimit", () => {
  it("accepts null, zero, equal soft and hard, and the largest safe integer", () => {
    for (const ok of [
      limit({ softLimit: null, hardLimit: null }), limit({ softLimit: 0, hardLimit: 0 }), limit({ softLimit: 5, hardLimit: 5 }),
      limit({ softLimit: null, hardLimit: Number.MAX_SAFE_INTEGER }), limit({ softLimit: 9, hardLimit: null }),
    ]) {
      expect(validateUsageLimit(ok)).toEqual(ok);
    }
    expect(validateUsageLimit(limit())).not.toBe(limit());
  });

  it("names the value that is wrong", () => {
    expect(() => validateUsageLimit(limit({ softLimit: -1 }))).toThrow(/softLimit must be a non-negative whole number or null/);
    expect(() => validateUsageLimit(limit({ hardLimit: -1 }))).toThrow(/hardLimit/);
    expect(() => validateUsageLimit(limit({ hardLimit: 0.5, softLimit: null }))).toThrow(/hardLimit/);
    expect(() => validateUsageLimit(limit({ hardLimit: Number.MAX_SAFE_INTEGER + 2, softLimit: null }))).toThrow(/hardLimit/);
    expect(() => validateUsageLimit(limit({ hardLimit: Number.POSITIVE_INFINITY, softLimit: null }))).toThrow(/hardLimit/);
    expect(() => validateUsageLimit(limit({ softLimit: 11, hardLimit: 10 }))).toThrow(/softLimit must not exceed hardLimit/);
  });

  it("rejects an empty or blank scope, provider or metric, each on its own", () => {
    for (const patch of [{ scope: "" }, { scope: "  " }, { provider: "" }, { provider: " \t" }, { metric: "" }, { metric: " " }] as Partial<UsageLimit>[]) {
      expect(() => validateUsageLimit(limit(patch))).toThrow(/scope, provider and metric must be non-empty/);
    }
  });
});

describe("assertValidIncrements", () => {
  const inc = (patch: Partial<UsageIncrement>): UsageIncrement => ({ metric: "a.b", provider: "p", window: "day", amount: 1, ...patch });

  it("accepts zero and whole amounts for both windows, and an empty list", () => {
    expect(() => assertValidIncrements([])).not.toThrow();
    expect(() => assertValidIncrements([inc({ amount: 0 }), inc({ window: "month", amount: 9 })])).not.toThrow();
  });

  it("rejects negative, fractional, non-finite amounts and unknown windows with a clear reason", () => {
    for (const amount of [-1, 0.5, Number.NaN, Number.POSITIVE_INFINITY]) {
      expect(() => assertValidIncrements([inc({ amount })])).toThrow(/non-negative whole number/);
    }
    expect(() => assertValidIncrements([inc({ window: "week" as "day" })])).toThrow(/window must be day or month/);
  });
});

describe("usage windows", () => {
  it("rejects times that are not finite, and truncates fractions of a millisecond", () => {
    for (const bad of [Number.NaN, Number.POSITIVE_INFINITY]) {
      expect(() => usageWindowKey("day", bad)).toThrow(/finite epoch millisecond/);
      expect(() => currentWindowKeys(bad)).toThrow(RangeError);
    }
    expect(usageWindowKey("day", Date.UTC(2026, 0, 1) - 0.5)).toBe("2025-12-31");
  });

  it("returns both current keys", () => {
    expect(currentWindowKeys(Date.UTC(2026, 11, 31, 23, 59, 59, 999))).toEqual({ day: "2026-12-31", month: "2026-12" });
    expect(currentWindowKeys(Date.UTC(2027, 0, 1))).toEqual({ day: "2027-01-01", month: "2027-01" });
  });
});
