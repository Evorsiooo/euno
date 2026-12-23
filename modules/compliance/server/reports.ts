/**
 * What a play report is made of. The server only hands out pages of rows; the browser puts the file together, so a long
 * period never asks much of the server at once.
 */
import type { PlayedTrack } from "../../../platform/contracts";
import type { AudiencePoint, ModuleContext } from "../../serverTypes";
import { rightsOf } from "./store";

const HOUR_S = 3_600;

export interface ReportPlay {
  readonly startedAtUtcMs: number;
  readonly title: string;
  readonly artist: string;
  readonly album: string;
  readonly durationMs: number;
  readonly isrc: string;
  readonly label: string;
  /** How many were listening when it started; null when nothing was counted. */
  readonly listeners: number | null;
  readonly djName: string;
}

/** The longest period one signal can cover, so a point starting before the first play is not missed. */
const LONGEST_PERIOD_MS = 3_600_000;

export function listenersAt(points: readonly AudiencePoint[], atMs: number): number {
  return points.reduce((sum, point) => (point.startUtcMs <= atMs && atMs < point.startUtcMs + point.seconds * 1_000 ? sum + point.listeners : sum), 0);
}

export async function playsPage(context: ModuleContext, channelId: string, fromMs: number, beforeMs: number, pageSize: number) {
  const rows = await context.played(channelId, fromMs, beforeMs, pageSize + 1);
  const page: readonly PlayedTrack[] = rows.slice(0, pageSize);
  const last = page.at(-1);
  if (last === undefined) return { plays: [] as ReportPlay[], next: null };
  const ids = [...new Set(page.map((play) => play.trackId))];
  const [tracks, rights, audience] = await Promise.all([context.library.tracks(ids), rightsOf(context.database, ids), context.signals().then((signals) => signals.audience)]);
  const points = (await audience?.points(channelId, last.startedAtUtcMs - LONGEST_PERIOD_MS, beforeMs)) ?? null;
  const plays: ReportPlay[] = page.map((play) => ({
    startedAtUtcMs: play.startedAtUtcMs,
    title: play.title,
    artist: play.artist,
    album: tracks.get(play.trackId)?.album ?? "",
    durationMs: play.durationMs,
    isrc: rights.get(play.trackId)?.isrc ?? "",
    label: rights.get(play.trackId)?.label ?? "",
    listeners: points === null ? null : listenersAt(points, play.startedAtUtcMs),
    djName: play.djName ?? "",
  }));
  return { plays, next: rows.length > pageSize ? last.startedAtUtcMs : null };
}

/** Aggregate Tuning Hours: the hours of all listeners added together. */
export async function tuningHours(context: ModuleContext, channelId: string, fromMs: number, toMs: number): Promise<number | null> {
  const points = await (await context.signals()).audience?.points(channelId, fromMs, toMs);
  return points === undefined ? null : points.reduce((sum, point) => sum + point.listeners * point.seconds, 0) / HOUR_S;
}
