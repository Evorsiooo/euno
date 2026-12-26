import { useCallback, useEffect, useRef, useState } from "react";
import { send, type Reply } from "../../../entities/http/send";
import { field } from "../../../entities/session/json";

export type BackupRow = { readonly id: string; readonly atUtcMs: number; readonly preset: "full" | "light"; readonly files: number; readonly bytes: number; readonly beforeRestore: boolean; readonly left: number };
export type Progress = { readonly kind: "backup" | "restore"; readonly phase: string; readonly missing: number | null; readonly names: readonly string[]; readonly stopped: string | null; readonly skipped: number };
export type BackupView = {
  readonly storage: { readonly endpointUrl: string; readonly bucket: string; readonly usable: boolean } | null;
  readonly progress: Progress | null;
  readonly lastFinishedUtcMs: number | null;
  readonly error: string | null;
  /** What a backup holds unless asked otherwise. */
  readonly preset: "full" | "light";
  /** `null` when the backup storage could not be read. */
  readonly backups: readonly BackupRow[] | null;
};
export type BackupsState = { readonly status: "loading" } | { readonly status: "error" } | (BackupView & { readonly status: "ready" });

function progressOf(value: unknown): Progress | null {
  const [kind, phase, missing, names] = ["kind", "phase", "missing", "names"].map((key) => field(value, key));
  const [stopped, skipped] = [field(value, "stopped"), field(value, "skipped")];
  if ((kind !== "backup" && kind !== "restore") || typeof phase !== "string") return null;
  return { kind, phase, missing: typeof missing === "number" ? missing : null, names: Array.isArray(names) ? (names as unknown[]).filter((name) => typeof name === "string") : [], stopped: typeof stopped === "string" ? stopped : null, skipped: typeof skipped === "number" ? skipped : 0 };
}

function rowOf(value: unknown): BackupRow | null {
  const [id, atUtcMs, preset, files, bytes, beforeRestore] = ["id", "atUtcMs", "preset", "files", "bytes", "beforeRestore"].map((key) => field(value, key));
  const left = field(value, "left");
  if (typeof id !== "string" || typeof atUtcMs !== "number" || (preset !== "full" && preset !== "light") || typeof files !== "number" || typeof bytes !== "number") return null;
  return { id, atUtcMs, preset, files, bytes, beforeRestore: beforeRestore === true, left: typeof left === "number" ? left : 0 };
}

/** Reads the answer of `GET /api/admin/backups`. Null when it does not have the expected shape. Exported for tests. */
export function backupsFromAnswer(body: unknown): BackupView | null {
  const [storage, progress, lastFinishedUtcMs, error, backups] = ["storage", "progress", "lastFinishedUtcMs", "error", "backups"].map((key) => field(body, key));
  const [endpointUrl, bucket, usable] = ["endpointUrl", "bucket", "usable"].map((key) => field(storage, key));
  const connected = typeof endpointUrl === "string" && typeof bucket === "string";
  if (!connected && storage !== null) return null;
  return {
    storage: connected ? { endpointUrl, bucket, usable: usable === true } : null,
    progress: progressOf(progress),
    lastFinishedUtcMs: typeof lastFinishedUtcMs === "number" ? lastFinishedUtcMs : null,
    error: typeof error === "string" ? error : null,
    preset: field(body, "preset") === "full" ? "full" : "light",
    backups: Array.isArray(backups) ? (backups as unknown[]).map(rowOf).filter((row) => row !== null) : null,
  };
}

export const running = (progress: Progress | null): boolean => progress !== null && progress.phase !== "done";

export type Action = "storage" | "disconnect" | "start" | "restore" | "cancel";
export type ActionResult = null | "ok" | "invalid" | "unreachable" | "busy" | "failed";

const resultOf = (reply: Reply | null): ActionResult => {
  if (reply === null) return "failed";
  if (reply.status === 200) return "ok";
  if (reply.status === 400) return "invalid";
  if (reply.status === 502) return "unreachable";
  return reply.status === 409 ? "busy" : "failed";
};

/** Milliseconds between two steps while this page moves a backup on. */
const STEP_PAUSE_MS = 1_000;

/** The backups page: what there is, one change at a time, and the steps of whatever is under way while the page is open. */
export function useBackups() {
  const [state, setState] = useState<BackupsState>({ status: "loading" });
  const [round, setRound] = useState(0);
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<ActionResult>(null);
  const leaving = useRef(new AbortController());
  useEffect(() => {
    leaving.current = new AbortController();
    return () => leaving.current.abort();
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    send("GET", "/api/admin/backups", undefined, controller.signal)
      .then((reply) => {
        const view = reply?.status === 200 ? backupsFromAnswer(reply.body) : null;
        setState(view === null ? { status: "error" } : { status: "ready", ...view });
      })
      .catch(() => undefined);
    return () => controller.abort();
  }, [round]);

  const reload = useCallback(() => setRound((n) => n + 1), []);
  const underWay = state.status === "ready" && running(state.progress);

  useEffect(() => {
    if (!underWay) return;
    const controller = new AbortController();
    let timer = 0;
    const step = () => {
      send("POST", "/api/admin/backups/step", {}, controller.signal)
        .then((reply) => {
          const progress = progressOf(field(reply?.body, "progress"));
          if (reply?.status === 200 && !running(progress)) reload();
          else {
            if (reply?.status === 200) setState((now) => (now.status === "ready" ? { ...now, progress } : now));
            timer = window.setTimeout(step, STEP_PAUSE_MS);
          }
        })
        .catch(() => undefined);
    };
    step();
    return () => {
      controller.abort();
      window.clearTimeout(timer);
    };
  }, [underWay, reload]);

  const act = useCallback(
    async (action: Action, body: unknown): Promise<boolean> => {
      const signal = leaving.current.signal;
      setBusy(true);
      setResult(null);
      const reply = await send("POST", `/api/admin/backups/${action}`, body, signal).catch(() => null);
      if (signal.aborted) return false;
      setBusy(false);
      const next = resultOf(reply);
      setResult(next);
      if (next === "ok") reload();
      return next === "ok";
    },
    [reload],
  );

  return { state, reload, busy, result, act, clear: useCallback(() => setResult(null), []) };
}

export type Backups = ReturnType<typeof useBackups>;
