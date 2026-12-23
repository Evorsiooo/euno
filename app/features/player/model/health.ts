import type { DeviceHealthSample } from "../../../../core";
import { screenTimings } from "../../../entities/station/timings";

export type HealthPage = {
  readonly setTimeout: (run: () => void, ms: number) => number;
  readonly clearTimeout: (id: number) => void;
  readonly requestFrame: ((run: (atMs: number) => void) => number) | undefined;
  readonly monoNow: () => number;
  readonly hidden: () => boolean;
};

/** The share of frames a run of frame times shows as missed, `0` to `1`. */
export function droppedShare(frameTimes: readonly number[]): number {
  const gaps = frameTimes.slice(1).map((at, i) => at - (frameTimes[i] ?? at));
  // The middle gap is the usual one, so a single short gap cannot make every other frame look late.
  const real = gaps.filter((gap) => gap > 0).sort((a, b) => a - b);
  const usual = real[Math.floor((real.length - 1) / 2)];
  if (usual === undefined) return 0;
  const expected = gaps.reduce((sum, gap) => sum + Math.max(1, Math.round(gap / usual)), 0);
  return (expected - gaps.length) / expected;
}

/**
 * Looks at how the device keeps up, every `intervalMs`: how late its timer fires, how many frames it misses in a
 * short window, and how often the sound broke off since the last look. A hidden page is not looked at.
 * Returns the way to stop.
 */
export function watchHealth(page: HealthPage, intervalMs: () => number, glitches: () => number, report: (sample: DeviceHealthSample) => void): () => void {
  let timer: number | undefined;
  let stopped = false;

  const measureFrames = (done: (share: number) => void): void => {
    const next = page.requestFrame;
    if (next === undefined) return done(0);
    const times: number[] = [];
    const frame = (at: number): void => {
      if (stopped) return;
      times.push(at);
      if (at - (times[0] ?? at) < screenTimings().healthFrameWindowMs) next(frame);
      else done(droppedShare(times));
    };
    next(frame);
  };

  const plan = (): void => {
    const wait = intervalMs();
    const due = page.monoNow() + wait;
    timer = page.setTimeout(() => {
      const lag = Math.max(0, page.monoNow() - due);
      const broken = glitches();
      if (page.hidden()) {
        report({ frameDropRatio: 0, audioGlitchCount: 0, eventLoopLagMs: 0, tabHidden: true });
        return plan();
      }
      measureFrames((frameDropRatio) => {
        report({ frameDropRatio, audioGlitchCount: broken, eventLoopLagMs: lag });
        plan();
      });
    }, wait);
  };
  plan();

  return () => {
    stopped = true;
    if (timer !== undefined) page.clearTimeout(timer);
  };
}
