import { useEffect, useState } from "react";
import { updatesFromAnswer, type UpdatesStatus } from "./updates";
import { stationFetch } from "../../../entities/station/stationFetch";

export type StatusLoad = { readonly status: "loading" } | { readonly status: "error" } | { readonly status: "ready"; readonly value: UpdatesStatus };

/** Asks the server whether a newer release is out. Read again whenever `round` changes. */
export function useUpdates(round = 0): StatusLoad {
  const [load, setLoad] = useState<StatusLoad>({ status: "loading" });
  useEffect(() => {
    const controller = new AbortController();
    setLoad({ status: "loading" });
    stationFetch("/api/admin/updates", { credentials: "same-origin", signal: controller.signal })
      .then(async (response) => (response.status === 200 ? updatesFromAnswer(await response.json().catch(() => null)) : null))
      .then((value) => setLoad(value === null ? { status: "error" } : { status: "ready", value }))
      .catch(() => {
        if (!controller.signal.aborted) setLoad({ status: "error" });
      });
    return () => controller.abort();
  }, [round]);
  return load;
}
