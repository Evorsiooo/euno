/**
 * A small fake host for the playback machine. It runs the machine against a
 * simulated clock, executes the commands the way a browser would (loads take
 * time, a scheduled fade runs on its own clock, position reports arrive) and
 * records what was audible, so tests can check for gaps and double playback.
 */
import {
  createPlaybackState,
  mediaMs,
  monoMs,
  parseScheduledTimeline,
  reducePlayback,
  utcMs,
  type DeckId,
  type PlaybackCommand,
  type PlaybackEvent,
  type PlaybackMachineConfig,
  type PlaybackState,
  type ScheduledTimelineItem,
} from "../../../core";

export const SERVER_OFFSET_MS = 1_700_000_000_000;

export function makeItem(id: string, startOffsetMs: number, durationMs: number, extra: Partial<ScheduledTimelineItem> = {}): ScheduledTimelineItem {
  return {
    channelId: "ch-1",
    itemId: id,
    trackId: `tr-${id}`,
    mediaUrl: `https://cdn.example/${id}.opus`,
    startUtcMs: SERVER_OFFSET_MS + startOffsetMs,
    durationMs,
    cueInMs: 0,
    integratedLufs: null,
    truePeakDb: null,
    isJingle: false,
    ...extra,
  };
}

interface DeckHost {
  generation: number;
  itemId: string | null;
  playing: boolean;
  basePosition: number;
  baseAt: number;
  rate: number;
  /** A speed ramp the host was asked to run (monotonic ms). Before it starts the deck keeps `rate`; after it ends it holds `to`. */
  ramp: { readonly startAt: number; readonly durationMs: number; readonly from: number; readonly to: number } | null;
  audibleSince: number | null;
}

interface Action {
  readonly at: number;
  readonly seq: number;
  readonly run: () => void;
}

export interface SimOptions {
  readonly config?: PlaybackMachineConfig;
  /** The host only runs wake timers on multiples of this (a throttled background tab). Media events still arrive. */
  readonly throttleMs?: number;
  readonly loadDelayMs?: number;
  readonly progressEveryMs?: number;
  readonly failUrls?: ReadonlySet<string>;
  readonly engineProfile?: "standard" | "webkit" | "firefox";
}

export class Sim {
  now = 1_000;
  state: PlaybackState;
  readonly commands: PlaybackCommand[] = [];
  readonly events: PlaybackEvent[] = [];
  timeline: ScheduledTimelineItem[] = [];
  readonly audible: { deck: DeckId; from: number; to: number }[] = [];
  readonly decks: Record<DeckId, DeckHost> = { A: this.emptyHost(), B: this.emptyHost() };
  failUrls: Set<string>;
  loadDelayMs: number;
  mediaEvents = true;
  /** This many audio requests are never answered. */
  ignoreUnlocks = 0;
  private queue: Action[] = [];
  private seq = 0;
  private wakeToken = 0;

  constructor(private readonly options: SimOptions = {}) {
    this.state = createPlaybackState({ channelId: "ch-1", engineProfile: options.engineProfile ?? "standard" });
    this.failUrls = new Set(options.failUrls ?? []);
    this.loadDelayMs = options.loadDelayMs ?? 200;
    this.schedule(this.options.progressEveryMs ?? 250, () => this.progressLoop());
  }

  private emptyHost(): DeckHost {
    return { generation: 0, itemId: null, playing: false, basePosition: 0, baseAt: 0, rate: 1, ramp: null, audibleSince: null };
  }

  private serverToMono(utc: number): number {
    return utc - SERVER_OFFSET_MS;
  }

  serverNow(at = this.now): number {
    return at + SERVER_OFFSET_MS;
  }

  private schedule(at: number, run: () => void): void {
    this.queue.push({ at, seq: this.seq++, run });
  }

