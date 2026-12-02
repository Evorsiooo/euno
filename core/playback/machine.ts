/**
 * The dual-deck playback machine (`A` <-> `B`).
 *
 * Pure and deterministic: `reducePlayback(state, event, config)` records the
 * event, brings the state in line with the schedule, and returns commands for
 * the host plus the next time it needs to run. It reads no clock and touches no
 * media element. See ADR 0001, decision 6, for why it is built this way.
 */
import { getTierCapabilities } from "../tiering/types";
import { type BrowserEngineProfile, type PlaybackEvent, type PlaybackState, type PlaybackTransition } from "./types";
import { resolvePlaybackConfig, type PlaybackMachineConfig } from "./config";
import { nextWake } from "./deadlines";
import { emptyDeck } from "./decks";
import * as on from "./handlers";
import { beginRun, patch, type Run } from "./run";
import { settle } from "./settle";

/** Options for {@link createPlaybackState}. */
export interface InitialPlaybackStateOptions {
  readonly channelId: string;
  readonly engineProfile?: BrowserEngineProfile;
}

/** Creates the starting state for one channel: stopped, audio locked, nothing loaded. */
export function createPlaybackState(options: InitialPlaybackStateOptions): PlaybackState {
  if (options.channelId.trim().length === 0) {
    throw new RangeError("channelId must be non-empty");
  }
  return {
    channelId: options.channelId,
    engineProfile: options.engineProfile ?? "standard",
    intent: { wantsPlay: false, afkPaused: false },
    audio: "locked",
    source: "auto-dj",
    transport: { kind: "idle" },
    decks: { A: emptyDeck(), B: emptyDeck() },
    timeline: [],
    clock: null,
    tier: getTierCapabilities("full"),
    nextGeneration: 1,
    retryStreak: 0,
    preloadFailure: null,
    randomUnit: 0.5,
    refreshDueMono: null,
    lastRefreshMono: null,
    lastClockResyncMono: null,
    lastDriftCheckMono: null,
    lastRunMono: null,
  };
}

type Handlers = {
  readonly [K in PlaybackEvent["type"]]: (run: Run, event: Extract<PlaybackEvent, { readonly type: K }>) => void;
};

const HANDLERS: Handlers = {
  user_play: on.onUserPlay,
  user_pause: on.onUserPause,
  audio_unlocked: on.onAudioUnlocked,
  audio_interrupted: on.onAudioInterrupted,
  tier_changed: (run, event) => patch(run, { tier: event.tier }),
  timeline_loaded: on.onTimelineLoaded,
  clock_synced: on.onClockSynced,
  deck_ready: on.onDeckReady,
  deck_progress: on.onDeckProgress,
  deck_paused: on.onDeckPaused,
  deck_error: on.onDeckError,
  live_start: on.onLiveStart,
  live_end: on.onLiveEnd,
  afk_pause: on.onAfkPause,
  afk_resume: on.onAfkResume,
  woke: on.onWoke,
  wake: (run, event) => patch(run, { randomUnit: event.randomUnit }),
};

function record(run: Run, event: PlaybackEvent): void {
  const handler = HANDLERS[event.type] as (run: Run, event: PlaybackEvent) => void;
  handler(run, event);
}

/**
 * Advances the machine by one event.
 * Returns the new state, commands for the host, and when to run next.
 */
export function reducePlayback(
  state: PlaybackState,
  event: PlaybackEvent,
  config: PlaybackMachineConfig = {},
): PlaybackTransition {
  const run = beginRun(state, event.now, resolvePlaybackConfig(config));
  record(run, event);
  settle(run);
  return { state: run.state, commands: run.commands, nextWakeMono: nextWake(run.state, event.now, run.cfg) };
}
