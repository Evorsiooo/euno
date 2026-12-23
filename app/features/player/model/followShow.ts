/**
 * The parts of following a live show that need no screen: the sync loop, the DJ's decks and the jingle pads.
 * The built-in player and the headless client (`@euno/client/player`) both use them.
 */
import { field } from "../../../entities/session/json";
import { createDeskMix, type DeskTrack } from "../../../entities/desk/deskMix";
import { screenTimings } from "../../../entities/station/timings";
import { createDeskFollower } from "./deskFollow";
import type { PlaybackSession } from "./playbackSession";

export type ShowFollowOptions = {
  readonly channelId: string;
  /** Reads the schedule again. */
  readonly refresh: () => void;
  /** A jingle pad the DJ pressed since the last look. */
  readonly onPad?: (pad: PadPress) => void;
  /** Whether a DJ is live, after each look that was answered. */
  readonly onLive?: (live: boolean) => void;
  /** Each answered look, whole. */
  readonly onAnswer?: (body: unknown) => void;
  /** Given while the station has nothing to play: each quiet look then doubles the wait, up to this. */
  readonly offAirLongestMs?: () => number | null;
  /** Asks the station. It must give up after a time limit of its own. */
  readonly fetch: typeof fetch;
};

export type PadPress = { readonly url: string; readonly onVoice: boolean; readonly sentAtUtcMs?: number };

/** The pads pressed after command `after` in an answer, oldest first. */
function newPads(body: unknown, after: number): readonly PadPress[] {
  const commands = field(body, "commands");
  if (!Array.isArray(commands)) return [];
  return commands.flatMap((command: unknown) => {
    const seq = field(command, "seq");
    const url = field(command, "payload", "url");
    if (typeof seq !== "number" || seq <= after || field(command, "type") !== "soundboard.trigger" || typeof url !== "string") return [];
    const sent = field(command, "sentAtUtcMs");
    return [{ url, onVoice: field(command, "payload", "onVoice") === true, ...(typeof sent === "number" ? { sentAtUtcMs: sent } : {}) }];
  });
}

/**
 * While a show is live, asks the server at the pace it gives whether the DJ changed the queue, and reads the schedule
 * again when they did: once at once and once on the next look, in case a stored copy answered the first time.
 * Returns the way to stop.
 */
export function followShow(options: ShowFollowOptions): () => void {
  const run = options.fetch;
  const stopped = new AbortController();
  let timer: ReturnType<typeof setTimeout> | undefined;
  let seen = "";
  let again = false;
  // Pads pressed before the first look were for someone else: a listener who just arrived hears none of them.
  // Nor any pressed while this listener was away (asleep, or cut off): they are not all played at once on return.
  let heard: { session: string; seq: number; until: number } | null = null;
  const pads = (body: unknown, wait: number): void => {
    const session = field(body, "sessionId");
    const last = field(body, "lastSeq");
    if (typeof session !== "string" || typeof last !== "number") return;
    const same = heard?.session === session ? heard.seq : 0;
    const found = heard === null || Date.now() > heard.until ? [] : newPads(body, same);
    // An older stored copy of the answer must not make a pad play again.
    // One missed look is let through; two mean the listener was away.
    heard = { session, seq: Math.max(same, last), until: Date.now() + 2 * wait };
    found.forEach((pad) => options.onPad?.(pad));
  };

  const heardShow = (body: unknown, wait: number): void => {
    pads(body, wait);
    if (stopped.signal.aborted) return;
    options.onLive?.(field(body, "live") === true);
    options.onAnswer?.(body);
  };

  // Off air a page left playing asks less and less often. It still ticks at the server's pace without asking, so it
  // is back to that pace as soon as the station has something to play.
  let quiet = 0;
  let nextAt = 0;
  const holdOff = (body: unknown, wait: number): void => {
    const longest = options.offAirLongestMs?.() ?? null;
    quiet = longest === null || field(body, "live") === true ? 0 : Math.min(quiet + 1, 20);
    nextAt = longest === null || quiet === 0 ? 0 : Date.now() + Math.min(wait * 2 ** (quiet - 1), Math.max(wait, longest));
  };
  const tick = (wait: number): void => {
    if ((options.offAirLongestMs?.() ?? null) !== null && Date.now() < nextAt) timer = setTimeout(() => tick(wait), wait);
    else void look();
  };

  const look = async (): Promise<void> => {
    let wait = screenTimings().showCheckFallbackMs;
    try {
      const response = await run(`/api/studio/sync?channelId=${encodeURIComponent(options.channelId)}`, { credentials: "omit", signal: stopped.signal });
      const body: unknown = response.status === 200 ? await response.json() : null;
      const seconds = field(body, "nextPollSeconds");
      if (typeof seconds === "number" && seconds >= 1) wait = seconds * 1_000;
      if (body !== null) heardShow(body, wait);
      holdOff(body, wait);
      const session = field(body, "sessionId");
      const queue = field(body, "snapshot", "queueSeq");
      if (typeof session === "string" && typeof queue === "number" && queue > 0) {
        const mark = `${session}:${queue}`;
        if (mark !== seen || again) {
          again = mark !== seen;
          seen = mark;
          options.refresh();
        }
      }
    } catch {
      // Quiet: the next look tries again.
    }
    if (!stopped.signal.aborted) timer = setTimeout(() => tick(wait), wait);
  };
  void look();

  return () => {
    stopped.abort();
    if (timer !== undefined) clearTimeout(timer);
  };
}

/** Plays a pad's file at the listener's volume, with the music lowered under it. A file that cannot be had is left out. */
export async function playPad(session: () => PlaybackSession | null, url: string, musicGain: number, run: typeof fetch): Promise<void> {
  const response = await run(url, { credentials: "omit" }).catch(() => null);
  if (response?.ok !== true) return;
  const data = await response.arrayBuffer().catch(() => null);
  if (data !== null) await session()?.playJingle(data, musicGain);
}

/** Follows the DJ's decks with the player's own audio. Nothing is set up until a show has a track on a deck. */
export type DeskOfSession = {
  readonly session: () => PlaybackSession | null;
  readonly context: () => AudioContext | null;
  /** The track mostly heard from the desk, or `null` when the desk is not what is heard. */
  readonly onTrack: (track: DeskTrack | null, trackId: string | null) => void;
};

export function followDesk(o: DeskOfSession): { readonly heard: (body: unknown) => void; readonly stop: () => void; readonly waitMs: (sentAtUtcMs: number) => number } {
  let driftMs = 400;
  let follower: ReturnType<typeof createDeskFollower> | null = null;
  return {
    heard(body) {
      const context = o.context();
      const drift = field(body, "deskDriftMs");
      if (typeof drift === "number") driftMs = drift;
      if (follower === null) {
        if (context === null || field(body, "deskTracks") === undefined) return;
        follower = createDeskFollower({
          mix: createDeskMix({ context, driftMs: () => driftMs, ...(o.session() === null ? {} : { output: o.session()?.sound.output as AudioNode }) }),
          now: () => o.session()?.serverNow() ?? null,
          level: () => o.session()?.deskLevel() ?? 0,
          hold: (on) => o.session()?.setDeskHold(on),
          onTrack: o.onTrack,
        });
      }
      follower.heard(body);
    },
    stop: () => follower?.stop(),
    waitMs: (sentAtUtcMs) => follower?.waitMs(sentAtUtcMs) ?? 0,
  };
}
