import { takeEarlyRead } from "../../../entities/session/earlyRead";
import { timedFetch } from "../../../entities/session/timedFetch";
import type { ScheduledTimelineItem } from "../../../../core";
import { field } from "../../../entities/session/json";
import { requestLimit } from "../../../entities/session/requestLimit";
import type { PlayerSources } from "./playbackSession";
import { playerSettingsFromAnswer } from "./playerSettings";
import { onAirAt, tracksFromAnswer } from "./tracks";
import { configurePlayer, currentSession, endPlayerCheck, playerChannelId, setPlayerOnAir, setPlayerPreview, startPlayerCheck, type TrackInfo } from "./runtime";

/** Used until the public settings answer; the same starting value as the server's `player.offAirRecheckMs`. */
export const OFF_AIR_RECHECK_MS = 30_000;
/** The same starting value as the server's `player.offAirRecheckMaxMs`: the longest wait between looks while off air. */
export const OFF_AIR_RECHECK_MAX_MS = 600_000;

// The station's own longest wait, once its settings were read; the show check off air waits by it too.
let stationLongestMs = OFF_AIR_RECHECK_MAX_MS;
export const longestOffAirWaitMs = (): number => stationLongestMs;

export { tracksFromAnswer };

export type StationReads = {
  readonly fetch?: typeof fetch;
  /** The station's request time limit, in seconds. */
  readonly requestTimeoutSeconds: () => number;
};

async function getJson(run: typeof fetch, path: string, signal: AbortSignal, fresh = false): Promise<{ readonly body: unknown; readonly waitedMs: number }> {
  const early = fresh ? undefined : takeEarlyRead(path, signal);
  const response = await (early?.response ?? run(path, { credentials: "omit", signal, ...(fresh ? { cache: "no-cache" as const } : {}) }));
  if (response.status !== 200) throw new Error("unavailable");
  const body: unknown = await response.json();
  return { body, waitedMs: early?.waitedMs ?? 0 };
}

// The two newest answers: the track on air may already have left the newest one. Kept outside a connection, because a
// session that is already playing goes on reading through the sources it started with after the screens change.
let older: ReadonlyMap<string, TrackInfo> = new Map();
let newer: ReadonlyMap<string, TrackInfo> = new Map();

/**
 * Gives the player the station's reads: the timeline, the server clock and the settings. It also looks once whether
 * there is anything to play, and while there is not, looks again now and then (only while the page is visible).
 * Returns the way to stop looking.
 */
