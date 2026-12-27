import { useCallback, useEffect, useRef, useState } from "react";
import { FINISHED, type InstallJob } from "../../../core/install/job";
import type { ModuleFile } from "../../../core/install/moduleFiles";
import { send } from "../http/send";
import { field } from "../session/json";
import type { InstallerKind } from "./words";

export interface InstallState {
  /** Null when installing is not set up. */
  readonly kind: InstallerKind | null;
  readonly job: InstallJob | null;
  readonly pollSeconds: number;
  /** A problem found in the set-up, `"ok"`, or `null` when it was not asked. */
  readonly ready: string | null;
}

export type InstallLoad = { readonly status: "loading" } | { readonly status: "error" } | ({ readonly status: "ready" } & InstallState);

const running = (job: InstallJob | null): boolean => job !== null && !FINISHED.has(job.stage);

function jobFrom(value: unknown): InstallJob | null {
  return typeof field(value, "stage") === "string" ? (value as InstallJob) : null;
}

function parse(body: unknown): InstallState | null {
  const kind = field(body, "kind");
  const poll = field(field(body, "limits"), "pollSeconds");
  const ready = field(body, "ready");
  if (kind !== null && kind !== "github" && kind !== "server") return null;
  return { kind, job: jobFrom(field(body, "job")), pollSeconds: typeof poll === "number" ? poll : 5, ready: typeof ready === "string" ? ready : null };
}

/** What the server said to a new install, in words; `null` when it started. */
export type StartProblem = string | null;

async function start(path: string, body: unknown): Promise<StartProblem> {
  const reply = await send("POST", path, body, new AbortController().signal);
  if (reply?.status === 200) return null;
  if (reply?.status === 409) {
    const code = field(field(reply.body, "error"), "code");
    if (code === "UNCHECKED") return "Could not check for updates right now. Try again.";
    return code === "CHANGED" ? "The update changed. Reload the page." : "Another install is still going.";
  }
  const message = reply?.status === 400 || reply?.status === 403 ? field(field(reply.body, "error"), "message") : null;
  return typeof message === "string" ? message : "Could not start it. Try again.";
}

/**
 * The install in progress. The server carries it on by itself; while the page is open each request also does the next
 * small piece and shows where it is.
 */
export function useInstall(check = false) {
  const [load, setLoad] = useState<InstallLoad>({ status: "loading" });
  const [round, setRound] = useState(0);
  const loaded = useRef(false);
  useEffect(() => {
    const controller = new AbortController();
    send("GET", `/api/admin/install${check ? "?check=1" : ""}`, undefined, controller.signal)
      .then((reply) => {
        const state = reply?.status === 200 ? parse(reply.body) : null;
        if (state !== null) loaded.current = true;
        // A server restarting for an install does not answer for a moment: what was on the screen stays.
        if (state !== null || !loaded.current) setLoad(state === null ? { status: "error" } : { status: "ready", ...state });
      })
      .catch(() => undefined);
    return () => controller.abort();
  }, [round, check]);

  const job = load.status === "ready" ? load.job : null;
  const seconds = load.status === "ready" ? load.pollSeconds : 0;
  useEffect(() => {
    if (!running(job)) return;
    const controller = new AbortController();
    const timer = setTimeout(() => {
      send("POST", "/api/admin/install/step", {}, controller.signal)
        .then((reply) => {
          const next = reply?.status === 200 ? jobFrom(field(reply.body, "job")) : job;
          setLoad((now) => (now.status === "ready" ? { ...now, job: next === null ? null : { ...next } } : now));
        })
        .catch(() => undefined);
    }, seconds * 1_000);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [job, seconds]);

  const reload = useCallback(() => setRound((n) => n + 1), []);
  const after = useCallback(
    async (problem: Promise<StartProblem>) => {
      const answer = await problem;
      if (answer === null) reload();
      return answer;
    },
    [reload],
  );
  return {
    load,
    reload,
    startUpdate: (currentPassword: string, version: string, repository: string) => after(start("/api/admin/install/update", { currentPassword, version, repository })),
    startModule: (currentPassword: string, folder: string, files: readonly ModuleFile[]) => after(start("/api/admin/install/module", { currentPassword, folder, files })),
    async dismiss() {
      await send("POST", "/api/admin/install/cancel", {}, new AbortController().signal);
      reload();
    },
  };
}

export type Install = ReturnType<typeof useInstall>;
