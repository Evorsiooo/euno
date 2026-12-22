import { timedFetch } from "../station/stationFetch";
import { useEffect, useState } from "react";
import { field } from "./json";

export type AccountRulesView = {
  readonly usernameMinLength: number;
  readonly usernameMaxLength: number;
  readonly passwordMinLength: number;
  readonly passwordMaxLength: number;
};

const KEYS = ["usernameMinLength", "usernameMaxLength", "passwordMinLength", "passwordMaxLength"] as const;

/** Reads the public rules answer. Null when any number is missing. Exported for tests. */
export function rulesFromAnswer(body: unknown): AccountRulesView | null {
  const [a, b, c, d] = KEYS.map((key) => field(body, "rules", key));
  return typeof a === "number" && typeof b === "number" && typeof c === "number" && typeof d === "number"
    ? { usernameMinLength: a, usernameMaxLength: b, passwordMinLength: c, passwordMaxLength: d }
    : null;
}

/** The length rules shown next to a form. Null until read, and stays null if the read fails (the form still works). */
export function useAccountRules(): AccountRulesView | null {
  const [rules, setRules] = useState<AccountRulesView | null>(null);
  useEffect(() => {
    const controller = new AbortController();
    timedFetch("/api/auth/rules", { credentials: "same-origin", signal: controller.signal })
      .then((response) => (response.ok ? response.json() : null))
      .then((body: unknown) => setRules(rulesFromAnswer(body)))
      .catch(() => undefined);
    return () => controller.abort();
  }, []);
  return rules;
}
