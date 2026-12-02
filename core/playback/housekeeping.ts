/**
 * Work the machine does regardless of what is playing: coalesced timeline
 * requests, clock resyncs, and recovery after the page was suspended.
 */
import { emit, patch, type Run } from "./run";
import { type TimelineRefreshReason } from "./types";

function cooldownElapsed(last: number | null, now: number, cooldownMs: number): boolean {
  return last === null || now - last >= cooldownMs;
}

/** Asks for a new timeline, unless one was asked for within the cooldown. */
export function requestRefresh(run: Run, reason: TimelineRefreshReason): void {
  if (!cooldownElapsed(run.state.lastRefreshMono, run.now, run.cfg.timelineRefreshCooldownMs)) {
    return;
  }
  emit(run, { type: "request_timeline_refresh", channelId: run.state.channelId, reason });
  patch(run, { lastRefreshMono: run.now });
}

/** Sends a timeline request that was held back to spread load after a wake. */
export function flushDueRefresh(run: Run): void {
  const due = run.state.refreshDueMono;
  if (due === null || run.now < due) {
    return;
  }
  patch(run, { refreshDueMono: null });
  emit(run, { type: "request_timeline_refresh", channelId: run.state.channelId, reason: "wake_resync" });
  patch(run, { lastRefreshMono: run.now });
}

/** Resyncs the server clock when it has never been read or has gone stale. */
export function maintainClock(run: Run): void {
  const { clock, lastClockResyncMono } = run.state;
  const readingAge = clock === null ? null : run.now - clock.atMono;
  const resyncAge = lastClockResyncMono === null ? null : run.now - lastClockResyncMono;
  const stale = readingAge === null || readingAge >= run.cfg.clockStaleAfterMs;
  const recentlyAsked = resyncAge !== null && resyncAge < (clock === null ? run.cfg.timelineRefreshCooldownMs : run.cfg.clockStaleAfterMs);
  if (stale && !recentlyAsked) {
    emit(run, { type: "resync_clock", reason: "stale" });
    patch(run, { lastClockResyncMono: run.now });
  }
}

/**
 * Detects that the page was suspended or heavily throttled: the machine was not
 * run for much longer than any deadline it asked for. Media events stop in that
 * time too, so stall timers are forgiven, and the clock and timeline are
 * refreshed because both may have moved.
 */
export function recoverFromSuspend(run: Run): void {
  const last = run.state.lastRunMono;
  patch(run, { lastRunMono: run.now });
  if (last === null || run.now - last <= run.cfg.suspendGapMs) {
    return;
  }
  const forgive = (deck: "A" | "B"): void => {
    const state = run.state.decks[deck];
    if (state.lastAdvanceAtMono !== null) {
      patch(run, { decks: { ...run.state.decks, [deck]: { ...state, lastAdvanceAtMono: run.now } } });
    }
  };
  forgive("A");
  forgive("B");
  // A host that only wakes the page rarely looks like a suspend on every wake, so both requests honour the cooldown.
  const recentlyAsked = !cooldownElapsed(run.state.lastClockResyncMono, run.now, run.cfg.timelineRefreshCooldownMs);
  if (!recentlyAsked) {
    emit(run, { type: "resync_clock", reason: "suspend_gap" });
    patch(run, { lastClockResyncMono: run.now });
  }
  if (cooldownElapsed(run.state.lastRefreshMono, run.now, run.cfg.timelineRefreshCooldownMs)) {
    patch(run, { refreshDueMono: run.state.refreshDueMono ?? run.now });
  }
}