  /** Sends an event now and executes the commands the machine returns. */
  send(build: (now: ReturnType<typeof monoMs>) => PlaybackEvent): void {
    const event = build(monoMs(this.now));
    this.events.push(event);
    const result = reducePlayback(this.state, event, this.options.config);
    this.state = result.state;
    for (const command of result.commands) {
      this.commands.push(command);
      this.execute(command);
    }
    this.armWake(result.nextWakeMono);
  }

  private armWake(nextWake: number | null): void {
    this.wakeToken += 1;
    if (nextWake === null) {
      return;
    }
    const token = this.wakeToken;
    const throttle = this.options.throttleMs ?? 0;
    const at = throttle > 0 ? Math.ceil(nextWake / throttle) * throttle : nextWake;
    this.schedule(Math.max(at, this.now), () => {
      if (token === this.wakeToken) {
        this.send((now) => ({ type: "wake", now, randomUnit: 0.5 }));
      }
    });
  }

  private audibleStart(deck: DeckId): void {
    if (this.decks[deck].audibleSince === null) {
      this.decks[deck].audibleSince = this.now;
    }
  }

  private audibleStop(deck: DeckId): void {
    const host = this.decks[deck];
    if (host.audibleSince !== null) {
      this.audible.push({ deck, from: host.audibleSince, to: this.now });
      host.audibleSince = null;
    }
  }

  /** Media ms the deck covers between two moments: the integral of its rate, including any ramp. */
  private covered(host: DeckHost, from: number, to: number): number {
    const ramp = host.ramp;
    if (ramp === null) {
      return (to - from) * host.rate;
    }
    const end = ramp.startAt + ramp.durationMs;
    const rateAt = (t: number): number => (t <= ramp.startAt ? host.rate : t >= end ? ramp.to : ramp.from + ((ramp.to - ramp.from) * (t - ramp.startAt)) / ramp.durationMs);
    const cuts = [from, ...[ramp.startAt, end].filter((t) => t > from && t < to), to];
    let total = 0;
    for (let i = 0; i + 1 < cuts.length; i += 1) {
      const a = cuts[i] as number;
      const b = cuts[i + 1] as number;
      total += ((rateAt(a) + rateAt(b)) / 2) * (b - a);
    }
    return total;
  }

  position(deck: DeckId, at = this.now): number {
    const host = this.decks[deck];
    return host.playing ? Math.round(host.basePosition + this.covered(host, host.baseAt, at)) : host.basePosition;
  }

  private startDeck(deck: DeckId, positionMs: number): void {
    const host = this.decks[deck];
    host.playing = true;
    host.basePosition = positionMs;
    host.baseAt = this.now;
    this.audibleStart(deck);
  }

  private execute(command: PlaybackCommand): void {
    switch (command.type) {
      case "unlock_audio":
        if (this.ignoreUnlocks > 0) {
          this.ignoreUnlocks -= 1;
          return;
        }
        this.schedule(this.now + 10, () => this.send((now) => ({ type: "audio_unlocked", now })));
        break;
      case "load_deck": {
        this.decks[command.deck] = { ...this.emptyHost(), generation: command.generation, itemId: command.item.itemId, basePosition: command.startPositionMs };
        this.schedule(this.now + this.loadDelayMs, () => this.finishLoad(command.deck, command.generation, command.item.mediaUrl));
        break;
      }
      case "play_deck":
        this.startDeck(command.deck, command.positionMs);
        break;
      case "pause_deck":
      case "release_deck":
        this.decks[command.deck].basePosition = this.position(command.deck);
        this.decks[command.deck].playing = false;
        this.audibleStop(command.deck);
        break;
      case "schedule_transition": {
        const startAt = Math.max(this.now, command.startsAtUtcMs - SERVER_OFFSET_MS);
        const { toDeck, toGeneration, toStartPositionMs } = command;
        this.schedule(startAt, () => {
          if (this.decks[toDeck].generation === toGeneration && this.decks[toDeck].itemId !== null) {
            this.startDeck(toDeck, toStartPositionMs);
          }
        });
        break;
      }
      case "request_timeline_refresh":
        this.schedule(this.now + 100, () =>
          this.send((now) => ({
            type: "timeline_loaded",
            now,
            items: parseScheduledTimeline(this.timeline).items,
            serverNowUtcMs: utcMs(this.serverNow()),
          })),
        );
        break;
      case "resync_clock":
        this.schedule(this.now + 50, () => this.send((now) => ({ type: "clock_synced", now, serverNowUtcMs: utcMs(this.serverNow()) })));
        break;
      case "cancel_transition":
      case "report_failure":
        break;
      default:
        this.executeSpeed(command);
    }
  }

