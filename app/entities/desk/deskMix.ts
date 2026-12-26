/**
 * The two desk decks in one browser: each file through a three-band EQ, its own gain and the crossfader. The DJ
 * hears it this way, and each listener's player makes the same mix from the same state, so no music is sent live.
 */
import { gainDbToLinear } from "../../../core/automix/loudness";
import { computeCrossfaderGains, computeThreeBandEqGains } from "../../../core/studio/mixerGraph";
import { studioDeckPositionAt, type StudioSnapshot } from "../../../core/studio/snapshot";
import type { StudioDeckId } from "../../../core/studio/protocolTypes";

export type DeskState = Pick<StudioSnapshot, "decks" | "crossfader">;
export type DeskTrack = { readonly url: string; readonly title: string; readonly artist: string; readonly durationMs: number; readonly gainDb: number; /** Sent with a replay, which lists and shows the songs. */ readonly coverUrl?: string | null; /** Known only where the desk was loaded from the Library; drawn on the desk, not used to play. */ readonly bpm?: number | null; readonly beatOffsetMs?: number | null };
export type DeskTracks = Readonly<Record<string, DeskTrack>>;

/** `HTMLMediaElement.HAVE_CURRENT_DATA`: there is sound for the current moment. */
const HAVE_CURRENT_DATA = 2;
/** Samples a deck's meter looks at: about a hundredth of a second. */
const METER_SAMPLES = 512;
/** A share of the crossfader below this is not heard at all. */
const SILENT_SHARE = 0.001;
/** The corner frequencies of the low and high shelves and the middle of the mid band. */
const EQ_HZ = { low: 250, mid: 1_000, high: 4_000 } as const;
const DECKS: readonly StudioDeckId[] = ["A", "B"];

type Channel = { meter?: { readonly node: AnalyserNode; readonly samples: Float32Array<ArrayBuffer> }; readonly element: HTMLAudioElement; readonly low: BiquadFilterNode; readonly mid: BiquadFilterNode; readonly high: BiquadFilterNode; readonly gain: GainNode; trackId: string | null };

export type DeskMixOptions = {
  readonly context: AudioContext;
  readonly makeElement?: () => HTMLAudioElement;
  /** How far a deck may wander before it is moved, in ms (the admin's setting). */
  readonly driftMs: () => number;
  /** Where the decks go; the speakers when not given. */
  readonly output?: AudioNode;
};

/**
 * Whether a deck should be sounding, and where its element should be: at the playing position, at its starting point
 * while it waits to play or stands still, and nowhere in particular (`null`) once it has run out.
 */
function aim(deck: DeskState["decks"]["A"], durationMs: number, nowUtcMs: number): { readonly due: boolean; readonly seconds: number | null } {
  const waiting = !deck.playing || nowUtcMs < deck.positionAtUtcMs;
  if (waiting) return { due: false, seconds: deck.positionMs / 1_000 };
  const positionMs = studioDeckPositionAt(deck, nowUtcMs);
  return positionMs < durationMs ? { due: true, seconds: positionMs / 1_000 } : { due: false, seconds: null };
}

/** Each deck's part of what is heard: the crossfader's, or with `cue` only the cued decks. */
function sharesOf(state: DeskState, cue: boolean): Readonly<Record<StudioDeckId, number>> {
  const { A, B } = state.decks;
  if (cue && (A.pfl || B.pfl)) return { A: A.pfl ? 1 : 0, B: B.pfl ? 1 : 0 };
  const fader = computeCrossfaderGains(state.crossfader.position, state.crossfader.curve);
  return { A: fader.deckAGain, B: fader.deckBGain };
}

/** A deck's EQ and loudness. */
function tune(channel: Channel, deck: DeskState["decks"]["A"], gain: number): void {
  const eq = computeThreeBandEqGains(deck.eq.lowDb, deck.eq.midDb, deck.eq.highDb);
  channel.low.gain.value = eq.lowDb;
  channel.mid.gain.value = eq.midDb;
  channel.high.gain.value = eq.highDb;
  channel.gain.gain.value = gain;
}

