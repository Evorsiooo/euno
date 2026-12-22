import { useCallback, useEffect, useState } from "react";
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

export type ReplayPage = { readonly replays: readonly ReplayRow[]; readonly next: number | null };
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

export function replaysApi(channelId: string, send: typeof sendRequest = sendRequest) {
  const limit = () => AbortSignal.timeout(10_000);
  const change = async (path: "update" | "delete", body: Record<string, unknown>): Promise<boolean> =>
    (await send("POST", `/api/studio/replays/${path}`, { channelId, ...body }, limit()).catch(() => null))?.status === 200;
  return {
    /** One page, newest first, or null when it could not be read. */
    async list(before: number | null): Promise<ReplayPage | null> {
      const older = before === null ? "" : `&before=${before}`;
      const reply = await send("GET", `/api/studio/replays?channelId=${encodeURIComponent(channelId)}${older}`, undefined, limit()).catch(() => null);
      const rows = field(reply?.body, "replays");
      if (reply?.status !== 200 || !Array.isArray(rows)) return null;
      const next = field(reply.body, "next");
      return { replays: rows.flatMap(rowFrom), next: typeof next === "number" ? next : null };
    },
    edit: (id: string, edit: ReplayEdit) => change("update", { id, ...edit }),
    remove: (id: string) => change("delete", { id }),
  };
}

const api = replaysApi("default");

/** The replays this person may work on, a page at a time. A change that was saved shows without reading again. */
export function useReplayList() {
  const [page, setPage] = useState<ReplayPage | null>(null);
  const [failed, setFailed] = useState(false);
  const [refused, setRefused] = useState(false);

  const load = useCallback(async (before: number | null) => {
    setFailed(false);
    const answer = await api.list(before);
    if (answer === null) return setFailed(true);
    setPage((held) => (before === null || held === null ? answer : { replays: [...held.replays, ...answer.replays], next: answer.next }));
  }, []);
  useEffect(() => void load(null), [load]);

  const after = (saved: boolean, apply: (rows: readonly ReplayRow[]) => readonly ReplayRow[]): boolean => {
    setRefused(!saved);
    if (saved) setPage((held) => (held === null ? held : { ...held, replays: apply(held.replays) }));
    return saved;
  };

  return {
    page,
    failed,
    refused,
    retry: () => void load(null),
    older: () => void load(page?.next ?? null),
    edit: async (id: string, edit: ReplayEdit) => after(await api.edit(id, edit), (rows) => rows.map((row) => (row.id === id ? { ...row, ...edit } : row))),
    remove: async (id: string) => after(await api.remove(id), (rows) => rows.filter((row) => row.id !== id)),
  };
}
