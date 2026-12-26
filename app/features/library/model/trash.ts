import { useCallback, useEffect, useRef, useState } from "react";
import { field } from "../../../entities/session/json";
import { send, type LibraryOutcome } from "./libraryApi";

/** One song in the trash. */
export type TrashedRow = { readonly id: string; readonly title: string; readonly artist: string; readonly durationMs: number; readonly deletedAtUtcMs: number };

export type TrashPage = {
  readonly tracks: readonly TrashedRow[];
  readonly next: string | null;
  /** For the whole trash. */
  readonly total: number;
  readonly bytes: number;
  /** 0: songs stay until someone deletes them. */
  readonly keepDays: number;
};

export type TrashState = { readonly status: "loading" } | { readonly status: "error" } | (TrashPage & { readonly status: "ready"; readonly loadingMore: boolean; readonly moreFailed: boolean });

function rowOf(item: unknown): TrashedRow | null {
  const [id, title, artist, durationMs, deletedAtUtcMs] = ["id", "title", "artist", "durationMs", "deletedAtUtcMs"].map((key) => field(item, key));
  if (typeof id !== "string" || typeof title !== "string" || typeof artist !== "string" || typeof durationMs !== "number" || typeof deletedAtUtcMs !== "number") return null;
  return { id, title, artist, durationMs, deletedAtUtcMs };
}

/** Reads one page of the trash answer. Null when it does not have the expected shape. Exported for tests. */
export function trashFromAnswer(body: unknown): TrashPage | null {
  const tracks = field(body, "tracks");
  const next = field(body, "next");
  const [total, bytes, keepDays] = ["total", "bytes", "keepDays"].map((key) => field(body, key));
  if (!Array.isArray(tracks) || (next !== null && typeof next !== "string") || typeof total !== "number" || typeof bytes !== "number" || typeof keepDays !== "number") return null;
  const rows = (tracks as unknown[]).map(rowOf);
  if (rows.some((row) => row === null)) return null;
  return { tracks: rows as TrashedRow[], next: next ?? null, total, bytes, keepDays };
}

async function readPage(after: string | null, signal: AbortSignal): Promise<TrashPage | null> {
  const reply = await send("GET", after === null ? "/api/admin/trash" : `/api/admin/trash?after=${encodeURIComponent(after)}`, undefined, signal);
  return reply !== null && reply.status === 200 ? trashFromAnswer(reply.body) : null;
}

const ready = (page: TrashPage): TrashState => ({ status: "ready", ...page, loadingMore: false, moreFailed: false });

/** The trash list. `reload` reads the first page again; `more` adds the next one. */
export function useTrashList(): { readonly state: TrashState; readonly reload: () => void; readonly more: () => void } {
  const [state, setState] = useState<TrashState>({ status: "loading" });
  const [round, setRound] = useState(0);
  const running = useRef<AbortController | null>(null);
  const latest = useRef(state);
  latest.current = state;

  useEffect(() => {
    const controller = new AbortController();
    running.current?.abort();
    running.current = controller;
    readPage(null, controller.signal)
      .then((page) => setState(page === null ? { status: "error" } : ready(page)))
      .catch(() => undefined);
    return () => controller.abort();
  }, [round]);

  const reload = useCallback(() => setRound((n) => n + 1), []);
  const more = useCallback(() => {
    const current = latest.current;
    if (current.status !== "ready" || current.next === null || current.loadingMore) return;
    const controller = new AbortController();
    running.current = controller;
    setState({ ...current, loadingMore: true, moreFailed: false });
    readPage(current.next, controller.signal)
      .then((page) => {
        setState((before) => {
          if (before.status !== "ready") return before;
          if (page === null) return { ...before, loadingMore: false, moreFailed: true };
          return { ...ready(page), tracks: [...before.tracks, ...page.tracks] } as TrashState;
        });
      })
      .catch(() => undefined);
  }, []);
  return { state, reload, more };
}

type Outcome = LibraryOutcome["kind"];

const failed = (reply: Awaited<ReturnType<typeof send>>): Outcome => (reply?.status === 429 ? "rate_limited" : "unavailable");

/** Deletes these for good. The server takes a batch at a time, so the rest is sent again. */
export async function deleteForGood(ids: readonly string[], signal: AbortSignal): Promise<Outcome> {
  let left = ids;
  while (left.length > 0) {
    const reply = await send("POST", "/api/admin/trash/delete", { ids: left }, signal);
    const taken = field(reply?.body, "taken");
    if (reply === null || reply.status !== 200 || typeof taken !== "number" || taken < 1) return failed(reply);
    left = left.slice(taken);
  }
  return "ok";
}

/** Deletes what was in the trash up to `before`, one batch per request, until nothing is left or a batch gets nowhere. */
export async function emptyTrash(before: number, signal: AbortSignal): Promise<Outcome> {
  for (;;) {
    const reply = await send("POST", "/api/admin/trash/empty", { before }, signal);
    const [removed, more] = [field(reply?.body, "removed"), field(reply?.body, "more")];
    if (reply === null || reply.status !== 200 || typeof removed !== "number" || (more === true && removed < 1)) return failed(reply);
    if (more !== true) return "ok";
  }
}