export function createDeskMix(o: DeskMixOptions) {
  const makeElement = o.makeElement ?? (() => new Audio());
  let channels: Readonly<Record<StudioDeckId, Channel>> | null = null;

  const build = (): Channel => {
    const element = makeElement();
    // Without this the browser plays another site's file as silence once it goes through the audio graph.
    element.crossOrigin = "anonymous";
    element.preload = "auto";
    const band = (type: BiquadFilterType, hz: number): BiquadFilterNode => {
      const node = o.context.createBiquadFilter();
      node.type = type;
      node.frequency.value = hz;
      return node;
    };
    const low = band("lowshelf", EQ_HZ.low);
    const mid = band("peaking", EQ_HZ.mid);
    const high = band("highshelf", EQ_HZ.high);
    const gain = o.context.createGain();
    o.context.createMediaElementSource(element).connect(low).connect(mid).connect(high).connect(gain).connect(o.output ?? o.context.destination);
    return { element, low, mid, high, gain, trackId: null };
  };

  const load = (channel: Channel, trackId: string | null, url: string | undefined): void => {
    if (channel.trackId === trackId) return;
    channel.element.pause();
    // An empty address is a track with no file left: the deck is silent.
    if (!url) channel.element.removeAttribute("src");
    else channel.element.src = url;
    // A track whose address is not known yet is asked for again at the next look.
    channel.trackId = url ? trackId : null;
  };

  /** Puts one deck where it should be. True when it is sounding. */
  const place = (channel: Channel, deck: DeskState["decks"]["A"], track: DeskTrack | undefined, nowUtcMs: number): boolean => {
    const { element } = channel;
    load(channel, deck.trackId, track?.url);
    if (track === undefined) return false;
    const { due, seconds } = aim(deck, track.durationMs, nowUtcMs);
    if (seconds !== null && Math.abs(element.currentTime - seconds) > o.driftMs() / 1_000) element.currentTime = seconds;
    if (!due || seconds === null) {
      if (!element.paused) element.pause();
      return false;
    }
    if (element.paused) {
      element.currentTime = seconds;
      // Refused (no press yet, or the file cannot be had): the deck stays quiet and is tried again.
      void element.play().catch(() => undefined);
    }
    // Counts as sound only with something to play: a file that cannot be had must not silence the station.
    return !element.paused && element.error === null && element.readyState >= HAVE_CURRENT_DATA;
  };

  /** The loudest sample of a deck just now, before its level and the crossfader. A side tap: what is heard does not pass through it. */
  const peak = (channel: Channel): number => {
    if (channel.meter === undefined) {
      const node = o.context.createAnalyser();
      node.fftSize = METER_SAMPLES;
      channel.high.connect(node);
      channel.meter = { node, samples: new Float32Array(METER_SAMPLES) };
    }
    const { node, samples } = channel.meter;
    node.getFloatTimeDomainData(samples);
    return samples.reduce((top, sample) => Math.max(top, Math.abs(sample)), 0);
  };

  return {
    /** How loud a deck is, `0` to `1` and over, before its own level. 0 while it is silent or not built. */
    level: (id: StudioDeckId): number => (channels === null || channels[id].element.paused ? 0 : peak(channels[id])),
    /**
     * Brings both decks to `state` as of `nowUtcMs`, at `level` (`0` to `1`). With `cue`, only the cued decks are
     * heard, whatever the crossfader says (the DJ's headphones). True when a deck is sounding.
     */
    update(state: DeskState, tracks: DeskTracks, nowUtcMs: number, level: number, cue = false): boolean {
      channels ??= { A: build(), B: build() };
      const shares = sharesOf(state, cue);
      let sounding = false;
      for (const id of DECKS) {
        const deck = state.decks[id];
        const track = deck.trackId === null ? undefined : tracks[deck.trackId];
        tune(channels[id], deck, shares[id] * gainDbToLinear(deck.gainDb + (track?.gainDb ?? 0)) * level);
        // A deck with the crossfader fully away (cued in headphones, say) is not what anyone hears.
        sounding = (place(channels[id], deck, track, nowUtcMs) && shares[id] >= SILENT_SHARE) || sounding;
      }
      return sounding;
    },
    /** How far into its track a deck's element is, in ms. */
    positionMs: (id: StudioDeckId): number => (channels === null ? 0 : channels[id].element.currentTime * 1_000),
    stop(): void {
      if (channels === null) return;
      for (const id of DECKS) load(channels[id], null, undefined);
    },
  };
}

export type DeskMix = ReturnType<typeof createDeskMix>;
