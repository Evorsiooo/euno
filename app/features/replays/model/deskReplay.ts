/**
 * The DJ desk of a replay: its state at any moment of the show, and the stretches where the desk, not the schedule,
 * is what was heard. Both are worked out from the desk events, so jumping in a replay lands right.
 */
import { applyStudioCommand, createStudioSnapshot, type StudioSnapshot } from "../../../../core/studio/snapshot";
import { computeCrossfaderGains } from "../../../../core/studio/mixerGraph";
import type { StudioCommand } from "../../../../core/studio/protocolTypes";
import type { DeskTrack, DeskTracks } from "../../../entities/desk/deskMix";

export type DeskEvent = { readonly atMs: number; readonly type: string; readonly payload: Readonly<Record<string, unknown>> };
export type ReplayDesk = { readonly events: readonly DeskEvent[]; readonly tracks: DeskTracks; readonly holdMs: number | null };

/** From `fromMs` up to `toMs` the desk is what is heard. */
type Span = { readonly fromMs: number; readonly toMs: number };

/** A share of the crossfader below this is not heard, as in the desk mix. */
const SILENT_SHARE = 0.001;

const step = (state: StudioSnapshot, event: DeskEvent): StudioSnapshot =>
  applyStudioCommand(state, { version: 1, channelId: "", sessionId: "", actorId: "", seq: state.seq, sentAtUtcMs: event.atMs, type: event.type, payload: event.payload } as unknown as StudioCommand);

/** The decks as they stood at `positionMs` of the show. */
export function deskAt(desk: ReplayDesk, positionMs: number): StudioSnapshot {
  return desk.events.reduce((state, event) => (event.atMs <= positionMs ? step(state, event) : state), createStudioSnapshot());
}

/** Until when the decks are heard if nothing is touched after `state`, taken at `fromMs`: `fromMs` when they are not. */
function soundsUntil(state: StudioSnapshot, tracks: DeskTracks, fromMs: number): number {
  const fader = computeCrossfaderGains(state.crossfader.position, state.crossfader.curve);
  const ends = ([["A", fader.deckAGain], ["B", fader.deckBGain]] as const).map(([id, share]) => {
    const deck = state.decks[id];
    const track = deck.trackId === null ? undefined : tracks[deck.trackId];
    return !deck.playing || share < SILENT_SHARE || track === undefined ? fromMs : deck.positionAtUtcMs + track.durationMs - deck.positionMs;
  });
  return Math.max(fromMs, ...ends);
}

/** Where the desk is heard, the admin's silence included, in order and without overlaps. */
export function deskSpans(desk: ReplayDesk, showMs: number): readonly Span[] {
  const hold = desk.holdMs ?? showMs;
  const spans: Span[] = [];
  let state = createStudioSnapshot();
  desk.events.forEach((event, index) => {
    state = step(state, event);
    const until = soundsUntil(state, desk.tracks, event.atMs);
    if (until <= event.atMs) return;
    // Sound that runs on past the next event is looked at again from there.
    const next = desk.events[index + 1]?.atMs ?? showMs;
    const toMs = until < next ? Math.min(until + hold, showMs) : next + hold;
    const last = spans.at(-1);
    if (last !== undefined && event.atMs <= last.toMs) spans[spans.length - 1] = { fromMs: last.fromMs, toMs: Math.max(toMs, last.toMs) };
    else spans.push({ fromMs: event.atMs, toMs });
  });
  return spans;
}

/** Each track of the desk that listeners heard, at the moment they first did. One cued in headphones only is not one. */
export function deskHeard(desk: ReplayDesk): readonly { readonly atMs: number; readonly track: DeskTrack }[] {
  const seen = new Set<string>();
  const heard: { readonly atMs: number; readonly track: DeskTrack }[] = [];
  let state = createStudioSnapshot();
  for (const event of desk.events) {
    state = step(state, event);
    const fader = computeCrossfaderGains(state.crossfader.position, state.crossfader.curve);
    for (const [id, share] of [["A", fader.deckAGain], ["B", fader.deckBGain]] as const) {
      const deck = state.decks[id];
      const track = deck.trackId === null ? undefined : desk.tracks[deck.trackId];
      if (deck.trackId === null || track === undefined || !deck.playing || share < SILENT_SHARE || seen.has(deck.trackId)) continue;
      // Run out before the crossfader let it through.
      if (deck.positionMs + Math.max(0, event.atMs - deck.positionAtUtcMs) >= track.durationMs) continue;
      seen.add(deck.trackId);
      heard.push({ atMs: event.atMs, track });
    }
  }
  return heard;
}

/** The track mostly heard from the desk at `positionMs`, or null. */
export function deskTrackAt(desk: ReplayDesk, positionMs: number): DeskTrack | null {
  const state = deskAt(desk, positionMs);
  const fader = computeCrossfaderGains(state.crossfader.position, state.crossfader.curve);
  const { A, B } = state.decks;
  const first = A.playing && (!B.playing || fader.deckAGain >= fader.deckBGain) && fader.deckAGain >= SILENT_SHARE ? A : B;
  return first.trackId === null ? null : (desk.tracks[first.trackId] ?? null);
}
