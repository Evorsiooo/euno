import { useCallback, useEffect, useState } from "react";
import { setupItemsFromAnswer, type SetupItem } from "./items";
import { stationFetch } from "../../../entities/station/stationFetch";

export type SetupState =
  | { readonly status: "loading" }
  | { readonly status: "error" }
  | { readonly status: "ready"; readonly items: readonly SetupItem[] };

/** Reads the checklist from the server, which re-checks every step from real data on each read. */
export function useSetup(): { readonly state: SetupState; readonly reload: () => void } {
  const [state, setState] = useState<SetupState>({ status: "loading" });
  const [round, setRound] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    setState({ status: "loading" });
    stationFetch("/api/admin/setup", { credentials: "same-origin", signal: controller.signal })
      .then(async (response) => (response.status === 200 ? setupItemsFromAnswer(await response.json().catch(() => null)) : null))
      .then((items) => setState(items === null ? { status: "error" } : { status: "ready", items }))
      .catch(() => {
        if (!controller.signal.aborted) setState({ status: "error" });
      });
    return () => controller.abort();
  }, [round]);
  return { state, reload: useCallback(() => setRound((n) => n + 1), []) };
}
