import { describe, expect, it } from "vitest";
import { computeReconnectDelayMs, createPlaybackState, resolvePlaybackConfig } from "../../core";

describe("core/playback/config", () => {
  it("fills defaults and keeps overrides, ignoring undefined values", () => {
    const resolved = resolvePlaybackConfig({ stallThresholdMs: 1_234, preloadLeadMs: undefined });
    expect(resolved.stallThresholdMs).toBe(1_234);
    expect(resolved.preloadLeadMs).toBe(90_000);
    expect(resolved.maxReconnectAttempts).toBe(5);
  });

  it("rejects settings that cannot work", () => {
    expect(() => resolvePlaybackConfig({ stallThresholdMs: 0 })).toThrow("out of range");
    expect(() => resolvePlaybackConfig({ driftCheckIntervalMs: Number.NaN })).toThrow("out of range");
    expect(() => resolvePlaybackConfig({ preloadLeadMs: -1 })).toThrow("out of range");
    expect(() => resolvePlaybackConfig({ maxLoadAttempts: 0 })).toThrow("out of range");
    expect(() => resolvePlaybackConfig({ targetLufs: Number.NaN })).toThrow("out of range");
    expect(() => createPlaybackState({ channelId: "  " })).toThrow("channelId must be non-empty");
  });
});

describe("core/playback/recovery: computeReconnectDelayMs", () => {
  const cfg = { baseDelayMs: 1_000, maxDelayMs: 30_000, jitterRatio: 0.25 };

  it("rejects invalid inputs", () => {
    expect(() => computeReconnectDelayMs(-1, 0.5, cfg)).toThrow("attempt must be a non-negative integer");
    expect(() => computeReconnectDelayMs(1.5, 0.5, cfg)).toThrow("attempt must be a non-negative integer");
    expect(() => computeReconnectDelayMs(0, -0.01, cfg)).toThrow("randomUnit must be a finite");
    expect(() => computeReconnectDelayMs(0, 1.01, cfg)).toThrow("randomUnit must be a finite");
    expect(() => computeReconnectDelayMs(0, Number.NaN, cfg)).toThrow("randomUnit must be a finite");
    expect(() => computeReconnectDelayMs(0, 0.5, { ...cfg, jitterRatio: 0.6 })).toThrow("jitterRatio must be in [0, 0.5]");
    expect(() => computeReconnectDelayMs(0, 0.5, { ...cfg, jitterRatio: -0.01 })).toThrow("jitterRatio must be in [0, 0.5]");
    expect(() => computeReconnectDelayMs(0, 0.5, { ...cfg, jitterRatio: Number.NaN })).toThrow("jitterRatio must be in [0, 0.5]");
  });

  it("computes jittered exponential backoff", () => {
    expect(computeReconnectDelayMs(0, 0.5, cfg)).toBe(1_000);
    expect(computeReconnectDelayMs(1, 1.0, { ...cfg, jitterRatio: 0.5 })).toBe(3_000);
    expect(computeReconnectDelayMs(2, 0.0, cfg)).toBe(3_000);
    expect(computeReconnectDelayMs(2, 1.0, cfg)).toBe(5_000);
    expect(computeReconnectDelayMs(0, 0.0, cfg)).toBe(750);
    expect(computeReconnectDelayMs(0, 1.0, cfg)).toBe(1_250);
  });

  it("never exceeds the cap and does not pile clients onto one value at either end", () => {
    const lows = new Set<number>();
    const highs = new Set<number>();
    for (let i = 0; i <= 100; i += 1) {
      const u = i / 100;
      const first = computeReconnectDelayMs(0, u, cfg);
      const capped = computeReconnectDelayMs(10, u, cfg);
      expect(capped).toBeLessThanOrEqual(cfg.maxDelayMs);
      lows.add(first);
      highs.add(capped);
    }
    expect(lows.size).toBeGreaterThan(50);
    expect(highs.size).toBeGreaterThan(50);
  });
});
