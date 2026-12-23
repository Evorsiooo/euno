import { mediaMs, type DeckId, type MonoMs, type PlaybackCommand, type PlaybackEvent } from "../../../../core";
import type { AudioContextLike, DeckElement, DeckTimers, GainLike, LevelSource } from "./audioParts";
import { wireExactStart, type ExactStart, type ExactStartOptions } from "./exactStart";
import { equalPower } from "./fadeCurve";
import { Jingles } from "./jingles";

export type { AudioContextLike, DeckElement, DeckTimers, GainLike };

export type SendEvent = (build: (now: MonoMs) => PlaybackEvent) => void;

export interface DeckHostOptions {
  readonly elements: Readonly<Record<DeckId, DeckElement>>;
  readonly context: AudioContextLike;
  readonly timers: DeckTimers;
  /** The server's time now, from the machine's own clock reading. */
  readonly serverNowUtcMs: () => number;
  readonly send: SendEvent;
  readonly random: () => number;
  /** How early a deck with lead-in starts before it must be heard; its gain opens on the audio clock. Admin setting. */
  readonly preRollMs: number;
  /** How often a speed ramp steps. Admin setting. */
  readonly rampStepMs: number;
  /** Whether the element keeps pitch when its speed changes. Without it tempo matching must be off. */
  readonly canPreservePitch: boolean;
  /** How late the output device plays, from `outputDelayMs`; `null` when the browser cannot say right now. */
  readonly outputDelayMs?: () => number | null;
  /** Decoded starts for tracks with no lead-in (see `exactStart.ts`); without it they start by timer. */
  readonly exactStart?: Pick<ExactStartOptions, "fetchHead" | "settings" | "allowed" | "requestTimeoutSeconds">;
}

type DeckCommand = Extract<
  PlaybackCommand,
  { type: "load_deck" | "play_deck" | "pause_deck" | "release_deck" | "seek_deck" | "set_deck_rate" | "ramp_deck_rate" | "schedule_transition" | "unlock_audio" | "cancel_transition" }
>;

/**
 * Carries out the playback machine's deck commands on two audio elements and one audio context, and reports
 * what the elements do back as events. It holds no rules: when to load, fade or recover is the machine's job.
 */
export class DeckHost {
  private readonly o: DeckHostOptions;
  /**
   * How far the elements run ahead of the schedule, so that what leaves the speakers is on it. The machine is told
   * positions with this taken off. A reading the browser cannot give keeps the last one; before the first it is 0.
   */
  private outputDelay = 0;
  private readonly gains: Record<DeckId, { readonly gain: GainLike }>;
  private readonly exact: ExactStart | null;
  private readonly master: { readonly gain: GainLike; connect(next: unknown): unknown };
  /** After the volume: lowers the music under a live voice. */
  private readonly duck: { readonly gain: GainLike; connect(next: unknown): unknown };
  private readonly pads: { readonly gain: GainLike; connect(next: unknown): unknown };
  /** Everything the player makes goes through here to the speakers, so the meter sees all of it. */
  readonly output: unknown;
  /** Reads the loudness of `output`, or `null` where the browser cannot. */
  readonly meter: LevelSource | null = null;
  private readonly jingles: Jingles;
  private readonly generation: Record<DeckId, number> = { A: 0, B: 0 };
  private readonly expectedPause: Record<DeckId, boolean> = { A: false, B: false };
  private readonly rampTimer: Partial<Record<DeckId, number>> = {};
  private readonly startTimer: Partial<Record<DeckId, number>> = {};
  /** By incoming deck: what the planned fade takes away from, so it can be given back. */
  private readonly outgoing: Partial<Record<DeckId, { readonly deck: DeckId; readonly gain: number }>> = {};

