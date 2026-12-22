import { useCallback, useEffect, useRef, useState } from "react";
import { send } from "../../../entities/http/send";

export type WriteResult = null | "saved" | "invalid" | "failed" | "limit" | "in_use";

const WORDS_FOR = (status: number, code: unknown): WriteResult => {
  if (status === 200) return "saved";
  if (status === 400) return "invalid";
  if (status === 409) return code === "IN_USE" ? "in_use" : "limit";
  return "failed";
};

/** One change to the added storages at a time. Leaving the page cancels a running request. */
export function useStorageWrite(onDone: () => void) {
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<WriteResult>(null);
  const running = useRef<AbortController | null>(null);
  useEffect(() => () => running.current?.abort(), []);

  const write = useCallback(
    async (action: "add" | "change" | "remove", body: unknown): Promise<boolean> => {
      const controller = new AbortController();
      running.current = controller;
      setBusy(true);
      setResult(null);
      const reply = await send("POST", `/api/admin/storage/${action}`, body, controller.signal).catch(() => null);
      if (controller.signal.aborted) return false;
      setBusy(false);
      const next = reply === null ? "failed" : WORDS_FOR(reply.status, (reply.body as { error?: { code?: unknown } } | null)?.error?.code);
      setResult(next);
      if (next === "saved") onDone();
      return next === "saved";
    },
    [onDone],
  );
  return { busy, result, write, clear: useCallback(() => setResult(null), []) };
}