export function connectStationPlayer(reads: StationReads): () => void {
  const run: typeof fetch = reads.fetch ?? ((input, init) => timedFetch(input as string, init));
  const stopped = new AbortController();
  let recheckMs = OFF_AIR_RECHECK_MS;
  let longestMs = OFF_AIR_RECHECK_MAX_MS;
  // Each look that finds nothing doubles the wait, so a page left open off air costs next to nothing.
  let looksWithoutMusic = 0;
  // False until a first look was made: a page opened in the background makes it when it shows.
  let asked = false;
  let timer: ReturnType<typeof setTimeout> | undefined;

  // What the last good answer said. A failed look after an empty one must be followed by another look, or Play would stay off.
  let empty = false;
  // While off air, the earliest time the station is worth asking again, by the same growing wait.
  let waitMs = OFF_AIR_RECHECK_MS;
  let nextReadAt = 0;

  const offAir = (): void => {
    waitMs = Math.min(recheckMs * 2 ** looksWithoutMusic, Math.max(recheckMs, longestMs));
    looksWithoutMusic = Math.min(looksWithoutMusic + 1, 20);
    nextReadAt = Date.now() + waitMs;
    lookAgain();
  };

  // The bar names what is on air before the first press. When that track ends the timeline is read again, because a live
  // DJ, a skip or a queue change may have altered what follows. A hidden page waits until it shows.
  let previewTimer: ReturnType<typeof setTimeout> | undefined;
  let previewStale = false;
  const readPreviewAgain = (): void => {
    previewTimer = undefined;
    // After a press the player reads for itself and the preview is no longer shown.
    if (stopped.signal.aborted || currentSession() !== null) return;
    previewStale = document.visibilityState === "hidden";
    if (!previewStale) void look();
  };
  const preview = (items: readonly ScheduledTimelineItem[], tracks: ReadonlyMap<string, TrackInfo>, serverNowMs: number): void => {
    if (previewTimer !== undefined) clearTimeout(previewTimer);
    const { info, nextInMs } = onAirAt(items, tracks, serverNowMs);
    setPlayerPreview(info);
    previewTimer = nextInMs === null ? undefined : setTimeout(readPreviewAgain, nextInMs);
  };

  const read: PlayerSources["fetchTimeline"] = async (channelId, signal, fresh) => {
    // An answer started by the page may have waited a while: the server's clock has moved on since.
    const { body, waitedMs } = await getJson(run, `/api/timeline?channelId=${encodeURIComponent(channelId)}`, signal, fresh);
    const items = field(body, "items");
    if (!Array.isArray(items)) throw new Error("unavailable");
    older = newer;
    newer = tracksFromAnswer(body);
    // Paused by a live DJ: nothing to play for now, but the station is on air.
    empty = items.length === 0 && field(body, "paused") !== true;
    setPlayerOnAir(!empty, sources);
    if (empty) offAir();
    else looksWithoutMusic = 0;
    const serverNowMs = field(body, "serverTimeUtcMs");
    if (typeof serverNowMs === "number") preview(items as readonly ScheduledTimelineItem[], newer, serverNowMs + waitedMs);
    // The player checks every item itself and drops a bad one.
    return items as readonly ScheduledTimelineItem[];
  };

  const sources: PlayerSources = {
    // A player that pressed Play keeps asking; while off air it is answered here until the wait is over.
    fetchTimeline: (channelId, signal, fresh) => (empty && fresh !== true && Date.now() < nextReadAt ? Promise.resolve([]) : read(channelId, signal, fresh)),
    async fetchServerTime(channelId, signal) {
      const { body } = await getJson(run, `/api/clock?channelId=${encodeURIComponent(channelId)}`, signal);
      const time = field(body, "serverTimeUtcMs");
      if (typeof time !== "number") throw new Error("unavailable");
      return time;
    },
  };

  const look = async (): Promise<void> => {
    timer = undefined;
    if (stopped.signal.aborted) return;
    if (document.visibilityState === "hidden") return;
    asked = true;
    const limit = requestLimit(stopped.signal, reads.requestTimeoutSeconds());
    try {
      await read(playerChannelId(), limit.signal);
    } catch {
      // Unknown is not "off air": Play stays usable and the player retries on its own.
      // What was named may be over by now.
      setPlayerPreview(null);
      if (empty) offAir();
      endPlayerCheck(sources);
    } finally {
      limit.done();
    }
  };
  function lookAgain(): void {
    // A hidden page waits for no clock: it looks when it shows again.
    if (timer !== undefined || stopped.signal.aborted || document.visibilityState === "hidden") return;
    timer = setTimeout(() => void look(), waitMs);
  }

  // Someone coming back to the page wants to know now.
  const onShown = (): void => {
    if (document.visibilityState !== "visible" || (!empty && asked && !previewStale)) return;
    previewStale = false;
    if (timer !== undefined) clearTimeout(timer);
    timer = undefined;
    looksWithoutMusic = 0;
    void look();
  };
  document.addEventListener("visibilitychange", onShown);

  configurePlayer({ sources, trackInfo: (item) => newer.get(item.trackId) ?? older.get(item.trackId) ?? null });
  startPlayerCheck();

  const readSettings = async (): Promise<void> => {
    const limit = requestLimit(stopped.signal, reads.requestTimeoutSeconds());
    try {
      const { body } = await getJson(run, "/api/station-settings", limit.signal);
      const seconds = field(body, "settings", "player", "offAirRecheckMs");
      if (typeof seconds === "number" && seconds >= 5_000 && seconds <= 600_000) recheckMs = seconds;
      const longest = field(body, "settings", "player", "offAirRecheckMaxMs");
      if (typeof longest === "number" && longest >= 5_000 && longest <= 3_600_000) stationLongestMs = longestMs = longest;
      if (!stopped.signal.aborted) configurePlayer({ settings: playerSettingsFromAnswer(body) });
    } catch {
      // The player keeps its starting values.
    } finally {
      limit.done();
    }
  };
  void readSettings().then(look);

  return () => {
    stopped.abort();
    document.removeEventListener("visibilitychange", onShown);
    if (timer !== undefined) clearTimeout(timer);
    if (previewTimer !== undefined) clearTimeout(previewTimer);
  };
}
