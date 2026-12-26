import { useCallback, useEffect, useRef, useState } from "react";
import { send } from "../../../entities/http/send";
import type { SaveResult } from "../../../shared/ui/result-notice";
import { parseUsage, type Usage } from "./limits";
import { sessionFetch } from "../../../entities/session/sessionFetch";

export type LimitsLoad = { readonly status: "loading" } | { readonly status: "error" } | { readonly status: "ready"; readonly value: Usage; readonly round: number };

async function read(signal: AbortSignal): Promise<Usage | null> {
  const reply = await send("GET", "/api/admin/usage", undefined, signal);
  return reply?.status === 200 ? parseUsage(reply.body) : null;
}

async function put(body: unknown, signal: AbortSignal): Promise<SaveResult> {
  try {
    const response = await sessionFetch("/api/admin/usage", { method: "PUT", headers: { "content-type": "application/json" }, body: JSON.stringify(body), credentials: "same-origin", signal });
    return response.ok ? "saved" : response.status === 400 ? "invalid" : "failed";
  } catch {
    return "failed";
  }
}

/** Reads the usage and limits, saves changes and applies a plan. One request at a time. */
export function useLimits() {
  const [load, setLoad] = useState<LimitsLoad>({ status: "loading" });
  const [round, setRound] = useState(0);
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<SaveResult>(null);
  const running = useRef<AbortController | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    setLoad({ status: "loading" });
    read(controller.signal)
      .then((value) => setLoad(value === null ? { status: "error" } : { status: "ready", value, round }))
      .catch(() => undefined);
    return () => controller.abort();
  }, [round]);

  useEffect(() => () => running.current?.abort(), []);

  const run = useCallback(async (work: (signal: AbortSignal) => Promise<SaveResult>): Promise<SaveResult> => {
    if (running.current !== null) return null;
    const controller = new AbortController();
    running.current = controller;
    setBusy(true);
    setResult(null);
    const outcome = await work(controller.signal).catch(() => "failed" as const);
    running.current = null;
    if (controller.signal.aborted) return null;
    setBusy(false);
    setResult(outcome);
    return outcome;
  }, []);

  const reload = useCallback(() => setRound((n) => n + 1), []);
  const save = useCallback((body: unknown) => run((signal) => put(body, signal)), [run]);
  const applyPreset = useCallback(
    async (presetIds: readonly string[]) => {
      const outcome = await run(async (signal) => ((await send("POST", "/api/admin/usage/preset", { presetIds }, signal))?.status === 200 ? "saved" : "failed"));
      if (outcome === "saved") reload();
    },
    [run, reload],
  );
  const keepNumbers = useCallback(
    async (presetIds: readonly string[]) => {
      const outcome = await run(async (signal) => ((await send("POST", "/api/admin/usage/preset/keep", { presetIds }, signal))?.status === 200 ? "saved" : "failed"));
      if (outcome === "saved") reload();
    },
    [run, reload],
  );
  return { load, reload, busy, result, save, applyPreset, keepNumbers, clearResult: useCallback(() => setResult(null), []) };
}