  constructor(options: DeckHostOptions) {
    this.o = options;
    const { context, elements } = options;
    const output = context.createGain();
    output.connect(context.destination);
    this.output = output;
    if (context.createAnalyser !== undefined) {
      this.meter = context.createAnalyser();
      output.connect(this.meter);
    }
    // Each deck has its own gain (fades run on the audio clock); both go through one master gain (the volume).
    this.master = context.createGain();
    const makeGain = (): { readonly gain: GainLike; connect(next: unknown): unknown } => {
      const node = context.createGain();
      node.connect(this.master);
      return node;
    };
    const gains = { A: makeGain(), B: makeGain() };
    this.gains = gains;
    const sources = { A: context.createMediaElementSource(elements.A), B: context.createMediaElementSource(elements.B) };
    this.duck = context.createGain();
    this.duck.connect(output);
    this.master.connect(this.duck);
    // Jingles go past the gain that lowers the music, and follow the volume.
    this.pads = context.createGain();
    this.pads.connect(output);
    this.jingles = new Jingles(context, this.pads);
    this.exact = wireExactStart(options.exactStart && { ...options.exactStart, context, timers: options.timers, elements, leadInMs: options.preRollMs }, context, sources, gains);
    for (const deck of ["A", "B"] as const) this.listen(deck);
    context.addEventListener("statechange", () => {
      // Audio that comes back by itself (the end of a call) picks up again; a listener who was stopped stays stopped.
      this.o.send((now) => ({ type: context.state === "running" ? "audio_unlocked" : "audio_interrupted", now }));
    });
  }

  /** The listener's volume, `0` to `1`. It applies to both decks. */
  setVolume(volume: number): void {
    this.master.gain.value = Math.min(1, Math.max(0, volume));
    this.pads.gain.value = this.master.gain.value;
  }

  setDuck(gain: number): void {
    const target = Math.min(1, Math.max(0, gain));
    // Eased where the browser can, so the step down is not a click.
    const param = this.duck.gain as GainLike & { setTargetAtTime?: (value: number, at: number, constant: number) => unknown };
    if (param.setTargetAtTime === undefined) param.value = target;
    else param.setTargetAtTime(target, this.o.context.currentTime, 0.05);
  }

  /** Plays a jingle over the music at the listener's volume. Resolves when it has finished or been stopped, or at once when it cannot be played. */
  playJingle(data: ArrayBuffer): Promise<void> {
    return this.jingles.play(data);
  }

  /** The listener stopped listening: nothing of a jingle goes on. */
  stopJingles(): void {
    this.jingles.stop();
  }

  /** The session is over: decoded audio and its sources are let go. */
  close(): void {
    this.stopJingles();
    this.exact?.close();
  }

  /** Whether this device can change speed without changing pitch (tempo matching needs it). */
  get tempoCapable(): boolean {
    return this.o.canPreservePitch;
  }

  private listen(deck: DeckId): void {
    const el = this.o.elements[deck];
    el.addEventListener("timeupdate", () => {
      this.exact?.check(deck);
      // While a decoded head is what is heard, the machine is told where that is, not the silent element.
      const at = this.exact?.positionMs(deck) ?? el.currentTime * 1_000;
      this.o.send((now) => ({ type: "deck_progress", now, deck, generation: this.generation[deck], mediaMs: mediaMs(Math.max(0, at - this.outputDelay)) }));
    });
    el.addEventListener("error", () =>
      this.o.send((now) => ({ type: "deck_error", now, deck, generation: this.generation[deck], code: "network", randomUnit: this.o.random() })),
    );
    el.addEventListener("pause", () => {
      if (!this.expectedPause[deck] && !el.ended) {
        this.exact?.cancel(deck);
        this.o.send((now) => ({ type: "deck_paused", now, deck, generation: this.generation[deck] }));
      }
    });
  }

  /** Carries out one command. Unknown kinds are ignored on purpose (a newer machine than host). */
  execute(command: PlaybackCommand): void {
    switch (command.type) {
      case "unlock_audio":
        void this.o.context.resume().then(
          () => this.o.send((now) => ({ type: "audio_unlocked", now })),
          () => this.o.send((now) => ({ type: "audio_interrupted", now })),
        );
        return;
      case "load_deck":
      case "play_deck":
      case "pause_deck":
      case "release_deck":
      case "seek_deck":
      case "set_deck_rate":
      case "ramp_deck_rate":
      case "schedule_transition":
      case "cancel_transition":
        this.deckCommand(command);
        return;
      case "report_failure":
        // The diagnostics record for whoever opens the console; the listener only sees the vague player text.
        console.warn(`Playback stopped after ${command.attempts} tries (${command.code}).`);
        return;
      default:
        return;
    }
  }

