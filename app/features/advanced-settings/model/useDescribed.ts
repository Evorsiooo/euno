import { useCallback, useEffect, useState } from "react";
import { send } from "../../../entities/http/send";
import { field } from "../../../entities/session/json";
import { parseFields, type Field } from "./fields";

export type Described = { readonly key: string; readonly fields: readonly Field[]; readonly defaults: unknown };
export type DescribedLoad = { readonly status: "loading" } | { readonly status: "error" } | { readonly status: "ready"; readonly value: readonly Described[] };

function parse(body: unknown): readonly Described[] | null {
  const groups = field(body, "groups");
  if (!Array.isArray(groups)) return null;
  return groups.flatMap((group: unknown) => {
    const key = field(group, "key");
    return typeof key === "string" ? [{ key, fields: parseFields(field(group, "fields")), defaults: field(group, "defaults") }] : [];
  });
}

/** Reads what every setting group holds. */
export function useDescribed(): { readonly load: DescribedLoad; readonly reload: () => void } {
  const [load, setLoad] = useState<DescribedLoad>({ status: "loading" });
  const [round, setRound] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    setLoad({ status: "loading" });
    send("GET", "/api/admin/settings-form", undefined, controller.signal)
      .then((reply) => {
        const value = reply?.status === 200 ? parse(reply.body) : null;
        setLoad(value === null ? { status: "error" } : { status: "ready", value });
      })
      .catch(() => undefined);
    return () => controller.abort();
  }, [round]);
  return { load, reload: useCallback(() => setRound((n) => n + 1), []) };
}
