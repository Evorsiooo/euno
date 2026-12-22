/**
 * Keeps a listener's decks in step with the DJ's desk. The answers of `/api/studio/sync` hold each desk change and
 * the moment it takes effect (a little after it was made, so it is heard of in time); each is applied at that moment.
 */
import { applyStudioCommand, createStudioSnapshot, studioCommandEffectiveAtUtcMs, type StudioSnapshot } from "../../../../core/studio/snapshot";
import { computeCrossfaderGains } from "../../../../core/studio/mixerGraph";
import type { StudioCommand } from "../../../../core/studio/protocolTypes";
import type { DeskMix, DeskTrack, DeskTracks } from "../../../entities/desk/deskMix";
import { field } from "../../../entities/session/json";

/** How often the decks are looked at. Sampling detail, not a rule. */
export const DESK_LOOK_MS = 200;

export type DeskFollowOptions = {
  readonly mix: DeskMix;
  /** The server's time, or `null` until it is known. */
  readonly now: () => number | null;
  /** The listener's level for the decks, `0` to `1`. */
  readonly level: () => number;
  /** Whether the desk is what the listener hears, so the station's music is silenced. */
  readonly hold: (on: boolean) => void;
  /** The track the listener mostly hears from the desk, or `null`. */
  readonly onTrack: (track: DeskTrack | null) => void;
};

const DESK_TYPES = new Set(["deck.load", "deck.play", "deck.pause", "deck.seek", "deck.gain", "deck.eq", "crossfader.set"]);

export function createDeskFollower(o: DeskFollowOptions) {
  let session: string | null = null;
  let state: StudioSnapshot = createStudioSnapshot();
  let latest: StudioSnapshot = state;
  let pending: StudioCommand[] = [];
  let lastSeq = 0;
  let tracks: DeskTracks = {};
  let holdMs: number | null = null;
  let lastSoundAt: number | null = null;
  let held = false;
  let shown: DeskTrack | null = null;
  let timer: ReturnType<typeof setInterval> | undefined;

  const show = (hold: boolean, track: DeskTrack | null): void => {
    if (hold !== held) o.hold((held = hold));
    if (track !== shown) o.onTrack((shown = track));
  };

  const stop = (): void => {
    if (timer !== undefined) clearInterval(timer);
    timer = undefined;
    session = null;
    pending = [];
    tracks = {};
    lastSoundAt = null;
    o.mix.stop();
    show(false, null);
  };

  const mostHeard = (): DeskTrack | null => {
    const fader = computeCrossfaderGains(state.crossfader.position, state.crossfader.curve);
    const { A, B } = state.decks;
    const first = A.playing && (!B.playing || fader.deckAGain >= fader.deckBGain) ? A : B;
    return first.trackId === null ? null : (tracks[first.trackId] ?? null);
  };

  const look = (): void => {
    const now = o.now();
    if (now === null) return;
    while (pending[0] !== undefined && studioCommandEffectiveAtUtcMs(pending[0]) <= now) {
      state = applyStudioCommand(state, pending[0]);
      pending = pending.slice(1);
    }
    // With nothing left to wait for, the server's own picture is the truth, including anything an answer left out.
    if (pending.length === 0) state = latest;
    const sounding = o.mix.update(state, tracks, now, o.level());
    if (sounding) lastSoundAt = now;
    const inCharge = sounding || (lastSoundAt !== null && (holdMs === null || now - lastSoundAt < holdMs));
    show(inCharge, inCharge ? mostHeard() : null);
  };

  /** Takes in one answer of the live show: its desk commands wait for their time; the rest of its picture is kept. */
  const take = (body: unknown, id: string, seq: number): void => {
    const snapshot = field(body, "snapshot") as StudioSnapshot;
    const commands = field(body, "commands");
    if (id !== session) {
      session = id;
      state = snapshot;
      pending = [];
      lastSoundAt = null;
    } else if (Array.isArray(commands)) {
      const added = (commands as readonly StudioCommand[]).filter((c) => c.seq > lastSeq && DESK_TYPES.has(c.type));
      pending = [...pending, ...added];
    }
    latest = snapshot;
    lastSeq = seq;
    const found = field(body, "deskTracks");
    if (typeof found === "object" && found !== null) tracks = { ...tracks, ...(found as DeskTracks) };
    const hold = field(body, "deskHoldMs");
    holdMs = typeof hold === "number" ? hold : null;
  };

  return {
    /** Each answer of the public sync, newest or not. */
    heard(body: unknown): void {
      const id = field(body, "sessionId");
      const seq = field(body, "lastSeq");
      if (field(body, "live") !== true || typeof id !== "string" || typeof seq !== "number") return stop();
      // An older stored copy of the answer changes nothing.
      if (id === session && seq < lastSeq) return;
      // No track was put on a deck in this show: nothing to do, and no audio is set up for it.
      if (session === null && field(body, "deskTracks") === undefined) return;
      take(body, id, seq);
      timer ??= setInterval(look, DESK_LOOK_MS);
      look();
    },
    stop,
  };
}
