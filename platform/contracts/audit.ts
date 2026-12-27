/**
 * The admin audit log (ux-spec 6.10): who did what to the station's settings and accounts, and when.
 * It records the action and its target only, never a value, so a secret cannot end up in it.
 */

/** Every kind of entry. The screen turns each into a sentence; a new kind needs a line there. */
export type AuditAction =
  | "account.create"
  | "account.role_change"
  | "account.delete"
  | "account.reset_code_issued"
  | "account.password_changed"
  | "account.name_changed"
  | "settings.save"
  | "usage.save"
  | "usage.preset_applied"
  | "usage.preset_kept"
  | "cleanup.save"
  | "library.track_edit"
  | "library.track_delete"
  | "library.track_takedown"
  | "library.track_restore"
  | "trash.restore"
  | "trash.delete"
  | "trash.empty"
  | "backups.storage"
  | "backups.start"
  | "backups.restore"
  | "backups.cancel"
  | "legal.claim_save"
  | "storage.add"
  | "storage.change"
  | "storage.remove"
  | "connection.save"
  | "connection.remove"
  | "install.update"
  | "install.module"
  | "playlist.save"
  | "playlist.delete"
  | "replay.edit"
  | "replay.delete"
  | "playlist.tracks_change"
  | "library.upload_finish"
  | "studio.cohost_invite"
  | "ingest.key_create"
  | "ingest.key_delete"
  /** Done with an upload key, recorded under the account that made it. */
  | "ingest.upload_finish"
  | "ingest.playlist_save"
  | "ingest.playlist_tracks"
  | "schedule.show_save"
  | "schedule.show_delete"
  | "picture.set"
  | "picture.remove"
  /** Somebody let an AI app act in their name, took that back, or an app put a song on air. */
  | "ai.app_connected"
  | "ai.app_disconnected"
  | "ai.song_queued"
  | "ai.queue_changed"
  /** An admin change made through an optional module; the target says which and what. */
  | "module.change";

/** `ai` is for entries made through an AI tool (the Phase 5 MCP module); nothing writes it before that. */
export type AuditActorKind = "user" | "ai";

export interface NewAuditEntry {
  readonly atUtcMs: number;
  /** The account that acted, or null when it has no local account (signed in from another site). */
  readonly actorId: string | null;
  /** The name at the time, kept so the entry still reads right after the account is deleted. */
  readonly actorName: string;
  readonly actorKind: AuditActorKind;
  readonly action: AuditAction;
  /** What it was done to: a username, a settings group name, a usage preset id. Never a value or a secret. */
  readonly target: string | null;
}

export interface AuditEntry extends NewAuditEntry {
  readonly id: number;
}

export interface AuditQuery {
  readonly fromUtcMs?: number;
  readonly toUtcMs?: number;
  readonly actorName?: string;
  /** Continue after this entry (the `next` of the previous page). */
  readonly before?: { readonly atUtcMs: number; readonly id: number };
  readonly limit: number;
}

export interface AuditLog {
  /** Adds one entry and removes entries older than `retainAfterUtcMs` in the same call. */
  record(entry: NewAuditEntry, retainAfterUtcMs: number): Promise<void>;
  /** Newest first. */
  list(query: AuditQuery): Promise<readonly AuditEntry[]>;
}
