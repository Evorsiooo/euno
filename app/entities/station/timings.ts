import { SCREEN_TIMINGS, SCREEN_TIMING_SEEDS, type ScreenTimingKey, type ScreenTimings } from "../../../core";
import { field } from "../session/json";

let current: ScreenTimings = SCREEN_TIMING_SEEDS;

/** The station's screen timings, or the seeds until the public settings have answered. */
export const screenTimings = (): ScreenTimings => current;

/** Takes the timings from a public settings answer. A missing or out-of-range value keeps its seed. */
export function applyScreenTimings(body: unknown): void {
  const group = field(body, "settings", "screenTiming");
  current = Object.fromEntries(
    (Object.keys(SCREEN_TIMINGS) as ScreenTimingKey[]).map((key) => {
      const { seed, min, max } = SCREEN_TIMINGS[key];
      const value = field(group, key);
      return [key, typeof value === "number" && value >= min && value <= max ? value : seed];
    }),
  ) as ScreenTimings;
}
