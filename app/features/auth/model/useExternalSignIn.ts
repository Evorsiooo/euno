import { useEffect, useState } from "react";
import { field } from "../../../entities/session/json";

/** The outside provider's name for the button, or null: none is set up, or the read failed. */
export function useExternalSignIn(): string | null {
  const [label, setLabel] = useState<string | null>(null);
  useEffect(() => {
    const controller = new AbortController();
    fetch("/api/auth/rules", { credentials: "same-origin", signal: controller.signal })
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
