import {
  createAfkGuardState,
  createPlaybackState,
  derivePlaybackStatus,
  monoMs,
  parseScheduledTimeline,
  reduceAfkGuard,
  reducePlayback,
  utcMs,
  type AfkGuardEffect,
  type AfkGuardState,
  type BrowserEngineProfile,
  type MonoMs,
  type PlaybackCommand,
  type PlaybackEvent,
  type PlaybackState,
  type PlaybackStatus,
  type ScheduledTimelineItem,
  type TimelineItem,
} from "../../../../core";
import { DeckHost, type AudioContextLike, type DeckElement, type DeckTimers } from "./deckHost";
import { PLAYER_FALLBACK, type PlayerSettings } from "./playerSettings";

/** Where the player gets its two reads. The address of each is the host page's business. */
export interface PlayerSources {
  /** The next stretch of the schedule. Answers with plain JSON items; a bad item is dropped, never guessed at. */
  fetchTimeline(channelId: string, signal: AbortSignal): Promise<readonly ScheduledTimelineItem[]>;
  /** The server's time in UTC ms, read once; the session measures the round trip itself. */
  fetchServerTime(channelId: string, signal: AbortSignal): Promise<number>;
}

/** What the page tells the session about itself. Tests pass fakes. */
export interface PlayerPage {
  /** Calls `run` when the tab becomes visible or the network comes back. Returns the way to stop. */
  onWake(run: () => void): () => void;
}

export interface PlaybackSessionOptions {
  readonly channelId: string;
  readonly engineProfile?: BrowserEngineProfile;
  readonly settings?: PlayerSettings;
  readonly sources: PlayerSources;
  readonly page: PlayerPage;
  readonly elements: { readonly A: DeckElement; readonly B: DeckElement };
  readonly context: AudioContextLike;
  readonly timers: DeckTimers;
  readonly monoNow: () => number;
  readonly random: () => number;
  /** Whether this device keeps pitch when speed changes; where it does not, tempo matching is switched off. */
  readonly canPreservePitch: boolean;
}

/** What the screen shows. It holds no internals. */
export interface PlayerSnapshot {
  readonly status: PlaybackStatus;
  readonly wantsPlay: boolean;
  readonly current: TimelineItem | null;
  readonly next: TimelineItem | null;
  /** True while "Are you still listening?" is showing. */
  readonly idlePrompt: boolean;
}

const EMPTY: PlayerSnapshot = { status: "idle", wantsPlay: false, current: null, next: null, idlePrompt: false };

/**
 * The persistent player session: owns the playback machine, runs its timer, carries out its commands through
 * the deck host, answers its requests for the schedule and the server clock, and runs the idle prompt.
 * It is not a React object; screens subscribe to it. One session lives for the whole visit.
 */
export class PlaybackSession {
  private readonly o: PlaybackSessionOptions;
  private settings: PlayerSettings;
  private state: PlaybackState;
  private readonly host: DeckHost;
  private afk: AfkGuardState;
  private idlePrompt = false;
  private wakeTimer: number | undefined;
  private afkTimer: number | undefined;
  private clock: { utc: number; atMono: number } | null = null;
  private readonly aborts = new Set<AbortController>();
  private readonly listeners = new Set<() => void>();
  private snapshot: PlayerSnapshot = EMPTY;
  private readonly stopPage: () => void;
  private closed = false;

  constructor(options: PlaybackSessionOptions) {
    this.o = options;
    this.settings = options.settings ?? PLAYER_FALLBACK;
    this.state = createPlaybackState({ channelId: options.channelId, ...(options.engineProfile === undefined ? {} : { engineProfile: options.engineProfile }) });
    this.afk = createAfkGuardState(this.settings.afk, options.monoNow());
    this.host = new DeckHost({
      elements: options.elements,
      context: options.context,
      timers: options.timers,
      serverNowUtcMs: () => this.serverNow() ?? Date.now(),
      send: (build) => this.dispatch(build),
      random: options.random,
      preRollMs: this.settings.deckPreRollMs,
      rampStepMs: this.settings.rateRampStepMs,
      canPreservePitch: options.canPreservePitch,
    });
    this.stopPage = options.page.onWake(() => this.dispatch((now) => ({ type: "woke", now, randomUnit: this.o.random() })));
    this.afkTimer = options.timers.setInterval(() => this.tickIdle(), this.settings.idleCheckIntervalMs);
  }

