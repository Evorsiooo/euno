import { useCallback, useEffect, useRef, useState } from "react";
import { send } from "../../../entities/http/send";
import { field } from "../../../entities/session/json";

export type Target = { readonly id: string; readonly provider: string; readonly enabled: boolean; readonly usedBytes: number; readonly softCapBytes: number };
export type StorageLoad = { readonly status: "loading" } | { readonly status: "error" } | { readonly status: "ready"; readonly targets: readonly Target[] };
export type TestState = "testing" | "ok" | "failed";

/** Reads `GET /api/admin/storage`; null when the answer has another shape. */
export function parseTargets(body: unknown): readonly Target[] | null {
  const targets = field(body, "targets");
  if (!Array.isArray(targets)) return null;
  return targets.flatMap((item: unknown): Target[] => {
    const [id, provider, usedBytes, softCapBytes] = [field(item, "id"), field(item, "provider"), field(item, "usedBytes"), field(item, "softCapBytes")];
    if (typeof id !== "string" || typeof provider !== "string" || typeof usedBytes !== "number" || typeof softCapBytes !== "number") return [];
    return [{ id, provider, usedBytes, softCapBytes, enabled: field(item, "enabled") === true }];
  });
}

/** The storage list, and the connection test for one target at a time. */
export function useStorage() {
  const [load, setLoad] = useState<StorageLoad>({ status: "loading" });
  const [round, setRound] = useState(0);
  const [tests, setTests] = useState<Readonly<Record<string, TestState>>>({});
  const running = useRef<AbortController | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    // A re-read after a save keeps what is on screen until the new numbers arrive.
    send("GET", "/api/admin/storage", undefined, controller.signal)
      .then((reply) => {
        const targets = reply?.status === 200 ? parseTargets(reply.body) : null;
        setLoad(targets === null ? { status: "error" } : { status: "ready", targets });
      })
      .catch(() => undefined);
    return () => controller.abort();
  }, [round]);

  useEffect(() => () => running.current?.abort(), []);

  const test = useCallback(async (targetId: string) => {
    const controller = new AbortController();
    running.current = controller;
    setTests((current) => ({ ...current, [targetId]: "testing" }));
    const reply = await send("POST", "/api/admin/storage/test", { targetId }, controller.signal).catch(() => null);
    if (!controller.signal.aborted) setTests((current) => ({ ...current, [targetId]: reply?.status === 200 && field(reply.body, "connected") === true ? "ok" : "failed" }));
  }, []);

  const reload = useCallback(() => {
    setLoad((current) => (current.status === "error" ? { status: "loading" } : current));
    setRound((n) => n + 1);
  }, []);
  return { load, reload, tests, test };
}
