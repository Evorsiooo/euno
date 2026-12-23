/** The public reads behind the Replays pages. Plain requests: no sign-in goes with them. */
import { currentStation } from "../../../entities/station/station";
import type { ReplayDesk } from "./deskReplay";
import { field } from "../../../entities/session/json";
import { requestLimit } from "../../../entities/session/requestLimit";

export type ReplaySummary = { readonly id: string; readonly title: string; readonly hostName: string; readonly startedAtUtcMs: number; readonly durationMs: number };
export type ReplayTrack = { readonly atMs: number; readonly durationMs: number; readonly title: string; readonly artist: string; readonly coverUrl?: string | null; readonly isJingle: boolean; readonly url: string | null };
export type ReplayVoiceFile = { readonly atMs: number; readonly durationMs: number; readonly url: string };
export type ReplayShow = ReplaySummary & { readonly description: string; readonly allowJumping: boolean; readonly tracks: readonly ReplayTrack[]; readonly voice: readonly ReplayVoiceFile[]; readonly desk?: ReplayDesk };
export type ReplayPage = { readonly replays: readonly ReplaySummary[]; readonly next: number | null };

const text = (value: unknown, key: string): string => {
  const held = field(value, key);
  return typeof held === "string" ? held : "";
};
const count = (value: unknown, key: string): number => {
  const held = field(value, key);
  return typeof held === "number" && Number.isFinite(held) ? held : 0;
};

function summaryFrom(value: unknown): ReplaySummary[] {
  const id = text(value, "id");
  if (id === "") return [];
  return [{ id, title: text(value, "title"), hostName: text(value, "hostName"), startedAtUtcMs: count(value, "startedAtUtcMs"), durationMs: count(value, "durationMs") }];
}

function trackFrom(value: unknown): ReplayTrack {
  const url = field(value, "url");
  const coverUrl = field(value, "coverUrl");
  return { ...(typeof coverUrl === "string" ? { coverUrl } : {}), atMs: count(value, "atMs"), durationMs: count(value, "durationMs"), title: text(value, "title"), artist: text(value, "artist"), isJingle: field(value, "isJingle") === true, url: typeof url === "string" ? url : null };
}

const listOf = (value: unknown, key: string): readonly unknown[] => {
  const held = field(value, key);
  return Array.isArray(held) ? held : [];
};

function deskFrom(value: unknown): { readonly desk?: ReplayDesk } {
  const desk = field(value, "desk");
  const events = listOf(desk, "events");
  const tracks = field(desk, "tracks");
  if (events.length === 0 || typeof tracks !== "object" || tracks === null) return {};
  const holdMs = field(desk, "holdMs");
  return { desk: { events: events as ReplayDesk["events"], tracks: tracks as ReplayDesk["tracks"], holdMs: typeof holdMs === "number" ? holdMs : null } };
}

export function showFrom(body: unknown): ReplayShow | null {
  const value = field(body, "replay");
  const [summary] = summaryFrom(value);
  if (summary === undefined) return null;
  return {
    ...summary,
    description: text(value, "description"),
    allowJumping: field(value, "allowJumping") === true,
    tracks: listOf(value, "tracks").map(trackFrom),
    ...deskFrom(value),
    voice: listOf(value, "voice").flatMap((file) => (text(file, "url") === "" ? [] : [{ atMs: count(file, "atMs"), durationMs: count(file, "durationMs"), url: text(file, "url") }])),
  };
}

async function read(path: string): Promise<{ readonly status: number; readonly body: unknown } | null> {
  const limit = requestLimit(undefined, currentStation().requestTimeoutSeconds);
  try {
    const response = await fetch(path, { credentials: "omit", signal: limit.signal });
    return { status: response.status, body: await response.json().catch(() => null) };
  } catch {
    return null;
  } finally {
    limit.done();
  }
}

/** One page of published shows, newest first, or null when it could not be read. */
export async function readReplays(before: number | null): Promise<ReplayPage | null> {
  const reply = await read(`/api/replays${before === null ? "" : `?before=${before}`}`);
  if (reply?.status !== 200 || !Array.isArray(field(reply.body, "replays"))) return null;
  const next = field(reply.body, "next");
  return { replays: listOf(reply.body, "replays").flatMap(summaryFrom), next: typeof next === "number" ? next : null };
}

/** One show; "missing" when there is no such published show. */
export async function readReplay(id: string): Promise<ReplayShow | "missing" | null> {
  const reply = await read(`/api/replays/show?id=${encodeURIComponent(id)}`);
  if (reply === null) return null;
  if (reply.status === 404 || reply.status === 400) return "missing";
  return reply.status === 200 ? showFrom(reply.body) : null;
}
