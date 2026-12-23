import { describe, expect, it } from "vitest";
import { barMode } from "../../app/features/player/model/wording";
import { notFilled } from "../../app/features/schedule-admin/model/scheduleApi";
import type { QueueTrack } from "../../app/features/studio/model/queueApi";
import { timing } from "../../app/features/studio/model/timing";

const track: QueueTrack = { itemId: "a", title: "A", artist: "", coverUrl: null, startUtcMs: 0, durationMs: 60_000, introEndsInMs: null, outroStartsInMs: 50_000, changeable: false };

describe("the DJ's time line", () => {
  it("counts down to the outro", () => {
    expect(timing(track, 10_000)).toBe("0:50 left. Outro in 0:40.");
    expect(timing(track, 55_000)).toBe("0:05 left. Outro.");
  });

  it("names no outro that a skipped track will never reach", () => {
    expect(timing({ ...track, durationMs: 30_000 }, 10_000)).toBe("0:20 left");
  });
});

it("says a playlist shorter than a minute is under one, not empty", () => {
  const playlist = { id: "p", name: "Short", totalDurationMs: 40_000 };
  expect(notFilled("p", 30, [playlist])).toContain("has less than 1 min");
  expect(notFilled("p", 30, [{ ...playlist, totalDurationMs: 0 }])).toContain("has 0 min");
});

it("calls a paused show Live while the DJ is heard, and Connecting otherwise", () => {
  expect(barMode("buffering", "live")).toBe("Live");
  expect(barMode("buffering", "off")).toBe("Connecting");
  expect(barMode("recovering", "live")).toBe("Reconnecting");
});
