import type { AuditAction } from "../../../../platform/contracts";
import { field } from "../../../entities/session/json";

/** Every kind of entry the server writes. A kind the screen does not know still shows, with a general sentence. */
export type AuditRow = {
  readonly atUtcMs: number;
  readonly actor: string;
  readonly byAi: boolean;
  readonly action: string;
  readonly target: string | null;
};

export type AuditFilter = {
  /** A calendar day, "YYYY-MM-DD", in the person's own time zone. Empty means no limit. */
  readonly fromDay: string;
  readonly toDay: string;
  /** An exact name. Empty means everyone. */
  readonly person: string;
};

export const NO_FILTER: AuditFilter = { fromDay: "", toDay: "", person: "" };

/** The filter the screen's address asks for. */
export function readFilter(search: string): AuditFilter {
  const query = new URLSearchParams(search);
  return { fromDay: query.get("from") ?? "", toDay: query.get("to") ?? "", person: query.get("person") ?? "" };
}

/** The picture's kind, from a target written as "kind:id". */
const pictureOf = (target: string | null): string => PICTURES[target?.split(":")[0] ?? ""] ?? "a picture";

const PICTURES: Readonly<Record<string, string>> = {
  station_logo: "the station logo",
  avatar: "a profile picture",
  show: "a show's artwork",
  track_cover: "a track's cover art",
};

const SENTENCES: Readonly<Record<AuditAction, (target: string | null) => string>> = {
  "account.create": (t) => `Created the account ${t ?? ""}`.trim(),
  "account.role_change": (t) => `Changed the role of ${t ?? "an account"}`,
  "account.delete": (t) => `Deleted the account ${t ?? ""}`.trim(),
  "account.reset_code_issued": (t) => `Made a reset code for ${t ?? "an account"}`,
  "account.password_changed": () => "Changed their own password",
  "account.name_changed": () => "Changed their own name",
  "settings.save": (t) => `Saved the ${t ?? ""} settings`.replace("  ", " "),
  "usage.save": () => "Saved the usage limits",
  "usage.preset_kept": (t) => `Kept the limits despite the ${t ?? ""} change`.replace("  ", " "),
  "usage.preset_applied": (t) => `Applied the ${t ?? ""} limits preset`.replace("  ", " "),
  "cleanup.save": () => "Saved the cleanup settings",
  "library.track_edit": () => "Edited a track",
  "library.track_takedown": () => "Took a track off the air",
  "library.track_restore": () => "Put a track back on the air",
  "legal.claim_save": () => "Saved a copyright complaint",
  "playlist.save": (t) => `Saved the playlist ${t ?? ""}`.trim(),
  "playlist.delete": () => "Deleted a playlist",
  "replay.edit": () => "Changed a replay",
  "replay.delete": () => "Deleted a replay",
  "playlist.tracks_change": () => "Changed the tracks of a playlist",
  "studio.cohost_invite": (t) => `Invited ${t ?? ""} to co-host`.trim(),
  "ingest.key_create": (t) => `Made the upload key ${t ?? ""}`.trim(),
  "ingest.key_delete": () => "Removed an upload key",
  "ingest.upload_finish": (t) => `Added music with the upload key ${t ?? ""}`.trim(),
  "ingest.playlist_save": (t) => `Made a playlist with the upload key ${t ?? ""}`.trim(),
  "ingest.playlist_tracks": (t) => `Added songs to a playlist with the upload key ${t ?? ""}`.trim(),
  "library.upload_finish": (t) => `Finished uploading ${t ?? "some"} ${t === "1" ? "file" : "files"}`,
  "schedule.show_save": () => "Saved a show",
  "schedule.show_delete": () => "Removed a show",
  "backups.storage": () => "Changed the backup storage",
  "backups.start": () => "Started a backup",
  "backups.restore": () => "Restored a backup",
  "backups.cancel": () => "Stopped a backup",
  "storage.add": (t) => `Added storage ${t ?? ""}`.trim(),
  "storage.change": () => "Changed a storage",
  "storage.remove": () => "Removed a storage",
  "install.update": (t) => `Started an update ${t ?? ""}`.trim(),
  "install.module": (t) => `Started adding a module ${t ?? ""}`.trim(),
  "connection.save": (t) => `Changed an outside service ${t ?? ""}`.trim(),
  "connection.remove": (t) => `Removed an outside service ${t ?? ""}`.trim(),
  "library.track_delete": (t) => `Moved ${t ?? "some"} ${t === "1" ? "track" : "tracks"} to the trash`,
  "trash.restore": (t) => `Restored ${t ?? "some"} ${t === "1" ? "track" : "tracks"} from the trash`,
  "trash.delete": (t) => `Deleted ${t ?? "some"} ${t === "1" ? "track" : "tracks"} for good`,
  "trash.empty": () => "Emptied the song trash",
  "picture.set": (t) => `Changed ${pictureOf(t)}`,
  "picture.remove": (t) => `Removed ${pictureOf(t)}`,
  "ai.app_connected": (t) => `Allowed an AI app: ${t ?? ""}`.trim(),
  "ai.app_disconnected": (t) => `Disconnected the AI app ${t ?? ""}`.trim(),
  "ai.song_queued": () => "Put a song on air",
  "ai.queue_changed": () => "Changed what plays next",
  "module.change": (t) => `Changed ${t ?? "a module"}`,
};

