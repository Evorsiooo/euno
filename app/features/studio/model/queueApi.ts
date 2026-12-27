import { field } from "../../../entities/session/json";
import { send as sendRequest } from "../../../entities/http/send";

export type QueueTrack = {
  readonly itemId: string;
  readonly title: string;
  readonly artist: string;
  readonly coverUrl: string | null;
  readonly startUtcMs: number;
  readonly durationMs: number;
  readonly introEndsInMs: number | null;
  readonly outroStartsInMs: number | null;
  readonly changeable: boolean;
};

export type Queue = {
  /** Server time minus this browser's time, so "time left" is right on a wrong clock. */
  readonly offsetMs: number;
  /** The server time the music stands still at; null while it plays. */
  readonly pausedAtMs: number | null;
  /** The pause has been asked for and listeners still hear the music. */
  readonly pausing: boolean;
  readonly items: readonly QueueTrack[];
};

export type FoundTrack = { readonly id: string; readonly title: string; readonly artist: string; readonly durationMs: number | null; readonly coverUrl: string | null; /** Where the desk gets the file; null when there is no address for it. */ readonly url: string | null; readonly integratedLufs: number | null; readonly cueInMs: number; readonly bpm: number | null; readonly beatOffsetMs: number | null };

const textOrNull = (value: unknown): string | null => (typeof value === "string" ? value : null);

const numberOrNull = (value: unknown): number | null => (typeof value === "number" ? value : null);

function queueTrack(value: unknown): QueueTrack | null {
  const itemId = field(value, "itemId");
  const title = field(value, "title");
  const artist = field(value, "artist");
  const startUtcMs = field(value, "startUtcMs");
  const durationMs = field(value, "durationMs");
  if (typeof itemId !== "string" || typeof title !== "string" || typeof startUtcMs !== "number" || typeof durationMs !== "number") return null;
  return {
    itemId,
    title,
    artist: typeof artist === "string" ? artist : "",
    coverUrl: textOrNull(field(value, "coverUrl")),
    startUtcMs,
    durationMs,
    introEndsInMs: numberOrNull(field(value, "introEndsInMs")),
    outroStartsInMs: numberOrNull(field(value, "outroStartsInMs")),
    changeable: field(value, "changeable") === true,
  };
}

/** The queue from an answer, or null when it is not one. Exported for tests. */
export function queueFrom(body: unknown, nowMs: number): Queue | null {
  const items = field(body, "items");
  const serverTime = field(body, "serverTimeUtcMs");
  if (!Array.isArray(items) || typeof serverTime !== "number") return null;
  return { offsetMs: serverTime - nowMs, pausedAtMs: field(body, "paused") === true && field(body, "pausing") !== true ? serverTime : null, pausing: field(body, "pausing") === true, items: items.map(queueTrack).filter((item): item is QueueTrack => item !== null) };
}

function foundTrack(value: unknown): FoundTrack | null {
  const id = field(value, "id");
  const title = field(value, "title");
  const artist = field(value, "artist");
  return typeof id === "string" && typeof title === "string"
    ? { id, title, artist: typeof artist === "string" ? artist : "", durationMs: numberOrNull(field(value, "durationMs")), coverUrl: textOrNull(field(value, "coverUrl")), url: textOrNull(field(value, "url")), integratedLufs: numberOrNull(field(value, "integratedLufs")), cueInMs: numberOrNull(field(value, "cues", "startMs")) ?? 0, bpm: numberOrNull(field(value, "bpm")), beatOffsetMs: numberOrNull(field(value, "beatOffsetMs")) }
    : null;
}

/** The queue and the track search. No server text is ever passed on. */
export function queueApi(channelId: string, send: typeof sendRequest = sendRequest) {
  const channel = encodeURIComponent(channelId);
  return {
    async queue(signal: AbortSignal): Promise<Queue | null> {
      const reply = await send("GET", `/api/studio/queue?channelId=${channel}`, undefined, signal);
      return reply?.status === 200 ? queueFrom(reply.body, Date.now()) : null;
    },
    /** Up to one page of songs that match; null when the server did not answer. */
    async search(text: string, signal: AbortSignal): Promise<readonly FoundTrack[] | null> {
      const reply = await send("GET", `/api/studio/tracks?channelId=${channel}&jingle=no&search=${encodeURIComponent(text)}`, undefined, signal);
      const tracks = field(reply?.body, "tracks");
      if (reply?.status !== 200 || !Array.isArray(tracks)) return null;
      return tracks.map(foundTrack).filter((track): track is FoundTrack => track !== null);
    },
  };
}
