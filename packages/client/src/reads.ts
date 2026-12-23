/** The station's other public reads (see INTEGRATING.md): their answers, and the calls for them. */
/** Fields not listed may be added to any answer. */
export interface NowPlayingPayload {
  readonly ok: true;
  readonly nowPlaying: {
    readonly mode: "live" | "auto_dj" | "offline";
    readonly voiceLive: boolean;
    readonly updatedAtUtcMs: number | null;
    readonly track: {
      readonly title: string;
      readonly artist: string;
      readonly album: string;
      readonly durationMs: number;
      readonly startedAtUtcMs: number;
      readonly coverUrl?: string;
    } | null;
  };
}
export interface SchedulePayload {
  readonly ok: true;
  readonly timeZone: string;
  readonly serverTimeUtcMs: number;
  readonly shows: readonly {
    readonly showId: string;
    readonly title: string;
    readonly description: string;
    readonly hosts: readonly string[];
    readonly artworkUrl: string | null;
    readonly startUtcMs: number;
    readonly endUtcMs: number;
  }[];
}
export interface RecentHistoryPayload {
  readonly ok: true;
  readonly entries: readonly { readonly startedAtUtcMs: number; readonly title: string; readonly artist: string }[];
}
export interface ReplayListPayload {
  readonly ok: true;
  readonly replays: readonly Readonly<Record<string, unknown>>[];
  /** Give as `before` to read older ones; `null` when there are none. */
  readonly next: number | null;
}
export interface ReplayPayload {
  readonly ok: true;
  readonly replay: Readonly<Record<string, unknown>>;
}

export function readObjectFields(value: unknown): Map<string, unknown> | null {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    return null;
  }
  return new Map<string, unknown>(Object.entries(value));
}

/** `ok: true` and each named field of the expected kind. */
function answerWith<T>(fields: Readonly<Record<string, "object" | "array" | "string">>) {
  return (value: unknown): value is T => {
    const found = readObjectFields(value);
    if (found === null || found.get("ok") !== true) return false;
    return Object.entries(fields).every(([name, kind]) => {
      const field = found.get(name);
      if (kind === "array") return Array.isArray(field);
      if (kind === "object") return readObjectFields(field) !== null;
      return typeof field === kind;
    });
  };
}

export interface PublicReads {
  getNowPlaying(signal?: AbortSignal): Promise<NowPlayingPayload>;
  getSchedule(signal?: AbortSignal): Promise<SchedulePayload>;
  getRecentHistory(signal?: AbortSignal): Promise<RecentHistoryPayload>;
  /** Published replays, newest first; `before` is the `next` of the answer before. */
  getReplays(before?: number, signal?: AbortSignal): Promise<ReplayListPayload>;
  getReplay(id: string, signal?: AbortSignal): Promise<ReplayPayload>;
}

type Read = <T>(path: string, label: string, guard: (value: unknown) => value is T, signal?: AbortSignal) => Promise<T>;

export function createPublicReads(read: Read, channelId: string): PublicReads {
  const channel = `channelId=${encodeURIComponent(channelId)}`;
  return {
    getNowPlaying: (signal) =>
      read(`/api/now-playing?${channel}`, "Now playing", answerWith<NowPlayingPayload>({ nowPlaying: "object" }), signal),
    getSchedule: (signal) =>
      read(`/api/schedule?${channel}`, "Schedule", answerWith<SchedulePayload>({ shows: "array", timeZone: "string" }), signal),
    getRecentHistory: (signal) =>
      read(`/api/history/recent?${channel}`, "History", answerWith<RecentHistoryPayload>({ entries: "array" }), signal),
    getReplays: (before, signal) =>
      read(
        `/api/replays?${channel}${before === undefined ? "" : `&before=${before}`}`,
        "Replays",
        answerWith<ReplayListPayload>({ replays: "array" }),
        signal,
      ),
    getReplay: (id, signal) =>
      read(`/api/replays/show?${channel}&id=${encodeURIComponent(id)}`, "Replay", answerWith<ReplayPayload>({ replay: "object" }), signal),
  };
}