  private deckCommand(command: DeckCommand): void {
    switch (command.type) {
      case "load_deck":
        this.load(command);
        return;
      case "play_deck":
        this.expectedPause[command.deck] = false;
        this.readOutputDelay();
        // A delay big enough to be corrected is not left to the usual tolerance.
        this.play(command.deck, command.positionMs + this.outputDelay, this.outputDelay > 40 ? 40 : 300);
        return;
      case "pause_deck":
        this.stop(command.deck, false);
        return;
      case "release_deck":
        this.stop(command.deck, true);
        return;
      case "seek_deck":
        this.readOutputDelay();
        this.o.elements[command.deck].currentTime = (command.positionMs + this.outputDelay) / 1_000;
        return;
      case "set_deck_rate":
        this.o.elements[command.deck].playbackRate = command.rate;
        return;
      case "ramp_deck_rate":
        this.ramp(command);
        return;
      case "schedule_transition":
        this.transition(command);
        return;
      case "cancel_transition":
        this.cancelTransition(command.toDeck);
        return;
      default:
        return;
    }
  }

  private load(cmd: Extract<PlaybackCommand, { type: "load_deck" }>): void {
    const el = this.o.elements[cmd.deck];
    const gain = this.gains[cmd.deck].gain;
    gain.cancelScheduledValues(0);
    gain.value = cmd.gain;
    this.generation[cmd.deck] = cmd.generation;
    this.expectedPause[cmd.deck] = false;
    this.o.timers.clearInterval(this.rampTimer[cmd.deck] ?? 0);
    this.o.timers.clearTimeout(this.startTimer[cmd.deck] ?? 0);
    el.preservesPitch = true;
    el.playbackRate = 1;
    el.preload = "auto";
    // Stored audio is on another address than the app. Without this the audio context gets silence from it, with no
    // error, so the storage must also allow the site to read its files (CORS).
    el.crossOrigin = "anonymous";
    el.src = cmd.item.mediaUrl;
    this.exact?.prepare(cmd.deck, { url: cmd.item.mediaUrl, positionMs: cmd.startPositionMs, durationMs: cmd.item.durationMs, tempoRatio: cmd.item.tempoRatio });
    el.addEventListener(
      "canplay",
      () => {
        if (this.generation[cmd.deck] !== cmd.generation) return;
        el.currentTime = cmd.startPositionMs / 1_000;
        const durationMs = Number.isFinite(el.duration) ? Math.round(el.duration * 1_000) : 0;
        this.o.send((now) => ({ type: "deck_ready", now, deck: cmd.deck, generation: cmd.generation, durationMs }));
      },
      { once: true },
    );
  }

  private readOutputDelay(): void {
    this.outputDelay = this.o.outputDelayMs?.() ?? this.outputDelay;
  }

  private play(deck: DeckId, positionMs: number, toleranceMs = 300): void {
    const el = this.o.elements[deck];
    if (Math.abs(el.currentTime * 1_000 - positionMs) > toleranceMs) el.currentTime = positionMs / 1_000;
    el.play().catch(() => {
      this.o.send((now) => ({ type: "audio_interrupted", now }));
    });
  }

  private stop(deck: DeckId, release: boolean): void {
    const el = this.o.elements[deck];
    this.expectedPause[deck] = true;
    if (release) {
      this.o.timers.clearInterval(this.rampTimer[deck] ?? 0);
      this.o.timers.clearTimeout(this.startTimer[deck] ?? 0);
    }
    el.pause();
    if (release) this.exact?.release(deck);
    else this.exact?.cancel(deck);
    if (release) {
      el.removeAttribute("src");
      el.load();
    }
  }

