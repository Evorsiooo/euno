/**
 * The bounded command log of one studio session: live sync for late listeners and replay capture.
 * It keeps a current snapshot, so old entries can be dropped without losing state.
 */
import { toSafeIntegerMs } from "../clock/serverClock";
import { asNonEmptyStr } from "./protocol";
import { DEFAULT_STUDIO_LOG_MAX_ENTRIES, type AppendStudioCommandResult, type StudioCommand, type StudioCommandLogState } from "./protocolTypes";
import { applyStudioCommand, createStudioSnapshot, type StudioSnapshot } from "./snapshot";

/** What a polling client gets back from {@link syncStudioLog}. */
export type StudioSyncResult =
  | { readonly kind: "deltas"; readonly entries: readonly StudioCommand[] }
  | { readonly kind: "snapshot"; readonly snapshot: StudioSnapshot };

/**
 * Creates an empty channel- and session-scoped command replay log with a
 * bounded entry capacity (`maxEntries >= 1`).
 */
export function createStudioCommandLog(
  channelId: string,
  sessionId: string,
  maxEntries = DEFAULT_STUDIO_LOG_MAX_ENTRIES,
): StudioCommandLogState {
  const cleanChannel = asNonEmptyStr(channelId);
  const cleanSession = asNonEmptyStr(sessionId);
  const bound = toSafeIntegerMs(maxEntries, "maxEntries");
  if (!cleanChannel || !cleanSession || bound < 1) {
    throw new RangeError("channelId/sessionId must be non-empty and maxEntries >= 1");
  }
  return {
    snapshot: createStudioSnapshot(),
    channelId: cleanChannel,
    sessionId: cleanSession,
    lastSeq: 0,
    maxEntries: bound,
    entries: [],
  };
}

/**
 * Appends a validated `StudioCommand` to the log if channel, session, and
 * monotonic sequence invariants hold, evicting oldest entries past `maxEntries`.
 */
export function appendStudioCommand(
  state: StudioCommandLogState,
  command: StudioCommand,
  options: { readonly requireContiguous?: boolean; /** The dead-air time, after which a silent desk hands back to Auto-DJ. */ readonly deskHoldMs?: number } = {},
): AppendStudioCommandResult {
  if (command.channelId !== state.channelId) {
    return { ok: false, reason: "channel_mismatch" };
  }
  if (command.sessionId !== state.sessionId) {
    return { ok: false, reason: "session_mismatch" };
  }
  if (command.seq <= state.lastSeq) {
    return { ok: false, reason: "non_monotonic_seq" };
  }
  if (options.requireContiguous === true && command.seq !== state.lastSeq + 1) {
    return { ok: false, reason: "non_contiguous_seq" };
  }

  const combined = [...state.entries, command];
  const bounded =
    combined.length > state.maxEntries
      ? combined.slice(combined.length - state.maxEntries)
      : combined;

  return {
    ok: true,
    state: {
      ...state,
      snapshot: applyStudioCommand(state.snapshot, command, options.deskHoldMs),
      lastSeq: command.seq,
      entries: bounded,
    },
  };
}

/**
 * Answers a client that has applied commands up to `sinceSeq` (`0` for a
 * client that just joined). If every command after `sinceSeq` is still in the
 * log, returns just those; otherwise (a new listener, or one that was away too
 * long) returns the current snapshot and the client continues from its `seq`.
 */
export function syncStudioLog(state: StudioCommandLogState, sinceSeq: number): StudioSyncResult {
  if (!Number.isSafeInteger(sinceSeq) || sinceSeq < 0 || sinceSeq > state.lastSeq) {
    return { kind: "snapshot", snapshot: state.snapshot };
  }
  const entries = state.entries.filter((e) => e.seq > sinceSeq);
  // Deltas only when none is missing: one entry per sequence number, no gap.
  const complete = entries.length === state.lastSeq - sinceSeq && entries.every((e, i) => e.seq === sinceSeq + 1 + i);
  return complete ? { kind: "deltas", entries } : { kind: "snapshot", snapshot: state.snapshot };
}
