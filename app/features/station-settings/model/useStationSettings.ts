import { useCallback, useEffect, useRef, useState } from "react";
import { refreshStation } from "../../../entities/station/station";
import { bodyFromForm, formFromAnswer, type StationForm } from "./stationForm";
import { sessionFetch } from "../../../entities/session/sessionFetch";

export type LoadState = { readonly status: "loading" } | { readonly status: "error" } | { readonly status: "ready"; readonly form: StationForm };
/** The result of the last save. Only these words are shown, never the server's. */
export type SaveResult = "saved" | "invalid" | "failed" | null;

const PATH = "/api/admin/settings/station";

/** Reads the station group for the admin, and saves it. One save at a time; leaving the page cancels a running request. */
export function useStationSettings(): {
  readonly load: LoadState;
  readonly reload: () => void;
  readonly saving: boolean;
  readonly result: SaveResult;
  readonly save: (form: StationForm) => void;
} {
  const [load, setLoad] = useState<LoadState>({ status: "loading" });
  const [round, setRound] = useState(0);
  const [saving, setSaving] = useState(false);
  const [result, setResult] = useState<SaveResult>(null);
  const running = useRef<AbortController | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    setLoad({ status: "loading" });
    sessionFetch(PATH, { credentials: "same-origin", signal: controller.signal })
      .then(async (response) => (response.status === 200 ? formFromAnswer(await response.json().catch(() => null)) : null))
      .then((form) => setLoad(form === null ? { status: "error" } : { status: "ready", form }))
      .catch(() => {
        if (!controller.signal.aborted) setLoad({ status: "error" });
      });
    return () => controller.abort();
  }, [round]);

  useEffect(() => () => running.current?.abort(), []);

  const save = useCallback((form: StationForm) => {
    if (running.current !== null) return;
    const body = bodyFromForm(form);
    if (body === null) {
      setResult("invalid");
      return;
    }
    const controller = new AbortController();
    running.current = controller;
    setSaving(true);
    setResult(null);
    sessionFetch(PATH, { method: "PUT", headers: { "content-type": "application/json" }, body: JSON.stringify(body), credentials: "same-origin", signal: controller.signal })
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
  }, []);

  return { load, reload: useCallback(() => setRound((n) => n + 1), []), saving, result, save };
}
