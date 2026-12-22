import { computeCrossfaderGains } from "./mixerGraph";
import { studioDeckPositionAt, type StudioSnapshot } from "./snapshot";

/** What listeners hear from the desk: the louder of the decks that can be heard. */
export interface DeskHeard {
  readonly trackId: string;
  /** When the track's start was, or would have been, on air. */
  readonly startedAtUtcMs: number;
  readonly endsAtUtcMs: number;
}

/** A crossfader share under this is no sound at all. */
const SILENT_SHARE = 0.001;

/** What the desk sounds like at `atUtcMs`, or `null` when no deck can be heard. A track without a length is unknown. */
export function heardOnDesk(snapshot: StudioSnapshot, atUtcMs: number, durations: ReadonlyMap<string, number>): DeskHeard | null {
  const fader = computeCrossfaderGains(snapshot.crossfader.position, snapshot.crossfader.curve);
  const heard = ([["A", fader.deckAGain], ["B", fader.deckBGain]] as const).flatMap(([id, share]) => {
    const deck = snapshot.decks[id];
    const duration = deck.trackId === null ? undefined : durations.get(deck.trackId);
    if (deck.trackId === null || duration === undefined || !deck.playing || share < SILENT_SHARE || deck.positionAtUtcMs > atUtcMs) return [];
    const startedAtUtcMs = atUtcMs - studioDeckPositionAt(deck, atUtcMs);
    return atUtcMs - startedAtUtcMs < duration ? [{ trackId: deck.trackId, startedAtUtcMs, endsAtUtcMs: startedAtUtcMs + duration, share }] : [];
  });
  const loudest = heard.sort((a, b) => b.share - a.share)[0];
  return loudest === undefined ? null : { trackId: loudest.trackId, startedAtUtcMs: loudest.startedAtUtcMs, endsAtUtcMs: loudest.endsAtUtcMs };
}
