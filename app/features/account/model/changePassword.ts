import { field } from "../../../entities/session/json";
import { useCallback, useEffect, useRef, useState } from "react";

export type ChangePasswordOutcome = "done" | "refused" | "invalid" | "rate_limited" | "unavailable";

/** Maps a finished answer to an outcome. Exported for tests. */
export async function changePasswordOutcome(response: Response): Promise<ChangePasswordOutcome> {
  if (response.ok) return "done";
  if (response.status === 429) return "rate_limited";
  if (response.status === 401) return "refused";
  const body: unknown = await response.json().catch(() => null);
  const code = field(body, "error", "code");
  if (response.status === 400 && code === "INVALID_INPUT") return "invalid";
  return response.status === 400 ? "refused" : "unavailable";
}

export function changePasswordMessage(outcome: Exclude<ChangePasswordOutcome, "done">, minLength: number | null): string {
  switch (outcome) {
    case "refused":
      return "Could not change the password. Check your details and try again.";
    case "invalid":
      return minLength === null ? "Check the new password. It may be too short." : `The new password needs at least ${minLength} characters.`;
    case "rate_limited":
      return "Too many tries. Wait a moment and try again.";
    case "unavailable":
      return "Something went wrong. Try again in a moment.";
  }
}

/** The length rules shown next to the form. Null until read, and stays null if the read fails (the form still works). */
export function useAccountRules(): { readonly passwordMinLength: number } | null {
  const [rules, setRules] = useState<{ readonly passwordMinLength: number } | null>(null);
  useEffect(() => {
    const controller = new AbortController();
    fetch("/api/auth/rules", { credentials: "same-origin", signal: controller.signal })
      .then((response) => (response.ok ? response.json() : null))
      .then((body: unknown) => {
        const min = field(body, "rules", "passwordMinLength");
        if (typeof min === "number") setRules({ passwordMinLength: min });
      })
      .catch(() => undefined);
    return () => controller.abort();
  }, []);
  return rules;
}

/** The change-password request: a second press while one runs does nothing, and closing the form cancels it. */
export function useChangePassword(): {
  readonly pending: boolean;
  readonly outcome: ChangePasswordOutcome | null;
  readonly submit: (currentPassword: string, newPassword: string) => void;
} {
  const [pending, setPending] = useState(false);
  const [outcome, setOutcome] = useState<ChangePasswordOutcome | null>(null);
  const running = useRef<AbortController | null>(null);
  useEffect(() => () => running.current?.abort(), []);

  const submit = useCallback((currentPassword: string, newPassword: string) => {
    if (running.current !== null) return;
    const controller = new AbortController();
    running.current = controller;
    setPending(true);
    setOutcome(null);
    fetch("/api/auth/change-password", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ currentPassword, newPassword }),
      credentials: "same-origin",
      signal: controller.signal,
    })
      .then(changePasswordOutcome)
      .catch((): ChangePasswordOutcome => "unavailable")
      .then((result) => {
        if (controller.signal.aborted) return;
        running.current = null;
        setPending(false);
        setOutcome(result);
      })
      .catch(() => undefined);
  }, []);

  return { pending, outcome, submit };
}
