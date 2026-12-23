/**
 * Failure handling: jittered exponential backoff, and the move into
 * `recovering` or `failed`.
 */
import { monoPlus } from "../clock/time";
import { withDeck } from "./decks";
import { emit, patch, releaseDeck, serverNowOf, stopAll, type Run } from "./run";
import { type FailureCode, type Transport } from "./types";

function assertDelayInputs(attempt: number, randomUnit: number, jitterRatio: number): void {
  if (!Number.isInteger(attempt) || attempt < 0) {
    throw new RangeError("attempt must be a non-negative integer");
  }
  if (!Number.isFinite(randomUnit) || randomUnit < 0 || randomUnit > 1) {
    throw new RangeError("randomUnit must be a finite number in [0, 1]");
  }
  if (!Number.isFinite(jitterRatio) || jitterRatio < 0 || jitterRatio > 0.5) {
    throw new RangeError("jitterRatio must be in [0, 0.5]");
  }
}

/** The three numbers the delay needs; the machine passes the ones from its resolved config. */
export interface ReconnectDelayConfig {
  readonly baseDelayMs: number;
  readonly maxDelayMs: number;
  readonly jitterRatio: number;
}

/**
 * Computes a jittered exponential-backoff delay in integer ms.
 * `attempt` is zero-based; `randomUnit` must be in `[0, 1]`.
 *
 * The delay doubles from `baseDelayMs` and is capped so that the spread still
 * fits under `maxDelayMs`. The jitter is then applied around that value without
 * clamping, so clients do not pile up on exactly the base or the cap.
 */
export function computeReconnectDelayMs(attempt: number, randomUnit: number, config: ReconnectDelayConfig): number {
  assertDelayInputs(attempt, randomUnit, config.jitterRatio);
  const baseDelayMs = Math.max(1, Math.round(config.baseDelayMs));
  const maxDelayMs = Math.max(baseDelayMs, Math.round(config.maxDelayMs));
  const { jitterRatio } = config;
  const centre = Math.min(maxDelayMs / (1 + jitterRatio), baseDelayMs * Math.pow(2, Math.min(attempt, 30)));
  const factor = 1 + jitterRatio * (randomUnit * 2 - 1);
  return Math.max(1, Math.round(centre * factor));
}

/** The wait before the retry after `streak` failures, or `null` when there is no retry left. */
function retryDelayMs(run: Run, streak: number): number | null {
  const { cfg, state } = run;
  const jitterRatio = cfg.reconnectJitterRatio;
  if (streak < cfg.maxReconnectAttempts) {
    return computeReconnectDelayMs(streak, state.randomUnit, {
      baseDelayMs: cfg.reconnectBaseDelayMs,
      maxDelayMs: cfg.reconnectMaxDelayMs,
      jitterRatio,
    });
  }
  // One last, slow try: a short outage of the network or the storage is often over by then.
  // None where the station turned retries off.
  if (streak > cfg.maxReconnectAttempts || cfg.maxReconnectAttempts === 0 || cfg.lastRetryDelayMs === 0) return null;
  const slow = { baseDelayMs: cfg.lastRetryDelayMs, maxDelayMs: cfg.lastRetryDelayMs * (1 + jitterRatio), jitterRatio };
  return computeReconnectDelayMs(0, state.randomUnit, slow);
}

/**
 * Stops everything and schedules a retry, or gives up after the configured
 * number of consecutive failures and tells the host, for its diagnostics. The
 * retry itself is a deadline the machine returns, not a timer the host has to manage.
 */
export function recover(run: Run, code: FailureCode): void {
  const streak = run.state.retryStreak;
  stopAll(run);
  const delayMs = retryDelayMs(run, streak);
  if (delayMs === null) {
    patch(run, { transport: { kind: "failed", code } });
    emit(run, { type: "report_failure", code, attempts: streak });
    return;
  }
  patch(run, {
    retryStreak: streak + 1,
    transport: { kind: "recovering", retryAtMono: monoPlus(run.now, delayMs), code },
  });
}

/**
 * The outgoing deck failed while a fade is scheduled or running. Once the fade
 * has started the incoming deck takes over. Before that the outgoing deck is
 * still the one being heard, so this is an ordinary failure with backoff.
 */
export function outgoingDeckFailed(run: Run, transport: Extract<Transport, { kind: "fading" }>, code: FailureCode): void {
  const serverNow = serverNowOf(run.state, run.now);
  if (serverNow === null || serverNow < transport.startsAtUtcMs) {
    recover(run, code);
    return;
  }
  releaseDeck(run, transport.from);
  run.state = withDeck(run.state, transport.to, { lastAdvanceAtMono: run.now });
  patch(run, { transport: { kind: "playing", deck: transport.to } });
}