  /** Seeks and speed changes. */
  private executeSpeed(command: Extract<PlaybackCommand, { type: "seek_deck" | "set_deck_rate" | "ramp_deck_rate" }>): void {
    switch (command.type) {
      case "seek_deck":
        this.decks[command.deck].basePosition = command.positionMs;
        this.decks[command.deck].baseAt = this.now;
        break;
      case "set_deck_rate":
        this.decks[command.deck].basePosition = this.position(command.deck);
        this.decks[command.deck].baseAt = this.now;
        this.decks[command.deck].rate = command.rate;
        break;
      case "ramp_deck_rate": {
        const host = this.decks[command.deck];
        if (host.generation === command.generation) {
          host.basePosition = this.position(command.deck);
          host.baseAt = this.now;
          host.ramp = { startAt: this.serverToMono(command.startsAtUtcMs), durationMs: command.durationMs, from: command.fromRate, to: command.toRate };
        }
        break;
      }
    }
  }

  private finishLoad(deck: DeckId, generation: number, url: string): void {
    if (this.decks[deck].generation !== generation) {
      return;
    }
    if (this.failUrls.has(url)) {
      this.send((now) => ({ type: "deck_error", now, deck, generation, code: "network", randomUnit: 0.5 }));
      return;
    }
    this.send((now) => ({ type: "deck_ready", now, deck, generation, durationMs: 600_000 }));
  }

  private progressLoop(): void {
    if (this.mediaEvents) {
      for (const deck of ["A", "B"] as const) {
        const host = this.decks[deck];
        if (host.playing && host.itemId !== null) {
          this.send((now) => ({ type: "deck_progress", now, deck, generation: host.generation, mediaMs: mediaMs(Math.max(0, this.position(deck))) }));
        }
      }
    }
    this.schedule(this.now + (this.options.progressEveryMs ?? 250), () => this.progressLoop());
  }

  /** Runs the simulation until `untilMono`. */
  run(untilMono: number): void {
    for (;;) {
      this.queue.sort((a, b) => a.at - b.at || a.seq - b.seq);
      const next = this.queue[0];
      if (next === undefined || next.at > untilMono) {
        break;
      }
      this.queue.shift();
      this.now = Math.max(this.now, next.at);
      next.run();
    }
    this.now = Math.max(this.now, untilMono);
  }

  /** Total ms in `[from, to)` where no deck was audible. */
  silentMs(from: number, to: number): number {
    const intervals = [...this.audible];
    for (const deck of ["A", "B"] as const) {
      const since = this.decks[deck].audibleSince;
      if (since !== null) {
        intervals.push({ deck, from: since, to: Number.MAX_SAFE_INTEGER });
      }
    }
    let silent = 0;
    for (let t = from; t < to; t += 10) {
      if (!intervals.some((i) => i.from <= t && t < i.to)) {
        silent += 10;
      }
    }
    return silent;
  }

  /** Starts playback the way a listener would: tap play, audio unlocks, timeline arrives. */
  start(): void {
    this.send((now) => ({ type: "user_play", now }));
    this.send((now) => ({ type: "timeline_loaded", now, items: parseScheduledTimeline(this.timeline).items, serverNowUtcMs: utcMs(this.serverNow()) }));
    this.run(this.now + 20);
  }
}
