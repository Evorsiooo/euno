import { dayNumber, minutesOfTime, type ShowRepeat, type ShowRule } from "../../../../core";
import type { Reply } from "../../../entities/http/send";
import { field } from "../../../entities/session/json";

/** One show as the admin read gives it. */
export type Show = ShowRule & { readonly djs: readonly Person[]; readonly playlistId: string | null; readonly artworkUrl: string | null };
export type Person = { readonly id: string; readonly username: string };
export type Choice = { readonly id: string; readonly name: string; readonly totalDurationMs: number };

/**
 * A warning when the show's playlist has less music than the show is long (ux-spec 5.4); null when it is filled, or when
 * the show uses the usual rotation.
 */
export function notFilled(playlistId: string | null, showMinutes: number, playlists: readonly Choice[]): string | null {
  const playlist = playlists.find((p) => p.id === playlistId);
  if (playlist === undefined || !(showMinutes > 0) || playlist.totalDurationMs >= showMinutes * 60_000) return null;
  const whole = Math.floor(playlist.totalDurationMs / 60_000);
  const minutes = whole === 0 && playlist.totalDurationMs > 0 ? "less than 1" : whole;
  return `Not filled with music: '${playlist.name}' has ${minutes} min for a ${showMinutes} min show, so tracks will repeat.`;
}

export const REPEATS: readonly { readonly value: ShowRepeat; readonly label: string }[] = [
  { value: "none", label: "Does not repeat" },
  { value: "weekly", label: "Every week" },
  { value: "biweekly", label: "Every 2 weeks" },
];

/** What the form holds while someone types. */
export type ShowForm = {
  readonly title: string;
  readonly description: string;
  readonly djIds: readonly string[];
  readonly date: string;
  readonly time: string;
  readonly length: string;
  readonly repeat: ShowRepeat;
  readonly until: string;
  readonly skipDates: readonly string[];
  readonly playlistId: string;
};

export function newForm(date: string, time = ""): ShowForm {
  return { title: "", description: "", djIds: [], date, time, length: "60", repeat: "none", until: "", skipDates: [], playlistId: "" };
}

export function formOf(show: Show): ShowForm {
  return {
    title: show.title,
    description: show.description,
    djIds: show.djIds,
    date: show.startDate,
    time: show.startTime,
    length: String(show.durationMinutes),
    repeat: show.repeat,
    until: show.untilDate ?? "",
    skipDates: show.skipDates,
    playlistId: show.playlistId ?? "",
  };
}

export type Problem = { readonly field: "title" | "date" | "time" | "length" | "until"; readonly text: string };

const lengthOk = (text: string): boolean => /^\d{1,6}$/.test(text.trim()) && Number(text.trim()) > 0;

/** What is wrong with the form, in words about what was typed. Null when it can be sent; the server owns the limits. */
export function formProblem(form: ShowForm): Problem | null {
  if (form.title.trim() === "") return { field: "title", text: "Enter a title." };
  if (dayNumber(form.date) === null) return { field: "date", text: "Enter a date." };
  if (minutesOfTime(form.time) === null) return { field: "time", text: "Enter a start time." };
  if (!lengthOk(form.length)) return { field: "length", text: "Enter the length in whole minutes." };
  if (form.repeat !== "none" && form.until !== "" && form.until < form.date) return { field: "until", text: "The last date cannot be before the first one." };
  return null;
}

/** The request body for a form that has no problem. Every field is sent, so nothing saved before is dropped by accident. */
export function bodyOf(form: ShowForm, id: string | null): Record<string, unknown> {
  const repeats = form.repeat !== "none";
  return {
    ...(id === null ? {} : { id }),
    title: form.title.trim(),
    description: form.description.trim(),
    djIds: form.djIds,
    startDate: form.date,
    startTime: form.time,
    durationMinutes: Number(form.length.trim()),
    repeat: form.repeat,
    untilDate: repeats && form.until !== "" ? form.until : null,
    skipDates: repeats ? form.skipDates : [],
    playlistId: form.playlistId === "" ? null : form.playlistId,
  };
}

const text = (value: unknown): string | null => (typeof value === "string" ? value : null);
const strings = (value: unknown): readonly string[] | null => (Array.isArray(value) && value.every((v) => typeof v === "string") ? (value) : null);

