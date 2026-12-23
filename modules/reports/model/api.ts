/** The browser's side of the reports routes. */
import { withBotCheck } from "../../../app/entities/bot-check/botCheck";
import { field } from "../../../app/entities/session/json";
import { sessionFetch } from "../../../app/entities/session/sessionFetch";
import { timedFetch } from "../../../app/entities/session/timedFetch";

const BASE = "/api/modules/reports";

export const REASON_LABELS = { sound: "The sound", mix: "The mix", details: "Track details" } as const;
export type Reason = keyof typeof REASON_LABELS;

const BROWSER_KEY = "euno-sender";

/** A random id this browser keeps, made only when something is first sent. A browser that keeps nothing gets a new one. */
export function browserId(): string {
  try {
    const kept = window.localStorage.getItem(BROWSER_KEY);
    if (kept !== null && /^[A-Za-z0-9-]{16,64}$/.test(kept)) return kept;
    const made = crypto.randomUUID();
    window.localStorage.setItem(BROWSER_KEY, made);
    return made;
  } catch {
    return crypto.randomUUID();
  }
}

/** The most the server ever accepts; the admin can set less, and the server then says so. */
export const NOTE_BOUND = 2_000;

export type Sent = "sent" | "busy" | "long" | "failed";

export async function sendReport(report: { reason: Reason; note: string; trackId: string | null; replayId: string | null }, signal: AbortSignal): Promise<Sent> {
  try {
    const response = await withBotCheck(
      (headers) => timedFetch(`${BASE}/send`, { method: "POST", headers: { "content-type": "application/json", ...headers }, body: JSON.stringify({ ...report, browser: browserId() }), credentials: "same-origin", signal }),
      signal,
    );
    if (response.status === 429) return "busy";
    if (response.status === 400 && report.note !== "") return "long";
    return response.ok ? "sent" : "failed";
  } catch (error) {
    if (signal.aborted) throw error;
    return "failed";
  }
}

export type ReportRow = { readonly id: string; readonly atUtcMs: number; readonly reason: string; readonly note: string; readonly subject: string; readonly done: boolean; readonly muted: boolean };

export function pageFromAnswer(body: unknown): { readonly rows: readonly ReportRow[]; readonly next: string | null } | null {
  const reports = field(body, "reports");
  const next = field(body, "next");
  if (!Array.isArray(reports)) return null;
  const rows = (reports as ReportRow[]).filter((row) => typeof row.id === "string" && typeof row.atUtcMs === "number");
  return { rows, next: typeof next === "string" ? next : null };
}

/** One page, or null when it could not be read. */
export async function readReports(done: boolean, before: string | null, signal: AbortSignal) {
  const query = new URLSearchParams({ done: done ? "1" : "0", ...(before === null ? {} : { before }) });
  try {
    const response = await sessionFetch(`${BASE}/list?${query}`, { credentials: "same-origin", signal });
    return response.ok ? pageFromAnswer(await response.json().catch(() => null)) : null;
  } catch (error) {
    if (signal.aborted) throw error;
    return null;
  }
}

/** Marks a report, or mutes its sender. False when it did not work. */
export async function changeReport(action: "done" | "mute", body: { id: string; done?: boolean; muted?: boolean }): Promise<boolean> {
  try {
    const response = await sessionFetch(`${BASE}/${action}`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body), credentials: "same-origin" });
    return response.ok;
  } catch {
    return false;
  }
}
