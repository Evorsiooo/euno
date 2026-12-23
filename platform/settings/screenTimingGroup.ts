import { SCREEN_TIMINGS, type ScreenTimingKey } from "../../core";
import { defineGroup, int, type FieldSpec } from "./fields";

const fields = Object.fromEntries(
  Object.entries(SCREEN_TIMINGS).map(([key, { seed, min, max }]) => [key, int(seed, min, max)]),
) as Record<ScreenTimingKey, FieldSpec<number>>;

/** How often the browser's screens look, redraw, wait and retry (`core/station/screenTimings.ts` says what each is). */
export const SCREEN_TIMING_GROUP = defineGroup("screenTiming", "public", fields);
