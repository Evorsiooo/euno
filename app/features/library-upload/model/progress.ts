import type { FileRow } from "./types";

/** How far along one file is, 0 to 1: reading it is the first part, sending it the middle, adding it the last. */
function shareOf(row: FileRow): number {
  if (row.status === "done") return 1;
  if (row.status === "finishing") return 0.9;
  if (row.status === "uploading") return 0.3 + 0.6 * ((row.percent ?? 0) / 100);
  return row.status === "preparing" ? 0.1 : 0;
}

/** A failed file is left out: it must not count as work done. */
export function overallProgress(all: readonly FileRow[]): number {
  const rows = all.filter((row) => row.status !== "failed");
  return rows.length === 0 ? 0 : rows.reduce((sum, row) => sum + shareOf(row), 0) / rows.length;
}

/** ux-spec 5.2: a time estimate only for work that has already taken this long. */
export const ESTIMATE_AFTER_MS = 10_000;

/** Plain words for what is left, from the pace so far; null when it is too early to say. */
export function timeLeft(elapsedMs: number, from: number, now: number): string | null {
  const gained = now - from;
  if (elapsedMs < ESTIMATE_AFTER_MS || gained <= 0.02) return null;
  const minutes = (elapsedMs * ((1 - now) / gained)) / 60_000;
  if (minutes < 1) return "Less than a minute left";
  const rounded = Math.ceil(minutes);
  return rounded === 1 ? "About a minute left" : `About ${rounded} minutes left`;
}
