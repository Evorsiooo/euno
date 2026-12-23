import type { DeckId } from "../../../../core";
import type { AudioContextLike, DeckElement, DeckTimers, DecodedSound, GainLike, HeadSource } from "./audioParts";
import { fetchHead } from "./fetchHead";
import { limitedRequest } from "./limitedRequest";

/**
 * Exact start for a track with no lead-in. A media element cannot start on the audio clock, so the first seconds are
 * decoded ahead of time and played as a buffer at the exact moment, while the element starts silent behind a gate and
 * takes over when it is in step. Both go through the deck's own gain, so fades apply. Every step is optional: without
 * a head in time, the element starts as it always did.
 */
export type ExactStartSettings = {
  /** How much of the start is decoded and kept; `0` switches the feature off. */
  readonly headMs: number;
  /** The most of the file fetched for it. */
  readonly maxKb: number;
  /** How close the element must be to the head to take over early. */
  readonly toleranceMs: number;
  /** The crossfade from head to element. */
  readonly swapMs: number;
  /** How often the element is compared with the head. */
  readonly checkMs: number;
};

export type FetchHead = (url: string, maxBytes: number, signal: AbortSignal) => Promise<ArrayBuffer>;

export interface ExactStartOptions {
  readonly context: AudioContextLike;
  readonly timers: DeckTimers;
  readonly elements: Readonly<Record<DeckId, DeckElement>>;
  readonly fetchHead: FetchHead;
  readonly settings: () => ExactStartSettings;
  /** Whether this device may decode audio now (the top of the tier ladder). */
  readonly allowed: () => boolean;
  /** A start this far into a file or further has a lead-in, so the element alone will do. */
  readonly leadInMs: number;
  readonly requestTimeoutSeconds: () => number | undefined;
}

export type HeadTrack = { readonly url: string; readonly positionMs: number; readonly durationMs: number; readonly tempoRatio: number };

/** A start planned on the audio clock: at `when` the track is at `positionMs`. */
type Plan = { readonly when: number; readonly positionMs: number };
type Playing = Plan & {
  readonly source: HeadSource;
  readonly level: GainNodeLike;
  /** When the scheduled hand-over to the element begins, on the audio clock. */
  swapAt: number;
  timer: number | undefined;
  /** The element's position at the last look, and how far ahead of the head a seek must aim to land on it. */
  seen: number;
  sought: boolean;
  aheadS: number;
};
type Deck = { head: DecodedSound | null; plan: Plan | null; playing: Playing | null; request: AbortController | null; run: number };
type GainNodeLike = { readonly gain: GainLike; connect(next: unknown): unknown };

/** Less than this before the start and the buffer is not used: it could not be placed exactly. */
const MIN_LEAD_S = 0.02;
/** A head shorter than this gives the element no time to get in step. */
const MIN_HEAD_S = 0.5;
/** No seek this close to the hand-over: the element would still be seeking when it is wanted. */
const SEEK_MARGIN_S = 1;
const DEFAULT_TIMEOUT_S = 10;

/** What the player session supplies: how to read, and what the station and the device allow right now. */
export function exactStartParts(
  read: FetchHead = fetchHead,
  settings: () => { readonly exactStart: ExactStartSettings; readonly requestTimeoutSeconds?: number | undefined },
  allowed: () => boolean,
): Pick<ExactStartOptions, "fetchHead" | "settings" | "allowed" | "requestTimeoutSeconds"> {
  return { fetchHead: read, settings: () => settings().exactStart, allowed, requestTimeoutSeconds: () => settings().requestTimeoutSeconds };
}

export class ExactStart {
  private readonly decks: Record<DeckId, Deck> = { A: emptyDeck(), B: emptyDeck() };
  private readonly gates: Record<DeckId, GainNodeLike>;
  private readonly deckGains: Record<DeckId, unknown>;
  private readonly aborts = new Set<AbortController>();

