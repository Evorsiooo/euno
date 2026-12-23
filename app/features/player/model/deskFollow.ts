/**
 * Keeps a listener's decks in step with the DJ's desk. The answers of `/api/studio/sync` hold each desk change and
 * the moment it takes effect (a little after it was made, so it is heard of in time); each is applied at that moment.
 */
import { applyStudioCommand, createStudioSnapshot, studioCommandEffectiveAtUtcMs, type StudioSnapshot } from "../../../../core/studio/snapshot";
import { isDeskChange } from "../../../../core/studio/deskDelay";
import { computeCrossfaderGains } from "../../../../core/studio/mixerGraph";
import type { StudioCommand } from "../../../../core/studio/protocolTypes";
import type { DeskMix, DeskTrack, DeskTracks } from "../../../entities/desk/deskMix";
import { field } from "../../../entities/session/json";
import { screenTimings } from "../../../entities/station/timings";

export type DeskFollowOptions = {
  readonly mix: DeskMix;
  /** The server's time, or `null` until it is known. */
  readonly now: () => number | null;
  /** The listener's level for the decks, `0` to `1`. */
  readonly level: () => number;
  /** Whether the desk is what the listener hears, so the station's music is silenced. */
  readonly hold: (on: boolean) => void;
  /** The track the listener mostly hears from the desk, or `null`. */
  readonly onTrack: (track: DeskTrack | null, trackId: string | null) => void;
};

const SILENT = { track: null, trackId: null };

export function createDeskFollower(o: DeskFollowOptions) {
  let session: string | null = null;
  let state: StudioSnapshot = createStudioSnapshot();
  let latest: StudioSnapshot = state;
  let pending: StudioCommand[] = [];
  let lastSeq = 0;
  let tracks: DeskTracks = {};
  let holdMs: number | null = null;
  let delayMs = 0;
  let lastSoundAt: number | null = null;
  let held = false;
  let shown: DeskTrack | null = null;
  let timer: ReturnType<typeof setInterval> | undefined;

  const show = (hold: boolean, track: DeskTrack | null, trackId: string | null = null): void => {
    if (hold !== held) o.hold((held = hold));
    if (track !== shown) o.onTrack((shown = track), trackId);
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

  const mostHeard = (): { readonly track: DeskTrack | null; readonly trackId: string | null } => {
    const fader = computeCrossfaderGains(state.crossfader.position, state.crossfader.curve);
    const { A, B } = state.decks;
    const first = A.playing && (!B.playing || fader.deckAGain >= fader.deckBGain) && fader.deckAGain > 0.001 ? A : B;
    return { track: first.trackId === null ? null : (tracks[first.trackId] ?? null), trackId: first.trackId };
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
    const heard = inCharge ? mostHeard() : SILENT;
    show(inCharge, heard.track, heard.trackId);
  };

  /** Takes in one answer of the live show: its desk commands wait for their time; the rest of its picture is kept. */
  const take = (body: unknown, id: string, seq: number): void => {
    const snapshot = field(body, "snapshot") as StudioSnapshot;
    const commands = field(body, "commands");
    const list = Array.isArray(commands) ? (commands as readonly StudioCommand[]) : [];
    // The newest commands no longer reach back to the last one seen: some were missed, so take the picture as it is.
    const missed = id === session && seq > lastSeq && (list[0] === undefined || list[0].seq > lastSeq + 1);
    if (id !== session || missed) {
      if (id !== session) lastSoundAt = null;
      session = id;
      state = snapshot;
      pending = [];
    } else {
      const added = list.filter((c) => c.seq > lastSeq && isDeskChange(c.type));
      pending = [...pending, ...added];
    }
    latest = snapshot;
    lastSeq = seq;
    const found = field(body, "deskTracks");
    if (typeof found === "object" && found !== null) tracks = { ...tracks, ...(found as DeskTracks) };
    const hold = field(body, "deskHoldMs");
    holdMs = typeof hold === "number" ? hold : null;
    const delay = field(body, "deskDelayMs");
    if (typeof delay === "number") delayMs = delay;
  };

  return {
    /** How long something the DJ did at `sentAtUtcMs` has yet to wait here: nothing unless the desk is what is heard. */
    waitMs(sentAtUtcMs: number): number {
      const now = o.now();
      return !held || now === null ? 0 : Math.max(0, sentAtUtcMs + delayMs - now);
    },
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
      timer ??= setInterval(look, screenTimings().deskFollowLookMs);
      look();
    },
    stop,
  };
}