  private ramp(cmd: Extract<PlaybackCommand, { type: "ramp_deck_rate" }>): void {
    const { timers, serverNowUtcMs, elements } = this.o;
    timers.clearInterval(this.rampTimer[cmd.deck] ?? 0);
    const step = (): void => {
      if (this.generation[cmd.deck] !== cmd.generation) {
        timers.clearInterval(this.rampTimer[cmd.deck] ?? 0);
        return;
      }
      const into = serverNowUtcMs() - cmd.startsAtUtcMs;
      const progress = cmd.durationMs === 0 ? (into >= 0 ? 1 : 0) : Math.min(1, Math.max(0, into / cmd.durationMs));
      elements[cmd.deck].playbackRate = cmd.fromRate + (cmd.toRate - cmd.fromRate) * progress;
      if (progress >= 1) timers.clearInterval(this.rampTimer[cmd.deck] ?? 0);
    };
    step();
    this.rampTimer[cmd.deck] = timers.setInterval(step, this.o.rampStepMs);
  }

  /** Undoes a fade that was only planned: the start is dropped and the outgoing deck keeps its level. */
  private cancelTransition(toDeck: DeckId): void {
    this.o.timers.clearTimeout(this.startTimer[toDeck] ?? 0);
    this.exact?.cancel(toDeck);
    const planned = this.outgoing[toDeck];
    if (planned === undefined) return;
    const gain = this.gains[planned.deck].gain;
    gain.cancelScheduledValues(0);
    gain.value = planned.gain;
    gain.setValueAtTime(planned.gain, this.o.context.currentTime);
  }

  private transition(cmd: Extract<PlaybackCommand, { type: "schedule_transition" }>): void {
    const { context, timers } = this.o;
    this.readOutputDelay();
    const lead = this.outputDelay;
    const untilHeardMs = cmd.startsAtUtcMs - this.o.serverNowUtcMs();
    // Everything happens the output delay early, so it is heard on time.
    const delayMs = Math.max(0, untilHeardMs - lead);
    // What of that lead there was no time for: the incoming track starts that far in.
    const missedMs = Math.min(lead, Math.max(0, lead - untilHeardMs));
    // The fade is placed on the audio clock, so a throttled page cannot delay it.
    const when = context.currentTime + delayMs / 1_000;
    const fadeS = cmd.fadeMs / 1_000;
    const ramp = (deck: DeckId, from: number, to: number): void => {
      const g = this.gains[deck].gain;
      g.cancelScheduledValues(0);
      g.setValueAtTime(from, context.currentTime);
      g.setValueAtTime(from, when);
      if (fadeS <= 0) g.setValueAtTime(to, when);
      else if (cmd.curve === "equal_power" && g.setValueCurveAtTime !== undefined) g.setValueCurveAtTime(equalPower(from, to), when, fadeS);
      else g.linearRampToValueAtTime(to, when + fadeS);
    };
    this.outgoing[cmd.toDeck] = { deck: cmd.fromDeck, gain: cmd.fromGain };
    ramp(cmd.toDeck, 0, cmd.toGain);
    ramp(cmd.fromDeck, cmd.fromGain, 0);
    this.exact?.schedule(cmd.toDeck, when, cmd.toStartPositionMs + missedMs);
    const begin = (positionMs: number): void => {
      if (this.generation[cmd.toDeck] !== cmd.toGeneration) return;
      this.expectedPause[cmd.toDeck] = false;
      this.play(cmd.toDeck, positionMs);
    };
    // A media element cannot start on the audio clock, so a deck with lead-in starts a little early, silent
    // behind its gain; only the moment it becomes audible is exact.
    const preRoll = Math.min(this.o.preRollMs, cmd.toStartPositionMs, delayMs);
    timers.clearTimeout(this.startTimer[cmd.toDeck] ?? 0);
    if (preRoll > 0) {
      this.startTimer[cmd.toDeck] = timers.setTimeout(
        () => begin(cmd.toStartPositionMs - preRoll + Math.max(0, preRoll - (cmd.startsAtUtcMs - lead - this.o.serverNowUtcMs()))),
        delayMs - preRoll,
      );
    } else {
      this.startTimer[cmd.toDeck] = timers.setTimeout(() => begin(cmd.toStartPositionMs + missedMs), delayMs);
    }
  }
}