/** One plain sentence for an entry. Unknown kinds get a general one, never the raw code. */
export function sentenceOf(row: Pick<AuditRow, "action" | "target">): string {
  const known: Readonly<Record<string, (target: string | null) => string>> = SENTENCES;
  return (known[row.action] ?? (() => "Changed something"))(row.target);
}

/** Start of a local calendar day in UTC milliseconds, or null when the text is not a day. */
function dayStart(text: string, plusDays: number): number | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(text);
  if (match === null) return null;
  const [year, month, day] = [Number(match[1]), Number(match[2]), Number(match[3])];
  const date = new Date(year, month - 1, day + plusDays);
  date.setFullYear(year, month - 1, day + plusDays);
  // A day that rolled over (31 February) or lies before 1970 (the server takes no negative time) is not a day.
  const real = new Date(year, month - 1, day);
  real.setFullYear(year, month - 1, day);
  const valid = real.getFullYear() === year && real.getMonth() === month - 1 && real.getDate() === day && year >= 1971;
  return valid ? date.getTime() : null;
}

/** The request address for a filter and a continue marker. The end day is included, so the server gets the start of the next day. */
export function auditPath(filter: AuditFilter, before: string | null): string {
  const query = new URLSearchParams();
  const from = dayStart(filter.fromDay, 0);
  const to = dayStart(filter.toDay, 1);
  if (from !== null) query.set("from", String(from));
  if (to !== null) query.set("to", String(to));
  if (filter.person.trim() !== "") query.set("actor", filter.person.trim().toLowerCase());
  if (before !== null) query.set("before", before);
  const text = query.toString();
  return text === "" ? "/api/admin/audit" : `/api/admin/audit?${text}`;
}

/** True when the end day comes before the start day, which can never match anything. */
export function rangeIsBackwards(filter: AuditFilter): boolean {
  const from = dayStart(filter.fromDay, 0);
  const to = dayStart(filter.toDay, 0);
  return from !== null && to !== null && to < from;
}

/** Reads one page. Null when the answer does not have the expected shape. Exported for tests. */
export function auditPageFromAnswer(body: unknown): { readonly rows: readonly AuditRow[]; readonly next: string | null } | null {
  const entries = field(body, "entries");
  const next = field(body, "next");
  if (!Array.isArray(entries) || (next !== null && typeof next !== "string")) return null;
  const rows: AuditRow[] = [];
  for (const item of entries as unknown[]) {
    const at = field(item, "atUtcMs");
    const actor = field(item, "actor");
    const kind = field(item, "actorKind");
    const action = field(item, "action");
    const target = field(item, "target");
    if (typeof at !== "number" || typeof actor !== "string" || typeof action !== "string") return null;
    if (target !== null && typeof target !== "string") return null;
    rows.push({ atUtcMs: at, actor, byAi: kind === "ai", action, target });
  }
  return { rows, next: next ?? null };
}
