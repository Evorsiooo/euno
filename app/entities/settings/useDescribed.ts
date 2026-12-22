import { useCallback, useEffect, useState } from "react";
import { send } from "../http/send";
import { field } from "../session/json";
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

export type GroupRules = {
  /** The allowed range of a number setting, undefined until known. */
  readonly range: (name: string) => { readonly min?: number; readonly max?: number } | undefined;
  /** The values the app ships with, undefined until known. */
  readonly defaults: unknown;
};

/** The ranges and shipped values of one group, for a settings page that draws its own form. */
export function useGroupRules(key: string): GroupRules {
  const { load } = useDescribed();
  const group = load.status === "ready" ? load.value.find((candidate) => candidate.key === key) : undefined;
  return { range: (name) => group?.fields.find((f) => f.name === name), defaults: group?.defaults };
}