  /** Puts a gate between each element's source and its deck gain. Call only where `supported`. */
  constructor(
    private readonly o: ExactStartOptions,
    sources: Readonly<Record<DeckId, { connect(next: unknown): unknown }>>,
    deckGains: Readonly<Record<DeckId, unknown>>,
  ) {
    this.deckGains = deckGains;
    const gate = (deck: DeckId): GainNodeLike => {
      const node = o.context.createGain();
      sources[deck].connect(node);
      node.connect(deckGains[deck]);
      return node;
    };
    this.gates = { A: gate("A"), B: gate("B") };
  }

  static supported(context: AudioContextLike): boolean {
    return context.createBuffer !== undefined && context.createBufferSource !== undefined && context.decodeAudioData !== undefined;
  }

  /** Fetches and decodes the start of a track loaded on `deck`, if it will need it. Never rejects. */
  prepare(deck: DeckId, track: HeadTrack): void {
    this.release(deck);
    const settings = this.o.settings();
    const noLeadIn = track.positionMs === 0 || track.positionMs < this.o.leadInMs;
    // A tempo-matched track plays at another speed, which a buffer can only do by changing pitch.
    if (!this.o.allowed() || settings.headMs <= 0 || !noLeadIn || track.tempoRatio !== 1) return;
    const state = this.decks[deck];
    const run = state.run;
    const request = limitedRequest(this.o.timers, this.aborts, this.o.requestTimeoutSeconds() ?? DEFAULT_TIMEOUT_S);
    state.request = request.controller;
    const read = async (): Promise<DecodedSound> => {
      const bytes = await this.o.fetchHead(track.url, settings.maxKb * 1_024, request.controller.signal);
      const decoded = (await this.o.context.decodeAudioData?.(bytes)) as DecodedSound;
      return this.trim(decoded, (track.positionMs + Math.min(settings.headMs, track.durationMs)) / 1_000);
    };
    request
      .limit(read())
      .then((head) => {
        if (state.run !== run) return;
        state.head = head;
        this.start(deck);
      })
      // Refused, late or unreadable: the element starts on its own.
      .catch(() => undefined)
      .finally(() => request.done());
  }

  /** The track on `deck` is to be heard from `positionMs` at `when` on the audio clock. */
  schedule(deck: DeckId, when: number, positionMs: number): void {
    this.cancel(deck);
    this.decks[deck].plan = { when, positionMs };
    this.start(deck);
  }

  /** Where the sound of `deck` is while the head is what is heard, else `null`. */
  positionMs(deck: DeckId): number | null {
    const playing = this.decks[deck].playing;
    const now = this.o.context.currentTime;
    if (playing === null || now < playing.when || now >= playing.swapAt) return null;
    return playing.positionMs + (now - playing.when) * 1_000;
  }

  /** Compares the element with the head: hands over if it is in step, otherwise moves it while it is silent. */
  check(deck: DeckId): void {
    const playing = this.decks[deck].playing;
    if (playing === null) return;
    const now = this.o.context.currentTime;
    if (now >= playing.swapAt) {
      this.o.timers.clearInterval(playing.timer ?? 0);
      return;
    }
    if (now < playing.when) return;
    const el = this.o.elements[deck];
    const moved = el.currentTime !== playing.seen;
    playing.seen = el.currentTime;
    // Not running (yet, or again after a seek): there is nothing to compare.
    if (!moved || el.seeking === true || el.paused === true) return;
    const expected = playing.positionMs / 1_000 + (now - playing.when);
    const offS = el.currentTime - expected;
    if (Math.abs(offS) * 1_000 <= this.o.settings().toleranceMs) {
      this.handOver(deck, playing, now);
    } else if (playing.swapAt - now > SEEK_MARGIN_S) {
      // After a seek, what is still missing is the time the seek itself took.
      if (playing.sought) playing.aheadS -= offS;
      playing.sought = true;
      el.currentTime = Math.max(0, expected + playing.aheadS);
      playing.seen = el.currentTime;
    }
  }

  /** Drops a planned or sounding start and lets the element be heard. The decoded head is kept. */
  cancel(deck: DeckId): void {
    const state = this.decks[deck];
    state.plan = null;
    const playing = state.playing;
    if (playing === null) return;
    state.playing = null;
    this.o.timers.clearInterval(playing.timer ?? 0);
    playing.source.stop();
    playing.source.disconnect();
    const gate = this.gates[deck].gain;
    gate.cancelScheduledValues(0);
    gate.value = 1;
  }

