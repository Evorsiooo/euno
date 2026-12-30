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
  type TierCapabilities,
  type TimelineItem,
} from "../../../../core";
import { PlayerClock } from "./playerClock";
import { surroundingItems } from "./surroundingItems";
import { limitedRequest } from "./limitedRequest";
import { DeckHost, type AudioContextLike, type DeckElement, type DeckTimers } from "./deckHost";
import { outputDelayMs } from "./outputDelay";
import { exactStartParts, type FetchHead } from "./exactStart";
import { PLAYER_FALLBACK, type PlayerSettings } from "./playerSettings";

/** Where the player gets its two reads. The address of each is the host page's business. */
export interface PlayerSources {
  /** The next stretch of the schedule. Answers with plain JSON items; a bad item is dropped, never guessed at. */
  fetchTimeline(channelId: string, signal: AbortSignal, fresh?: boolean): Promise<readonly ScheduledTimelineItem[]>;
  /** The server's time in UTC ms, read once; the session measures the round trip itself. */
  fetchServerTime(channelId: string, signal: AbortSignal): Promise<number>;
}

export interface PlaybackSessionOptions {
  readonly channelId: string;
  readonly engineProfile?: BrowserEngineProfile;
  readonly settings?: PlayerSettings;
  readonly sources: PlayerSources;
  /** What the page tells the session: `run` is called when the tab becomes visible or the network comes back. */
  readonly page: { onWake(run: () => void): () => void };
  readonly elements: { readonly A: DeckElement; readonly B: DeckElement };
  readonly context: AudioContextLike;
  readonly timers: DeckTimers;
  readonly monoNow: () => number;
  readonly random: () => number;
  /** Whether this device keeps pitch when speed changes; where it does not, tempo matching is switched off. */
  readonly canPreservePitch: boolean;
  /** Reads the start of a file for an exact start; `fetch` with a range unless a test gives its own. */
  readonly fetchHead?: FetchHead;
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
  private readonly clock: PlayerClock;
  private readonly aborts = new Set<AbortController>();
  private readonly listeners = new Set<() => void>();
  private snapshot: PlayerSnapshot = EMPTY;
  private readonly stopPage: () => void;
  private closed = false;
  private volume = 1;
  private fade = 1;
  private deskHeld = false;
  private voiceDuck = 1;
  private jingleDuck = 1;
  /** Pads playing now; the music comes back when the last one ends. */
  private jingles = 0;
  private timelineSeq = 0;

