import type { PlayHours } from "../../../../core";
import { field } from "../../../entities/session/json";
import { hoursFormOf, hoursFromAnswer, hoursOfForm, hoursProblem, type HoursForm } from "./hours";
import { stationFetch } from "../../../entities/station/stationFetch";

export type PlaylistMode = "general" | "once_per_x_songs" | "once_per_x_minutes" | "sequential" | "fallback";

/** The five ways a playlist can play, in the order the editor lists them (ux-spec 5.3). */
export const MODES: readonly { readonly value: PlaylistMode; readonly label: string }[] = [
  { value: "general", label: "General rotation" },
  { value: "once_per_x_songs", label: "Once per X songs" },
  { value: "once_per_x_minutes", label: "Once per X minutes" },
  { value: "sequential", label: "Sequential" },
  { value: "fallback", label: "Fallback" },
];

export type PlaylistRow = {
  readonly id: string;
  readonly name: string;
  readonly mode: PlaylistMode;
  readonly interval: number | null;
  readonly weight: number;
  readonly jingleMode: boolean;
  readonly enabled: boolean;
  readonly trackCount: number;
  readonly hours: PlayHours | null;
};

/** The admin's limits, read with the list so the form can check what was typed before it is sent. */
export type Limits = {
  readonly maxPlaylists: number;
  readonly maxNameLength: number;
  readonly maxOncePerSongs: number;
  readonly maxOncePerMinutes: number;
  readonly maxWeight: number;
  readonly maxTracksPerChange: number;
  readonly maxPlayWindows: number;
};

export type TrackRow = {
  readonly id: string;
  readonly title: string;
  readonly artist: string;
  readonly durationMs: number;
  readonly isJingle: boolean;
  readonly coverUrl: string | null;
};

/** What the form holds while someone types. Numbers stay text until saved. */
export type PlaylistForm = {
  readonly name: string;
  readonly mode: PlaylistMode;
  readonly interval: string;
  readonly weight: string;
  readonly jingleMode: boolean;
  readonly enabled: boolean;
  readonly hours: HoursForm;
};

export const NEW_FORM: PlaylistForm = { name: "", mode: "general", interval: "", weight: "1", jingleMode: false, enabled: true, hours: hoursFormOf(null) };

export function formOf(playlist: PlaylistRow): PlaylistForm {
  return {
    name: playlist.name,
    mode: playlist.mode,
    interval: playlist.interval === null ? "" : String(playlist.interval),
    weight: String(playlist.weight),
    jingleMode: playlist.jingleMode,
    enabled: playlist.enabled,
    hours: hoursFormOf(playlist.hours),
  };
}

export function sameForm(a: PlaylistForm, b: PlaylistForm): boolean {
  return a.name === b.name && a.mode === b.mode && a.interval === b.interval && a.weight === b.weight && a.jingleMode === b.jingleMode && a.enabled === b.enabled && JSON.stringify(hoursOfForm(a.hours)) === JSON.stringify(hoursOfForm(b.hours)) && a.hours.limited === b.hours.limited;
}

export function hasInterval(mode: PlaylistMode): boolean {
  return mode === "once_per_x_songs" || mode === "once_per_x_minutes";
}

const WHOLE = /^\d{1,9}$/;

const whole = (text: string): number => (WHOLE.test(text.trim()) ? Number(text.trim()) : NaN);

type Problem = { readonly field: "name" | "interval" | "weight" | "hours"; readonly text: string };

function intervalProblem(form: PlaylistForm, limits: Limits): Problem | null {
  if (!hasInterval(form.mode)) return null;
  const least = form.mode === "once_per_x_songs" ? 2 : 1;
  const most = form.mode === "once_per_x_songs" ? limits.maxOncePerSongs : limits.maxOncePerMinutes;
  const value = whole(form.interval);
  return value >= least && value <= most ? null : { field: "interval", text: `Enter a whole number from ${least} to ${most}.` };
}

/** What is wrong with the form, in words about what was typed. Null when it can be sent. */
export function formProblem(form: PlaylistForm, limits: Limits): Problem | null {
  const name = form.name.trim();
  if (name.length === 0) return { field: "name", text: "Enter a name." };
  if (name.length > limits.maxNameLength) return { field: "name", text: `Use ${limits.maxNameLength} characters or fewer.` };
  const interval = intervalProblem(form, limits);
  if (interval !== null) return interval;
  const weight = whole(form.weight);
  if (form.mode === "general" && !(weight >= 1 && weight <= limits.maxWeight)) return { field: "weight", text: `Enter a whole number from 1 to ${limits.maxWeight}.` };
  const hours = form.mode === "fallback" ? null : hoursProblem(form.hours, limits.maxPlayWindows);
  return hours === null ? null : { field: "hours", text: hours };
}

/** The request body for a form that has no problem. Weight is kept at its saved value outside General rotation. */
export function bodyOf(form: PlaylistForm, id: string | null, savedWeight: number): Record<string, unknown> {
  const interval = hasInterval(form.mode) ? Number(form.interval.trim()) : null;
  const weight = form.mode === "general" ? Number(form.weight.trim()) : savedWeight;
  return { ...(id === null ? {} : { id }), name: form.name.trim(), mode: form.mode, interval, weight, jingleMode: form.jingleMode, enabled: form.mode === "fallback" ? true : form.enabled, hours: form.mode === "fallback" ? null : hoursOfForm(form.hours) };
}