  // ---- reading -------------------------------------------------------------------------------------------------

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };

  getSnapshot = (): PlayerSnapshot => this.snapshot;

  /** The server's time now, or `null` before the first clock reading. */
  serverNow(): number | null {
    return this.clock === null ? null : this.clock.utc + (this.o.monoNow() - this.clock.atMono);
  }

  /** The machine's state, for tests and diagnostics. */
  machineState(): PlaybackState {
    return this.state;
  }

  // ---- what the listener does -----------------------------------------------------------------------------------

  play(): void {
    this.noteActivity();
    this.dispatch((now) => ({ type: "user_play", now }));
  }

  pause(): void {
    this.noteActivity();
    this.dispatch((now) => ({ type: "user_pause", now }));
  }

  setVolume(volume: number): void {
    this.host.setVolume(volume);
  }

  /** Any sign the listener is there (a press, a key). Cheap; call it as often as you like. */
  noteActivity(): void {
    this.runAfk({ type: "activity", nowMonoMs: this.o.monoNow() });
  }

  /** "Keep listening". */
  confirmListening(): void {
    this.runAfk({ type: "user_confirm", nowMonoMs: this.o.monoNow(), intent: this.state.intent });
  }

  /** New settings from the server: the idle prompt and the machine's numbers change from the next step on. */
  applySettings(settings: PlayerSettings): void {
    this.settings = settings;
    this.runAfk({ type: "update_config", config: settings.afk, nowMonoMs: this.o.monoNow() });
  }

  /** Lets another controller (live voice) send the machine an event. */
  dispatch = (build: (now: MonoMs) => PlaybackEvent): void => {
    if (this.closed) return;
    const result = reducePlayback(this.state, build(monoMs(this.o.monoNow())), this.settings.machine);
    this.state = result.state;
    for (const command of result.commands) this.execute(command);
    this.o.timers.clearTimeout(this.wakeTimer ?? 0);
    this.wakeTimer = undefined;
    if (result.nextWakeMono !== null) {
      const wait = Math.max(0, result.nextWakeMono - this.o.monoNow());
      this.wakeTimer = this.o.timers.setTimeout(() => this.dispatch((now) => ({ type: "wake", now, randomUnit: this.o.random() })), wait);
    }
    this.publish();
  };

  /** Stops everything: timers, requests, page listeners and both decks. The session cannot be used again. */
  close(): void {
    if (this.closed) return;
    this.dispatch((now) => ({ type: "user_pause", now }));
    this.closed = true;
    this.o.timers.clearTimeout(this.wakeTimer ?? 0);
    this.o.timers.clearInterval(this.afkTimer ?? 0);
    for (const controller of this.aborts) controller.abort();
    this.aborts.clear();
    this.stopPage();
    this.listeners.clear();
  }

  // ---- inside --------------------------------------------------------------------------------------------------

  private execute(command: PlaybackCommand): void {
    if (command.type === "resync_clock") {
      void this.syncClock();
    } else if (command.type === "request_timeline_refresh") {
      void this.loadTimeline();
    } else {
      this.host.execute(command);
    }
  }

  /** Reads the server clock once and anchors it at the middle of the round trip. */
  private async syncClock(): Promise<boolean> {
    const controller = this.newRequest();
    const sentAt = this.o.monoNow();
    try {
      const utc = await this.o.sources.fetchServerTime(this.o.channelId, controller.signal);
      const receivedAt = this.o.monoNow();
      if (this.closed || !Number.isFinite(utc)) return false;
      const midpoint = (sentAt + receivedAt) / 2;
      this.clock = { utc, atMono: midpoint };
      this.dispatch((now) => ({ type: "clock_synced", now, serverNowUtcMs: utcMs(this.serverNow() ?? utc) }));
      return true;
    } catch {
      // The machine asks again on its own; the listener sees nothing.
      return false;
    } finally {
      this.aborts.delete(controller);
    }
  }

  private async loadTimeline(): Promise<void> {
    if (this.clock === null && !(await this.syncClock())) return;
    const controller = this.newRequest();
    try {
      const raw = await this.o.sources.fetchTimeline(this.o.channelId, controller.signal);
      if (this.closed) return;
      const { items } = parseScheduledTimeline(raw);
      const serverNow = this.serverNow();
      if (serverNow === null) return;
      this.dispatch((now) => ({ type: "timeline_loaded", now, items, serverNowUtcMs: utcMs(serverNow) }));
    } catch {
      // Quiet on purpose: the machine's refresh cooldown decides when to ask again.
    } finally {
      this.aborts.delete(controller);
    }
  }

  private newRequest(): AbortController {
    const controller = new AbortController();
    this.aborts.add(controller);
    return controller;
  }

  private tickIdle(): void {
    this.runAfk({ type: "tick", nowMonoMs: this.o.monoNow(), intent: this.state.intent });
  }

  private runAfk(event: Parameters<typeof reduceAfkGuard>[1]): void {
    const result = reduceAfkGuard(this.afk, event);
    this.afk = result.state;
    for (const effect of result.effects) this.applyIdleEffect(effect);
    this.publish();
  }

  private applyIdleEffect(effect: AfkGuardEffect): void {
    switch (effect.type) {
      case "emit_afk_prompt":
        this.idlePrompt = true;
        return;
      case "dismiss_afk_prompt":
        this.idlePrompt = false;
        return;
      case "auto_pause_playback":
        this.idlePrompt = false;
        this.dispatch((now) => ({ type: "afk_pause", now }));
        return;
      case "resume_after_afk":
        this.dispatch((now) => ({ type: "afk_resume", now }));
        return;
    }
  }

  private publish(): void {
    const status = derivePlaybackStatus(this.state, monoMs(this.o.monoNow()));
    const { current, next } = this.surroundingItems();
    const wantsPlay = this.state.intent.wantsPlay;
    const prev = this.snapshot;
    const same =
      prev.status === status &&
      prev.wantsPlay === wantsPlay &&
      prev.current?.itemId === current?.itemId &&
      prev.next?.itemId === next?.itemId &&
      prev.idlePrompt === this.idlePrompt;
    if (same) return;
    this.snapshot = { status, wantsPlay, current, next, idlePrompt: this.idlePrompt };
    for (const listener of [...this.listeners]) listener();
  }

  /** The item on air now and the one after it. Jingles are left out: listeners never see them. */
  private surroundingItems(): { readonly current: TimelineItem | null; readonly next: TimelineItem | null } {
    const serverNow = this.serverNow();
    if (serverNow === null) return { current: null, next: null };
    const shown = this.state.timeline.filter((item) => !item.isJingle);
    return {
      current: shown.find((item) => item.startUtcMs <= serverNow && serverNow < item.endUtcMs) ?? null,
      next: shown.find((item) => item.startUtcMs > serverNow) ?? null,
    };
  }
}
