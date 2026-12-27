import { field } from "../../../entities/session/json";

export type Release = { readonly version: string; readonly name: string; readonly notes: string; readonly url: string };

export type UpdatesStatus = {
  readonly current: string;
  /** "off": the check is switched off. "unknown": it could not be made. "ok": it was made. */
  readonly status: "off" | "unknown" | "ok";
  /** Set only when a newer release exists. */
  readonly update: Release | null;
  readonly guideUrl: string | null;
};

/** Only `https` addresses become links. */
export function safeLink(value: unknown): string | null {
  if (typeof value !== "string") return null;
  try {
    return new URL(value).protocol === "https:" ? value : null;
  } catch {
    return null;
  }
}

function releaseFrom(value: unknown): Release | null {
  const version = field(value, "version");
  const name = field(value, "name");
  const notes = field(value, "notes");
  const url = safeLink(field(value, "url"));
  if (typeof version !== "string" || typeof name !== "string" || typeof notes !== "string" || url === null) return null;
  return { version, name, notes, url };
}

/** Reads the answer of `GET /api/admin/updates`. Null when it does not have the expected shape. */
export function updatesFromAnswer(answer: unknown): UpdatesStatus | null {
  const current = field(answer, "current");
  const status = field(answer, "status");
  if (typeof current !== "string" || (status !== "off" && status !== "unknown" && status !== "ok")) return null;
  return { current, status, update: releaseFrom(field(answer, "update")), guideUrl: safeLink(field(answer, "guideUrl")) };
}

/** The `updates` settings group as the server sent it, so a save sends the other fields back unchanged. */
export type UpdatesGroup = { readonly raw: Readonly<Record<string, unknown>>; readonly checkEnabled: boolean; readonly repository: string };

export function updatesGroupFromSettings(settings: unknown): UpdatesGroup | null {
  const checkEnabled = field(settings, "checkEnabled");
  const repository = field(settings, "repository");
  return typeof checkEnabled === "boolean" ? { raw: settings as Record<string, unknown>, checkEnabled, repository: typeof repository === "string" ? repository : "" } : null;
}
