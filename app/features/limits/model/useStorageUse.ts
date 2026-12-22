import { useEffect, useState } from "react";
import { send } from "../../../entities/http/send";
import { parseTargets, type Target } from "../../../entities/storage/targets";

export type StorageUse = { readonly status: "loading" } | { readonly status: "error" } | { readonly status: "ready"; readonly targets: readonly Target[] };

/** How full each storage is, for reading only (the cap is changed on the Storage page). */
export function useStorageUse() {
  const [use, setUse] = useState<StorageUse>({ status: "loading" });
  const [round, setRound] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    setUse({ status: "loading" });
    send("GET", "/api/admin/storage", undefined, controller.signal)
      .then((reply) => {
        const targets = reply?.status === 200 ? parseTargets(reply.body) : null;
        setUse(targets === null ? { status: "error" } : { status: "ready", targets });
      })
      .catch(() => undefined);
    return () => controller.abort();
  }, [round]);
  return { use, reload: () => setRound((n) => n + 1) };
}
