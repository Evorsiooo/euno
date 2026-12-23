import { field } from "../../../entities/session/json";

export type Play = { readonly startedAtUtcMs: number; readonly title: string; readonly artist: string; readonly isJingle: boolean; readonly djName: string | null };

export type HistoryFilter = {
  /** A calendar day, "YYYY-MM-DD", in the person's own time zone. Empty means no limit. */
  readonly fromDay: string;
  readonly toDay: string;
  readonly jingles: boolean;
};

export const NO_FILTER: HistoryFilter = { fromDay: "", toDay: "", jingles: false };

/** The filter the screen's address asks for. */
export function readFilter(search: string): HistoryFilter {
  const query = new URLSearchParams(search);
  return { fromDay: query.get("from") ?? "", toDay: query.get("to") ?? "", jingles: query.get("jingles") === "1" };
}

/** Start of a local calendar day in UTC milliseconds, or null when the text is not a day. */
function dayStart(text: string, plusDays: number): number | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(text);
  if (match === null) return null;
  const [year, month, day] = [Number(match[1]), Number(match[2]), Number(match[3])];
  const real = new Date(year, month - 1, day);
  // A day that rolled over (31 February) or lies before 1970 (the server takes no negative time) is not a day.
  if (real.getMonth() !== month - 1 || real.getDate() !== day || year < 1971) return null;
  return new Date(year, month - 1, day + plusDays).getTime();
}

/** The request address. The end day is included, so the server gets the start of the next day; `before` continues a list. */
export function historyPath(filter: HistoryFilter, before: number | null): string {
  const query = new URLSearchParams();
  const from = dayStart(filter.fromDay, 0);
  const to = before ?? dayStart(filter.toDay, 1);
  if (from !== null) query.set("from", String(from));
  if (to !== null) query.set("to", String(to));
  if (filter.jingles) query.set("jingles", "1");
  const text = query.toString();
  return text === "" ? "/api/admin/history" : `/api/admin/history?${text}`;
}

/** True when the end day comes before the start day, which can never match anything. */
export function rangeIsBackwards(filter: HistoryFilter): boolean {
  const from = dayStart(filter.fromDay, 0);
  const to = dayStart(filter.toDay, 0);
  return from !== null && to !== null && to < from;
}

/** Reads one page. Null when the answer does not have the expected shape. */
export function pageFromAnswer(body: unknown): { readonly rows: readonly Play[]; readonly next: number | null } | null {
  const entries = field(body, "entries");
  const next = field(body, "next");
  if (!Array.isArray(entries) || (next !== null && typeof next !== "number")) return null;
  const rows = entries.flatMap((item: unknown): Play[] => {
    const [at, title, artist, dj] = [field(item, "startedAtUtcMs"), field(item, "title"), field(item, "artist"), field(item, "djName")];
    if (typeof at !== "number" || typeof title !== "string" || typeof artist !== "string") return [];
    return [{ startedAtUtcMs: at, title, artist, isJingle: field(item, "isJingle") === true, djName: typeof dj === "string" ? dj : null }];
  });
  return { rows, next: next ?? null };
}
