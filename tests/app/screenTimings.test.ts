import { afterEach, describe, expect, it } from "vitest";
import { labelOf } from "../../app/features/advanced-settings/model/words";
import { applyScreenTimings, screenTimings } from "../../app/entities/station/timings";
import { SCREEN_TIMING_GROUP } from "../../platform/settings/screenTimingGroup";

afterEach(() => applyScreenTimings(null));

describe("screen timings", () => {
  it("starts from the same values the server does", () => {
    expect(screenTimings()).toEqual(SCREEN_TIMING_GROUP.defaults);
  });

  it("takes the station's values and keeps the seed for a missing or unusable one", () => {
    applyScreenTimings({ settings: { screenTiming: { searchPauseMs: 900, deskLookMs: 1, onNowTickMs: "soon" } } });
    expect(screenTimings().searchPauseMs).toBe(900);
    expect(screenTimings().deskLookMs).toBe(200);
    expect(screenTimings().onNowTickMs).toBe(30_000);
  });
});

describe("screen timing labels", () => {
  it("says what a timing does instead of spelling out its code name", () => {
    expect(labelOf("duckLookMs")).toBe("How often the player listens for speech (ms)");
    expect(labelOf("recordTries")).toBe("Tries for each recording piece");
  });
});
