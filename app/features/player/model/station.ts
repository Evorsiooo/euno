import type { ScheduledTimelineItem } from "../../../../core";
import { field } from "../../../entities/session/json";
import { requestLimit } from "../../../entities/session/requestLimit";
import type { PlayerSources } from "./playbackSession";
import { playerSettingsFromAnswer } from "./playerSettings";
import { configurePlayer, playerChannelId, setPlayerOnAir, type TrackInfo } from "./runtime";

/** Used until the public settings answer; the same starting value as the server's `player.offAirRecheckMs`. */
export const OFF_AIR_RECHECK_MS = 30_000;

export type StationReads = {
  readonly fetch?: typeof fetch;
  /** The station's request time limit, in seconds. */
  readonly requestTimeoutSeconds: () => number;
};

async function getJson(run: typeof fetch, path: string, signal: AbortSignal, fresh = false): Promise<unknown> {
  const response = await run(path, { credentials: "omit", signal, ...(fresh ? { cache: "no-cache" as const } : {}) });
  if (response.status !== 200) throw new Error("unavailable");
  const body: unknown = await response.json();
  return body;
}

/** The text listeners may see for each track of one timeline answer. Exported for tests. */
export function tracksFromAnswer(body: unknown): ReadonlyMap<string, TrackInfo> {
  const out = new Map<string, TrackInfo>();
  const tracks = field(body, "tracks");
  if (typeof tracks !== "object" || tracks === null) return out;
  for (const [id, value] of Object.entries(tracks)) {
    const title = field(value, "title");
    if (typeof title !== "string" || title.trim() === "") continue;
    const artist = field(value, "artist");
    const album = field(value, "album");
    const coverUrl = field(value, "coverUrl");
    out.set(id, { title, artist: typeof artist === "string" ? artist : "", album: typeof album === "string" ? album : "", coverUrl: typeof coverUrl === "string" ? coverUrl : null });
  }
  return out;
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
  const run: typeof fetch = reads.fetch ?? ((input, init) => fetch(input, init));
  const stopped = new AbortController();
  let recheckMs = OFF_AIR_RECHECK_MS;
  let timer: ReturnType<typeof setTimeout> | undefined;

  // What the last good answer said. A failed look after an empty one must be followed by another look, or Play would stay off.
  let empty = false;

  const sources: PlayerSources = {
    async fetchTimeline(channelId, signal, fresh) {
      const body = await getJson(run, `/api/timeline?channelId=${encodeURIComponent(channelId)}`, signal, fresh);
      const items = field(body, "items");
      if (!Array.isArray(items)) throw new Error("unavailable");
      older = newer;
      newer = tracksFromAnswer(body);
      // Paused by a live DJ: nothing to play for now, but the station is on air.
      empty = items.length === 0 && field(body, "paused") !== true;
      setPlayerOnAir(!empty, sources);
      if (empty) lookAgain();
      // The player checks every item itself and drops a bad one.
      return items as readonly ScheduledTimelineItem[];
    },
    async fetchServerTime(channelId, signal) {
      const body = await getJson(run, `/api/clock?channelId=${encodeURIComponent(channelId)}`, signal);
      const time = field(body, "serverTimeUtcMs");
      if (typeof time !== "number") throw new Error("unavailable");
      return time;
    },
  };

  const look = async (): Promise<void> => {
    timer = undefined;
    if (stopped.signal.aborted) return;
    if (document.visibilityState === "hidden") return lookAgain();
    const limit = requestLimit(stopped.signal, reads.requestTimeoutSeconds());
    try {
      await sources.fetchTimeline(playerChannelId(), limit.signal);
    } catch {
      // Unknown is not "off air": Play stays usable and the player retries on its own.
      if (empty) lookAgain();
    } finally {
      limit.done();
    }
  };
  function lookAgain(): void {
    if (timer !== undefined || stopped.signal.aborted) return;
    timer = setTimeout(() => void look(), recheckMs);
  }

  configurePlayer({ sources, trackInfo: (item) => newer.get(item.trackId) ?? older.get(item.trackId) ?? null });

  const readSettings = async (): Promise<void> => {
    const limit = requestLimit(stopped.signal, reads.requestTimeoutSeconds());
    try {
      const body = await getJson(run, "/api/station-settings", limit.signal);
      const seconds = field(body, "settings", "player", "offAirRecheckMs");
      if (typeof seconds === "number" && seconds >= 5_000 && seconds <= 600_000) recheckMs = seconds;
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
    if (timer !== undefined) clearTimeout(timer);
  };
}
