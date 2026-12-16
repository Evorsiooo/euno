import { field } from "../../../entities/session/json";

/** The Station page's values as the form holds them: all text, so a half-typed number is not lost. */
export type StationForm = { readonly name: string; readonly tagline: string; readonly timeZone: string; readonly timeoutSeconds: string };

/** Reads the admin read of the `station` group. Null when it does not have the expected shape. Exported for tests. */
export function formFromAnswer(body: unknown): StationForm | null {
  const name = field(body, "settings", "name");
  const tagline = field(body, "settings", "tagline");
  const timeZone = field(body, "settings", "timeZone");
  const timeout = field(body, "settings", "requestTimeoutSeconds");
  if (typeof name !== "string" || typeof tagline !== "string" || typeof timeZone !== "string" || typeof timeout !== "number") return null;
  return { name, tagline, timeZone, timeoutSeconds: String(timeout) };
}

/** The request body for a save, or null when the time limit is not a whole number (the server checks the rest). */
export function bodyFromForm(form: StationForm): { name: string; tagline: string; timeZone: string; requestTimeoutSeconds: number } | null {
  const timeout = form.timeoutSeconds.trim() === "" ? Number.NaN : Number(form.timeoutSeconds);
  if (!Number.isInteger(timeout)) return null;
  return { name: form.name, tagline: form.tagline, timeZone: form.timeZone, requestTimeoutSeconds: timeout };
}