function peopleFrom(value: unknown): readonly Person[] | null {
  if (!Array.isArray(value)) return null;
  const people = (value as unknown[]).map((item) => ({ id: text(field(item, "id")), username: text(field(item, "username")) }));
  return people.every((p) => p.id !== null && p.username !== null) ? (people as Person[]) : null;
}

function repeatFrom(value: unknown): ShowRepeat | null {
  return REPEATS.find((r) => r.value === value)?.value ?? null;
}

function showFrom(item: unknown): Show | null {
  const read = (key: string) => text(field(item, key));
  const djs = peopleFrom(field(item, "djs"));
  const show = {
    id: read("id"),
    title: read("title"),
    description: read("description"),
    startDate: read("startDate"),
    startTime: read("startTime"),
    durationMinutes: typeof field(item, "durationMinutes") === "number" ? (field(item, "durationMinutes") as number) : null,
    repeat: repeatFrom(field(item, "repeat")),
    skipDates: strings(field(item, "skipDates")),
  };
  if (djs === null || Object.values(show).some((v) => v === null)) return null;
  return { ...(show as { [K in keyof typeof show]: NonNullable<(typeof show)[K]> }), djs, djIds: djs.map((d) => d.id), untilDate: read("untilDate"), playlistId: read("playlistId"), artworkUrl: read("artworkUrl") };
}

/** Reads the admin schedule answer. Null when it does not have the expected shape. */
export function scheduleFromAnswer(body: unknown): { readonly timeZone: string; readonly shows: readonly Show[] } | null {
  const timeZone = text(field(body, "timeZone"));
  const items = field(body, "shows");
  if (timeZone === null || !Array.isArray(items)) return null;
  const shows = (items as unknown[]).map(showFrom);
  return shows.every((s) => s !== null) ? { timeZone, shows: shows } : null;
}

/** The playlists a show may use, from the playlists read. */
export function playlistsFromAnswer(body: unknown): readonly Choice[] | null {
  const items = field(body, "playlists");
  if (!Array.isArray(items)) return null;
  const choices = (items as unknown[]).map((item) => {
    const total = field(item, "totalDurationMs");
    return { id: text(field(item, "id")), name: text(field(item, "name")), totalDurationMs: typeof total === "number" ? total : null };
  });
  return choices.every((c) => c.id !== null && c.name !== null && c.totalDurationMs !== null) ? (choices as Choice[]) : null;
}

export function usersPage(body: unknown): { readonly people: readonly Person[]; readonly next: string | null } | null {
  const people = peopleFrom(field(body, "users"));
  const next = field(body, "next");
  return people === null || (next !== null && typeof next !== "string") ? null : { people, next: next ?? null };
}

export type Failure =
  | { readonly kind: "conflict"; readonly title: string; readonly startUtcMs: number }
  | { readonly kind: "invalid" | "not_found" | "rate_limited" | "unavailable" };

const BY_STATUS: Readonly<Record<number, "invalid" | "not_found" | "rate_limited">> = { 400: "invalid", 404: "not_found", 429: "rate_limited" };

/** Why a change did not happen. Null when it did. */
export function failureOf(reply: Reply | null): Failure | null {
  if (reply === null) return { kind: "unavailable" };
  if (reply.status >= 200 && reply.status < 300) return null;
  const title = text(field(reply.body, "conflict", "title"));
  const start = field(reply.body, "conflict", "startUtcMs");
  if (reply.status === 409 && title !== null && typeof start === "number") return { kind: "conflict", title, startUtcMs: start };
  return { kind: BY_STATUS[reply.status] ?? "unavailable" };
}

const SENTENCES = {
  invalid: "Check the details and try again.",
  not_found: "This show no longer exists.",
  rate_limited: "Too many tries. Wait a moment and try again.",
  unavailable: "Something went wrong. Try again in a moment.",
} as const;

export function failureText(failure: Failure, timeZone: string): string {
  if (failure.kind !== "conflict") return SENTENCES[failure.kind];
  const when = new Intl.DateTimeFormat("en-GB", { timeZone, weekday: "long", day: "numeric", month: "long", hour: "2-digit", minute: "2-digit" }).format(failure.startUtcMs);
  return `This overlaps '${failure.title}' on ${when}. Change the time or the other show.`;
}
