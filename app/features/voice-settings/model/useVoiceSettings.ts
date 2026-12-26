import { useCallback, useEffect, useRef, useState } from "react";
import { refreshStation } from "../../../entities/station/station";
import type { SaveResult } from "../../../shared/ui/result-notice";
import {
  providersFromUsage,
  voiceGroupFromSettings,
  type ProviderUsage,
  type VoiceGroup,
} from "./voice";
import { field } from "../../../entities/session/json";
import { sessionFetch } from "../../../entities/session/sessionFetch";

export type VoiceLoad =
  | { readonly status: "loading" }
  | { readonly status: "error" }
  | {
      readonly status: "ready";
      readonly group: VoiceGroup;
      readonly providers: readonly ProviderUsage[];
    };

async function readJson(path: string, signal: AbortSignal): Promise<unknown> {
  const response = await sessionFetch(path, { credentials: "same-origin", signal });
  return response.status === 200
    ? await response.json().catch(() => null)
    : null;
}

async function put(
  path: string,
  body: unknown,
  signal: AbortSignal,
): Promise<"ok" | "invalid" | "failed"> {
  const response = await sessionFetch(path, {
    method: "PUT",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
    credentials: "same-origin",
    signal,
  });
  return response.ok ? "ok" : response.status === 400 ? "invalid" : "failed";
}

async function fetchAll(signal: AbortSignal): Promise<VoiceLoad> {
  const [settings, usage] = await Promise.all([
    readJson("/api/admin/settings/voice", signal),
    readJson("/api/admin/usage", signal),
  ]);
  const group = voiceGroupFromSettings(field(settings, "settings"));
  const providers = providersFromUsage(usage);
  return group === null || providers === null
    ? { status: "error" }
    : { status: "ready", group, providers };
}

/**
 * Reads the voice group and the usage answer (both admin routes) and saves them together: the limits first, then the
 * group. If the first save fails the second is not tried; saving again repeats both, which is safe because each replaces
 * its values. One save at a time; leaving the page cancels a running request.
 */
export function useVoiceSettings(): {
  readonly load: VoiceLoad;
  readonly reload: () => void;
  /** Reads again without the loading state, so what is open on the page stays open. */
  readonly refresh: () => void;
  readonly saving: boolean;
  readonly result: SaveResult;
  readonly clearResult: () => void;
  readonly save: (
    limits: { upsertLimits: readonly unknown[] },
    group: unknown,
  ) => void;
} {
  const [load, setLoad] = useState<VoiceLoad>({ status: "loading" });
  const [round, setRound] = useState(0);
  const [saving, setSaving] = useState(false);
  const [result, setResult] = useState<SaveResult>(null);
  const running = useRef<AbortController | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    setLoad({ status: "loading" });
    fetchAll(controller.signal)
      .then(setLoad)
      .catch(() => {
        if (!controller.signal.aborted) setLoad({ status: "error" });
      });
    return () => controller.abort();
  }, [round]);

  useEffect(() => () => running.current?.abort(), []);

  const refresh = useCallback(() => {
    fetchAll(new AbortController().signal)
      .then((fresh) => fresh.status === "ready" && setLoad(fresh))
      .catch(() => undefined);
  }, []);

  const save = useCallback(
    (limits: { upsertLimits: readonly unknown[] }, group: unknown) => {
      if (running.current !== null) return;
      const controller = new AbortController();
      running.current = controller;
      setSaving(true);
      setResult(null);
      const run = async (): Promise<SaveResult> => {
        if (limits.upsertLimits.length > 0) {
          const first = await put(
            "/api/admin/usage",
            limits,
            controller.signal,
          );
          if (first !== "ok") return first;
        }
        const second = await put(
          "/api/admin/settings/voice",
          group,
          controller.signal,
        );
        return second === "ok" ? "saved" : second;
      };
      run()
        .then((outcome) => {
          running.current = null;
          setSaving(false);
          setResult(outcome);
          // After a save the page quietly reads the saved values again, so what it compares against is current.
          if (outcome === "saved") {
            refreshStation();
            refresh();
          }
        })
        .catch(() => {
          if (controller.signal.aborted) return;
          running.current = null;
          setSaving(false);
          setResult("failed");
        });
    },
    [refresh],
  );

  return {
    load,
    reload: useCallback(() => setRound((n) => n + 1), []),
    refresh,
    saving,
    result,
    save,
    clearResult: useCallback(() => setResult(null), []),
  };
}