  /** Cancels, stops the fetch and forgets the decoded audio. */
  release(deck: DeckId): void {
    this.cancel(deck);
    const state = this.decks[deck];
    state.run += 1;
    state.request?.abort();
    state.request = null;
    state.head = null;
  }

  close(): void {
    this.release("A");
    this.release("B");
  }

  /** Keeps only what will be played, so a low bit rate cannot mean minutes of decoded audio. */
  private trim(decoded: DecodedSound, seconds: number): DecodedSound {
    const length = Math.min(decoded.length, Math.ceil(seconds * decoded.sampleRate));
    const kept = this.o.context.createBuffer?.(decoded.numberOfChannels, length, decoded.sampleRate) as DecodedSound;
    for (let channel = 0; channel < decoded.numberOfChannels; channel += 1) {
      kept.getChannelData(channel).set(decoded.getChannelData(channel).subarray(0, length));
    }
    return kept;
  }

  private start(deck: DeckId): void {
    const { head, plan, playing } = this.decks[deck];
    const context = this.o.context;
    if (head === null || plan === null || playing !== null || plan.when - context.currentTime < MIN_LEAD_S) return;
    const offsetS = plan.positionMs / 1_000;
    // The end of a cut-off file may not decode cleanly, so the hand-over is over before it.
    const lengthS = head.duration - offsetS - 0.05;
    if (lengthS < MIN_HEAD_S) return;
    const { swapMs, checkMs } = this.o.settings();
    const source = context.createBufferSource?.() as HeadSource;
    const level = context.createGain();
    source.buffer = head;
    source.connect(level);
    level.connect(this.deckGains[deck]);
    const endAt = plan.when + lengthS;
    const swapAt = endAt - swapMs / 1_000;
    // The hand-over is placed on the audio clock now, so it happens even if no timer ever runs again.
    crossfade(level.gain, this.gates[deck].gain, plan.when, swapAt, endAt);
    source.start(plan.when, offsetS);
    source.stop(endAt);
    this.decks[deck].playing = {
      ...plan,
      source,
      level,
      swapAt,
      timer: this.o.timers.setInterval(() => this.check(deck), checkMs),
      seen: this.o.elements[deck].currentTime,
      sought: false,
      aheadS: 0,
    };
  }

  private handOver(deck: DeckId, playing: Playing, now: number): void {
    const endAt = now + this.o.settings().swapMs / 1_000;
    const gate = this.gates[deck].gain;
    playing.level.gain.cancelScheduledValues(now);
    gate.cancelScheduledValues(now);
    crossfade(playing.level.gain, gate, now, now, endAt);
    playing.source.stop(endAt);
    playing.swapAt = now;
    this.o.timers.clearInterval(playing.timer ?? 0);
  }
}

/**
 * Connects each element's source to its deck gain: through the gate of an exact start where one is wanted and the
 * context can decode, else straight (and `null` is returned).
 */
export function wireExactStart(
  options: ExactStartOptions | undefined,
  context: AudioContextLike,
  sources: Readonly<Record<DeckId, { connect(next: unknown): unknown }>>,
  deckGains: Readonly<Record<DeckId, unknown>>,
): ExactStart | null {
  if (options !== undefined && ExactStart.supported(context)) return new ExactStart(options, sources, deckGains);
  sources.A.connect(deckGains.A);
  sources.B.connect(deckGains.B);
  return null;
}

/** The head alone from `from`, then over to the element between `swapAt` and `endAt`. */
function crossfade(head: GainLike, gate: GainLike, from: number, swapAt: number, endAt: number): void {
  head.setValueAtTime(1, from);
  head.setValueAtTime(1, swapAt);
  head.linearRampToValueAtTime(0, endAt);
  gate.setValueAtTime(0, from);
  gate.setValueAtTime(0, swapAt);
  gate.linearRampToValueAtTime(1, endAt);
}

function emptyDeck(): Deck {
  return { head: null, plan: null, playing: null, request: null, run: 0 };
}
