import { describe, expect, it } from "vitest";
import { formatClock, showsPause, statusWords } from "../../app/features/player/model/wording";

describe("player wording", () => {
  it("formats times", () => {
    expect(formatClock(0)).toBe("0:00");
    expect(formatClock(65_000)).toBe("1:05");
    expect(formatClock(3_725_000)).toBe("1:02:05");
    expect(formatClock(-5)).toBe("0:00");
    expect(formatClock(Number.NaN)).toBe("0:00");
  });
  it("offers Pause only while sound is wanted and not paused by the idle guard or offline", () => {
    expect(showsPause("playing", true)).toBe(true);
    expect(showsPause("idle", false)).toBe(false);
    expect(showsPause("paused_idle", true)).toBe(false);
    expect(showsPause("failed", true)).toBe(false);
    expect(showsPause("unlocking", true)).toBe(false);
  });
  it("uses plain wording and never leaks internals", () => {
    expect(statusWords("recovering").mode).toBe("Reconnecting");
    expect(statusWords("failed").note).toBe("Offline. We will reconnect when you are back.");
    expect(statusWords("live").mode).toBe("Live");
  });
});