  constructor(options: PlaybackSessionOptions) {
    this.o = options;
    this.settings = options.settings ?? PLAYER_FALLBACK;
    this.state = createPlaybackState({ channelId: options.channelId, ...(options.engineProfile === undefined ? {} : { engineProfile: options.engineProfile }) });
    this.afk = createAfkGuardState(this.settings.afk, options.monoNow());
    this.clock = new PlayerClock(this.settings);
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
      outputDelayMs: () => outputDelayMs(options.context, options.monoNow(), this.clock.snapshot, this.settings.outputMaxLatencyMs),
      exactStart: exactStartParts(options.fetchHead, () => this.settings, () => this.state.tier.allowFullPcmDecode),
    });
    // A device that cannot keep pitch when speed changes must not do tempo matching (ADR 0001, decision 9).
    if (!options.canPreservePitch) this.setTier(this.state.tier);
    this.stopPage = options.page.onWake(() => {
      // Readings from before a sleep or an outage are dropped when the next good one arrives.
      this.clock.wake();
      this.dispatch((now) => ({ type: "woke", now, randomUnit: this.o.random() }));
    });
    this.afkTimer = options.timers.setInterval(() => this.tickIdle(), this.settings.idleCheckIntervalMs);
  }

  // ---- reading -------------------------------------------------------------------------------------------------

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };

  getSnapshot = (): PlayerSnapshot => this.snapshot;

  /** The player's output (where the DJ's decks go too) and what reads its loudness. */
  get sound(): Pick<DeckHost, "output" | "meter"> { return this.host; }

  /** The server's time now, or `null` before the first clock reading. */
  serverNow(): number | null {
    return this.clock.now(this.o.monoNow());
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
    this.volume = volume;
    this.host.setVolume(volume * this.fade);
  }

  /** A share of the volume, `0` to `1`, for fading in or out when playback moves between tabs. */
  setFade(share: number): void {
    this.fade = share;
    this.host.setVolume(this.volume * share);
  }

  /** Stops because another tab took over. Unlike a press on Pause, it is no sign that the listener is here. */
  yieldPlayback(): void {
    this.dispatch((now) => ({ type: "user_pause", now }));
  }

  /** Under a voice or a jingle, whichever asks for less music. */
  setDuck(gain: number): void {
    this.voiceDuck = gain;
    this.applyDuck();
  }

  /** A pad the listener does not hear through the voice. Only while they are listening. */
  async playJingle(data: ArrayBuffer, musicGain: number): Promise<void> {
    if (this.closed || !this.listening()) return;
    this.jingles += 1;
    this.jingleDuck = musicGain;
    this.applyDuck();
    await this.host.playJingle(data);
    this.jingles -= 1;
    this.applyDuck();
  }

  /** Wants sound, was not stopped for being away, and playing has not failed. */
  private listening(): boolean {
    const { intent, transport } = this.state;
    return intent.wantsPlay && !intent.afkPaused && transport.kind !== "failed";
  }

  private applyDuck(): void {
    this.host.setDuck(this.deskHeld ? 0 : this.underVoice());
  }

  private underVoice(): number {
    return Math.min(this.voiceDuck, this.jingles > 0 ? this.jingleDuck : 1);
  }

  /** While a DJ's decks are what the listener hears, the station's music runs on silently, ready to come back. */
  setDeskHold(on: boolean): void {
    this.deskHeld = on;
    this.applyDuck();
  }

  /** What the decks should play at: the listener's volume, lowered under a voice or a jingle. Silent once they stop listening. */
  deskLevel(): number {
    return this.listening() ? this.volume * this.fade * this.underVoice() : 0;
  }

  /** Any sign the listener is there (a press, a key). Cheap; call it as often as you like. */
  noteActivity(): void {
    this.runAfk({ type: "activity", nowMonoMs: this.o.monoNow() });
  }

  /** "Keep listening". */
  confirmListening(): void {
    this.runAfk({ type: "user_confirm", nowMonoMs: this.o.monoNow(), intent: this.state.intent });
  }

  /**
   * New settings from the server: the idle prompt and the machine's numbers change from the next step on.
   * The deck pre-roll, the speed ease-back step and the idle check interval are read once, when the session is made.
   */
  applySettings(settings: PlayerSettings): void {
    this.settings = settings;
    this.clock.configure(settings);
    this.runAfk({ type: "update_config", config: settings.afk, nowMonoMs: this.o.monoNow() });
  }

  /** What this device can do now: applies from the next transition on. */
  setTier(tier: TierCapabilities): void {
    const allowed = this.o.canPreservePitch ? tier : { ...tier, allowTempoMatch: false };
    this.dispatch((now) => ({ type: "tier_changed", now, tier: allowed }));
  }

  /** Lets another controller (live voice) send the machine an event. */
  dispatch = (build: (now: MonoMs) => PlaybackEvent): void => {
    if (this.closed) return;
    const event = build(monoMs(this.o.monoNow()));
    const result = reducePlayback(this.state, event, this.settings.machine);
    if (event.type !== "wake" && event.type !== "deck_progress") console.log("probe", event.type, JSON.stringify(result.state.intent), result.state.audio, result.state.transport.kind, result.commands.map((c) => c.type).join(","), performance.now().toFixed(0));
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
    this.host.stopJingles();
    if (this.closed) return;
    this.dispatch((now) => ({ type: "user_pause", now }));
    this.host.close();
    this.closed = true;
    this.o.timers.clearTimeout(this.wakeTimer ?? 0);
    this.o.timers.clearInterval(this.afkTimer ?? 0);
    for (const controller of this.aborts) controller.abort();
    this.aborts.clear();
    this.stopPage();
    this.listeners.clear();
  }

  /** Reads the schedule again now, past any stored copy: a live DJ changed the queue. */
  refreshTimeline(): void {
    if (!this.closed) void this.loadTimeline(true);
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

  private syncClock(): Promise<boolean> {
    return this.clock.sync({
      samples: this.settings.clockSamples,
      maxRttMs: this.settings.clockMaxRttMs,
      monoNow: this.o.monoNow,
      open: () => !this.closed,
      read: async () => {
        const request = limitedRequest(this.o.timers, this.aborts, this.settings.requestTimeoutSeconds);
        try {
          return await request.limit(this.o.sources.fetchServerTime(this.o.channelId, request.controller.signal));
        } finally {
          request.done();
        }
      },
      use: (reading) => {
        const serverNow = this.serverNow() ?? reading.utc;
        this.dispatch((now) => ({ type: "clock_synced", now, serverNowUtcMs: utcMs(serverNow) }));
      },
    });
  }

  private async loadTimeline(fresh = false): Promise<void> {
    if (this.clock.snapshot === null) {
      if (!(await this.syncClock())) return;
    } else if (this.clock.wantsRead(this.o.monoNow())) {
      // The schedule is not kept waiting: it is read by the clock in use while a new one is fetched.
      void this.syncClock();
    }
    const request = limitedRequest(this.o.timers, this.aborts, this.settings.requestTimeoutSeconds);
    this.timelineSeq += 1;
    const mine = this.timelineSeq;
    try {
      const raw = await request.limit(this.o.sources.fetchTimeline(this.o.channelId, request.controller.signal, fresh));
      if (this.closed || mine !== this.timelineSeq) return;
      const { items } = parseScheduledTimeline(raw);
      const serverNow = this.serverNow();
      if (serverNow === null) return;
      this.dispatch((now) => ({ type: "timeline_loaded", now, items, serverNowUtcMs: utcMs(serverNow) }));
    } catch {
      // Quiet on purpose: the machine's refresh cooldown decides when to ask again.
    } finally {
      request.done();
    }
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
    if (!this.listening()) this.host.stopJingles();
    const status = derivePlaybackStatus(this.state, monoMs(this.o.monoNow()));
    const { current, next } = surroundingItems(this.state.timeline, this.serverNow());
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
}
