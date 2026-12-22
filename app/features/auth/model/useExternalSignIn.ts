import { timedFetch } from "../../../entities/station/stationFetch";
import { useEffect, useState } from "react";
import { field } from "../../../entities/session/json";

/** The outside provider's name for the button, or null: none is set up, or the read failed. */
export function useExternalSignIn(): string | null {
  const [label, setLabel] = useState<string | null>(null);
  useEffect(() => {
    const controller = new AbortController();
    timedFetch("/api/auth/rules", { credentials: "same-origin", signal: controller.signal })
      .then((response) => (response.ok ? response.json() : null))
      .then((body: unknown) => {
        const found = field(body, "external", "label");
        setLabel(typeof found === "string" && found.length > 0 ? found : null);
      })
      .catch(() => undefined);
    return () => controller.abort();
  }, []);
  return label;
}

/** Kept in this tab while the person is at the provider, which only ever sends them back to the sign-in screen. */
const RETURN_KEY = "euno:return-to";

export function rememberReturn(path: string | null): void {
  try {
    if (path === null) window.sessionStorage.removeItem(RETURN_KEY);
    else window.sessionStorage.setItem(RETURN_KEY, path);
  } catch {
    // Storage blocked: they land on their role's home.
  }
}

/** The remembered screen, once. The caller checks that it is a screen of this app. */
export function takeReturn(): string | null {
  try {
    const path = window.sessionStorage.getItem(RETURN_KEY);
    window.sessionStorage.removeItem(RETURN_KEY);
    return path;
  } catch {
    return null;
  }
}