/** "Once per 5 songs", "General rotation" and so on, for the table. */
export function modeText(playlist: Pick<PlaylistRow, "mode" | "interval">): string {
  if (playlist.mode === "once_per_x_songs") return `Once per ${playlist.interval ?? "X"} songs`;
  if (playlist.mode === "once_per_x_minutes") return `Once per ${playlist.interval ?? "X"} minutes`;
  return MODES.find((m) => m.value === playlist.mode)?.label ?? "General rotation";
}

/** "3:45" for a length in milliseconds. */
export function clock(durationMs: number): string {
  const seconds = Math.max(0, Math.round(durationMs / 1000));
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;
}

function isMode(value: unknown): value is PlaylistMode {
  return MODES.some((m) => m.value === value);
}

function num(body: unknown, key: string): number | null {
  const value = field(body, key);
  return typeof value === "number" ? value : null;
}

/** Reads the list answer. Null when it does not have the expected shape. Exported for tests. */
export function listFromAnswer(body: unknown): { readonly playlists: readonly PlaylistRow[]; readonly limits: Limits } | null {
  const items = field(body, "playlists");
  if (!Array.isArray(items)) return null;
  const keys = ["maxPlaylists", "maxNameLength", "maxOncePerSongs", "maxOncePerMinutes", "maxWeight", "maxTracksPerChange", "maxPlayWindows"] as const;
  const values = keys.map((key) => num(field(body, "limits"), key));
  if (values.some((v) => v === null)) return null;
  const [maxPlaylists, maxNameLength, maxOncePerSongs, maxOncePerMinutes, maxWeight, maxTracksPerChange, maxPlayWindows] = values as number[];
  const playlists: PlaylistRow[] = [];
  for (const item of items as unknown[]) {
    const id = field(item, "id");
    const name = field(item, "name");
    const mode = field(item, "mode");
    const interval = field(item, "interval");
    const weight = num(item, "weight");
    const count = num(item, "trackCount");
    if (typeof id !== "string" || typeof name !== "string" || !isMode(mode) || (interval !== null && typeof interval !== "number") || weight === null || count === null) return null;
    playlists.push({ id, name, mode, interval: interval ?? null, weight, jingleMode: field(item, "jingleMode") === true, enabled: field(item, "enabled") === true, trackCount: count, hours: hoursFromAnswer(field(item, "hours")) });
  }
  return { playlists, limits: { maxPlaylists: maxPlaylists as number, maxNameLength: maxNameLength as number, maxOncePerSongs: maxOncePerSongs as number, maxOncePerMinutes: maxOncePerMinutes as number, maxWeight: maxWeight as number, maxTracksPerChange: maxTracksPerChange as number, maxPlayWindows: maxPlayWindows as number } };
}

/** Reads one page of tracks, from either the playlist's tracks or the Library search. Null when the shape is wrong. Exported for tests. */
export function tracksFromAnswer(body: unknown): { readonly tracks: readonly TrackRow[]; readonly next: string | null } | null {
  const items = field(body, "tracks");
  const next = field(body, "next");
  if (!Array.isArray(items) || (next !== null && typeof next !== "string")) return null;
  const tracks: TrackRow[] = [];
  for (const item of items as unknown[]) {
    const id = field(item, "id");
    const title = field(item, "title");
    const artist = field(item, "artist");
    const duration = num(item, "durationMs");
    if (typeof id !== "string" || typeof title !== "string" || typeof artist !== "string" || duration === null) return null;
    const coverUrl = field(item, "coverUrl");
    tracks.push({ id, title, artist, durationMs: duration, isJingle: field(item, "isJingle") === true, coverUrl: typeof coverUrl === "string" ? coverUrl : null });
  }
  return { tracks, next: next ?? null };
}

export type Reply = { readonly status: number; readonly body: unknown };

/** Sends one request. Gives null when the network failed; a cancelled request rejects so the caller can ignore it. */
export async function send(method: "GET" | "POST", path: string, body: unknown, signal: AbortSignal): Promise<Reply | null> {
  try {
    const response = await stationFetch(path, {
      method,
      headers: body === undefined ? {} : { "content-type": "application/json" },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      credentials: "same-origin",
      signal,
    });
    return { status: response.status, body: await response.json().catch(() => null) };
  } catch (error) {
    if (signal.aborted) throw error;
    return null;
  }
}

/** What a change came back as. The screen picks the sentence; nothing is taken from the server's words. */
export type Outcome = "ok" | "invalid" | "limit" | "conflict" | "not_found" | "rate_limited" | "unavailable";

export function outcomeOf(reply: Reply | null): Outcome {
  if (reply === null) return "unavailable";
  if (reply.status >= 200 && reply.status < 300) return "ok";
  if (reply.status === 429) return "rate_limited";
  if (reply.status === 400) return "invalid";
  if (reply.status === 404) return "not_found";
  if (reply.status === 409) return field(reply.body, "error", "code") === "LIMIT_REACHED" ? "limit" : "conflict";
  return "unavailable";
}

/** One sentence per failure. They name the person's input or the rule, and nothing about the server. */
export function failureText(outcome: Exclude<Outcome, "ok">): string {
  switch (outcome) {
    case "invalid":
      return "Check the details and try again.";
    case "limit":
      return "A limit is reached. Remove something or ask an admin to raise the limit.";
    case "conflict":
      return "Another playlist is already the fallback. Change that one first.";
    case "not_found":
      return "This playlist no longer exists.";
    case "rate_limited":
      return "Too many tries. Wait a moment and try again.";
    default:
      return "Something went wrong. Try again in a moment.";
  }
}
