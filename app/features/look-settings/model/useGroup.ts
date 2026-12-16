import { useCallback, useEffect, useRef, useState } from "react";
import { field } from "../../../entities/session/json";
import { refreshStation } from "../../../entities/station/station";

export type GroupLoad<T> = { readonly status: "loading" } | { readonly status: "error" } | { readonly status: "ready"; readonly value: T };
/** The result of the last save. Only these words are shown, never the server's. */
export type SaveResult = "saved" | "invalid" | "failed" | null;

/**
 * Reads one admin setting group (`/api/admin/settings/<key>`) and saves it. `parse` turns the answer into the screen's own
 * shape (null when the shape is wrong). One save at a time; leaving the page cancels a running request. After a save the
 * public read is refreshed, so the page itself shows the new look at once.
 */
export function useGroup<T>(key: string, parse: (settings: unknown) => T | null): {
  readonly load: GroupLoad<T>;
  readonly reload: () => void;
  readonly saving: boolean;
  readonly result: SaveResult;
  readonly save: (body: unknown) => void;
  readonly clearResult: () => void;
} {
  const [load, setLoad] = useState<GroupLoad<T>>({ status: "loading" });
  const [round, setRound] = useState(0);
  const [saving, setSaving] = useState(false);
  const [result, setResult] = useState<SaveResult>(null);
  const running = useRef<AbortController | null>(null);
  const parseRef = useRef(parse);
  parseRef.current = parse;
  const path = `/api/admin/settings/${key}`;

  useEffect(() => {
    const controller = new AbortController();
    setLoad({ status: "loading" });
    fetch(path, { credentials: "same-origin", signal: controller.signal })
      .then(async (response) => {
        const body: unknown = response.status === 200 ? await response.json().catch(() => null) : null;
        const settings = field(body, "settings");
        return settings === undefined ? null : parseRef.current(settings);
      })
      .then((value) => setLoad(value === null ? { status: "error" } : { status: "ready", value }))
      .catch(() => {
        if (!controller.signal.aborted) setLoad({ status: "error" });
      });
    return () => controller.abort();
  }, [path, round]);

  useEffect(() => () => running.current?.abort(), []);

  const save = useCallback(
    (body: unknown) => {
      if (running.current !== null) return;
      const controller = new AbortController();
      running.current = controller;
      setSaving(true);
      setResult(null);
      fetch(path, { method: "PUT", headers: { "content-type": "application/json" }, body: JSON.stringify(body), credentials: "same-origin", signal: controller.signal })
        .then((response) => {
          running.current = null;
          setSaving(false);
          setResult(response.ok ? "saved" : response.status === 400 ? "invalid" : "failed");
          if (response.ok) refreshStation();
        })
        .catch(() => {
          if (controller.signal.aborted) return;
          running.current = null;
          setSaving(false);
          setResult("failed");
        });
    },
    [path],
  );

  return { load, reload: useCallback(() => setRound((n) => n + 1), []), saving, result, save, clearResult: useCallback(() => setResult(null), []) };
}
