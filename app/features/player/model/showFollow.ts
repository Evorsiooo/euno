import { useEffect, useState } from "react";
import { field } from "../../../entities/session/json";
import { currentSession, playerConfigured } from "./runtime";
import { longestOffAirWaitMs } from "./station";

/** Used when an answer names no wait, in ms. The server's own pace (`nextPollSeconds`) is what normally applies. */
const FALLBACK_WAIT_MS = 30_000;

export type ShowFollowOptions = {
  readonly channelId: string;
  /** Reads the schedule again. */
  readonly refresh: () => void;
  /** A jingle pad the DJ pressed since the last look. */
  readonly onPad?: (pad: PadPress) => void;
  /** Whether a DJ is live, after each look that was answered. */
  readonly onLive?: (live: boolean) => void;
  /** Given while the station has nothing to play: each quiet look then doubles the wait, up to this. */
  readonly offAirLongestMs?: () => number | null;
  readonly fetch?: typeof fetch;
};

export type PadPress = { readonly url: string; readonly onVoice: boolean };

/** The pads pressed after command `after` in an answer, oldest first. */
function newPads(body: unknown, after: number): readonly PadPress[] {
  const commands = field(body, "commands");
  if (!Array.isArray(commands)) return [];
  return commands.flatMap((command: unknown) => {
    const seq = field(command, "seq");
    const url = field(command, "payload", "url");
    if (typeof seq !== "number" || seq <= after || field(command, "type") !== "soundboard.trigger" || typeof url !== "string") return [];
    return [{ url, onVoice: field(command, "payload", "onVoice") === true }];
  });
}

/**
 * While a show is live, asks the server at the pace it gives whether the DJ changed the queue, and reads the schedule
 * again when they did: once at once and once on the next look, in case a stored copy answered the first time.
 * Returns the way to stop.
 */
export function followShow(options: ShowFollowOptions): () => void {
  const run: typeof fetch = options.fetch ?? ((input, init) => fetch(input, init));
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
    if (!stopped.signal.aborted) options.onLive?.(field(body, "live") === true);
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
    let wait = FALLBACK_WAIT_MS;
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
async function playPad(url: string, musicGain: number): Promise<void> {
  const response = await fetch(url, { credentials: "omit" }).catch(() => null);
  if (response?.ok !== true) return;
  const data = await response.arrayBuffer().catch(() => null);
  if (data !== null) await currentSession()?.playJingle(data, musicGain);
}

/** What the player knows of the listener's voice. */
export type HeardVoice = { readonly status: string; readonly isBlocked: () => boolean; readonly musicUnderPad: () => number };

/**
 * `followShow` for the player, while the listener is `listening`. Says whether a DJ is live, so the live voice is
 * asked for only then. A listener hearing the voice already has the pads the DJ sent that way.
 */
export function useShowFollow(listening: boolean, channelId: string, voice: { readonly current: HeardVoice | null }): boolean {
  const [live, setLive] = useState(false);
  useEffect(() => {
    if (!listening) return;
    const stop = followShow({
      channelId,
      onLive: setLive,
      offAirLongestMs: () => (playerConfigured() ? null : longestOffAirWaitMs()),
      refresh: () => currentSession()?.refreshTimeline(),
      onPad: (pad) => {
        const heard = voice.current;
        if (heard === null || !(pad.onVoice && heard.status === "live" && !heard.isBlocked())) void playPad(pad.url, heard?.musicUnderPad() ?? 1);
      },
    });
    return () => {
      stop();
      setLive(false);
    };
  }, [listening, channelId, voice]);
  return listening && live;
}
