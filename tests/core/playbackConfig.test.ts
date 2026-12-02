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
  it("rejects invalid inputs", () => {
    expect(() => computeReconnectDelayMs(-1, 0.5)).toThrow("attempt must be a non-negative integer");
    expect(() => computeReconnectDelayMs(1.5, 0.5)).toThrow("attempt must be a non-negative integer");
    expect(() => computeReconnectDelayMs(0, -0.01)).toThrow("randomUnit must be a finite");
    expect(() => computeReconnectDelayMs(0, 1.01)).toThrow("randomUnit must be a finite");
    expect(() => computeReconnectDelayMs(0, Number.NaN)).toThrow("randomUnit must be a finite");
    expect(() => computeReconnectDelayMs(0, 0.5, { jitterRatio: 0.6 })).toThrow("jitterRatio must be in [0, 0.5]");
    expect(() => computeReconnectDelayMs(0, 0.5, { jitterRatio: -0.01 })).toThrow("jitterRatio must be in [0, 0.5]");
    expect(() => computeReconnectDelayMs(0, 0.5, { jitterRatio: Number.NaN })).toThrow("jitterRatio must be in [0, 0.5]");
  });

  it("computes bounded jittered exponential backoff", () => {
    expect(computeReconnectDelayMs(0, 0.5, { baseDelayMs: 1_000 })).toBe(1_000);
    expect(computeReconnectDelayMs(1, 1.0, { baseDelayMs: 1_000, jitterRatio: 0.5 })).toBe(3_000);
    expect(computeReconnectDelayMs(2, 0.0, { baseDelayMs: 1_000, jitterRatio: 0.25 })).toBe(3_000);
    expect(computeReconnectDelayMs(2, 1.0, { baseDelayMs: 1_000, jitterRatio: 0.25 })).toBe(5_000);
    expect(computeReconnectDelayMs(10, 1.0, { baseDelayMs: 1_000, maxDelayMs: 30_000 })).toBe(30_000);
    expect(computeReconnectDelayMs(0, 0.0, { baseDelayMs: 1_000, jitterRatio: 0.25 })).toBe(1_000);
  });
});
