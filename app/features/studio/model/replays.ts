import { useCallback, useEffect, useRef, useState } from "react";
import { send as sendRequest } from "../../../entities/http/send";
import { field } from "../../../entities/session/json";

export type ReplayRow = {
  readonly id: string;
  readonly title: string;
  readonly description: string;
  readonly hostName: string;
  readonly startedAtUtcMs: number;
  /** null while the show is on. */
  readonly endedAtUtcMs: number | null;
  readonly published: boolean;
  readonly allowJumping: boolean;
};

/** The longest title and description the station accepts, when the server says. */
export type ReplayLimits = { readonly title?: number; readonly description?: number };
export type ReplayPage = { readonly replays: readonly ReplayRow[]; readonly next: number | null; readonly limits: ReplayLimits };
export type ReplayEdit = Partial<Pick<ReplayRow, "title" | "description" | "published" | "allowJumping">>;

function rowFrom(value: unknown): ReplayRow[] {
  const id = field(value, "id");
  const startedAtUtcMs = field(value, "startedAtUtcMs");
  if (typeof id !== "string" || typeof startedAtUtcMs !== "number") return [];
  const text = (key: string): string => {
    const held = field(value, key);
    return typeof held === "string" ? held : "";
  };
  const endedAtUtcMs = field(value, "endedAtUtcMs");
  return [
    {
      id,
      startedAtUtcMs,
      title: text("title"),
      description: text("description"),
      hostName: text("hostName"),
      endedAtUtcMs: typeof endedAtUtcMs === "number" ? endedAtUtcMs : null,
      published: field(value, "published") === true,
      allowJumping: field(value, "allowJumping") === true,
    },
  ];
}

/** Far more requests than the longest show needs. */
const MOST_ASKS = 500;

export function replaysApi(channelId: string, send: typeof sendRequest = sendRequest) {
  // Nothing cancels these; `send` still gives up after the station's request time limit.
  const limit = () => new AbortController().signal;
  const post = (path: "update" | "delete", body: Record<string, unknown>) => send("POST", `/api/studio/replays/${path}`, { channelId, ...body }, limit()).catch(() => null);
  const change = async (path: "update" | "delete", body: Record<string, unknown>): Promise<boolean> => (await post(path, body))?.status === 200;
  /** A long show's voice files are removed a few per request: ask again while the station says there are more. */
  const removeAll = async (id: string): Promise<boolean> => {
    for (let asked = 0; asked < MOST_ASKS; asked += 1) {
      const reply = await post("delete", { id });
      if (reply?.status !== 200) return false;
      if (field(reply.body, "more") !== true) return true;
    }
    return false;
  };
  return {
    /** One page, newest first, or null when it could not be read. */
    async list(before: number | null): Promise<ReplayPage | null> {
      const older = before === null ? "" : `&before=${before}`;
      const reply = await send("GET", `/api/studio/replays?channelId=${encodeURIComponent(channelId)}${older}`, undefined, limit()).catch(() => null);
      const rows = field(reply?.body, "replays");
      if (reply?.status !== 200 || !Array.isArray(rows)) return null;
      const next = field(reply.body, "next");
      const bound = (key: "title" | "description") => {
        const held = field(reply.body, "limits", key);
        return typeof held === "number" ? { [key]: held } : {};
      };
      return { replays: rows.flatMap(rowFrom), next: typeof next === "number" ? next : null, limits: { ...bound("title"), ...bound("description") } };
    },
    edit: (id: string, edit: ReplayEdit) => change("update", { id, ...edit }),
    remove: (id: string) => removeAll(id),
  };
}

const api = replaysApi("default");

/** The replays this person may work on, a page at a time. A change that was saved shows without reading again. */
export function useReplayList() {
  const [page, setPage] = useState<ReplayPage | null>(null);
  const [failed, setFailed] = useState(false);
  const [refused, setRefused] = useState(false);
  const [olderFailed, setOlderFailed] = useState(false);
  const [loadingOlder, setLoadingOlder] = useState(false);
  // Two presses before the screen redraws must still ask only once.
  const asking = useRef(false);

  const load = useCallback(async () => {
    setFailed(false);
    const answer = await api.list(null);
    if (answer === null) return setFailed(true);
    setPage(answer);
  }, []);
  useEffect(() => void load(), [load]);

  const older = async () => {
    if (asking.current || page === null || page.next === null) return;
    asking.current = true;
    setLoadingOlder(true);
    const answer = await api.list(page.next);
    asking.current = false;
    setLoadingOlder(false);
    setOlderFailed(answer === null);
    if (answer !== null) setPage((held) => (held === null ? answer : { ...answer, replays: [...held.replays, ...answer.replays] }));
  };

  const after = (saved: boolean, apply: (rows: readonly ReplayRow[]) => readonly ReplayRow[]): boolean => {
    setRefused(!saved);
    if (saved) setPage((held) => (held === null ? held : { ...held, replays: apply(held.replays) }));
    return saved;
  };

  // The last one on screen went while older ones exist: read the first page again.
  const emptied = page !== null && page.replays.length === 0 && page.next !== null;
  useEffect(() => {
    if (emptied) void load();
  }, [emptied, load]);

  return {
    page: emptied ? null : page,
    failed,
    refused,
    olderFailed,
    loadingOlder,
    retry: () => void load(),
    older: () => void older(),
    edit: async (id: string, edit: ReplayEdit) => after(await api.edit(id, edit), (rows) => rows.map((row) => (row.id === id ? { ...row, ...edit } : row))),
    remove: async (id: string) => after(await api.remove(id), (rows) => rows.filter((row) => row.id !== id)),
  };
}
