import { field } from "../../../entities/session/json";
import type { UserRole } from "../../../entities/session/roles";
import { sessionFetch } from "../../../entities/session/sessionFetch";

export type UserRow = {
  readonly username: string;
  readonly role: UserRole;
  readonly createdAtUtcMs: number;
  readonly you: boolean;
  /** Their own picture, when they set one. */
  readonly pictureUrl?: string;
};

/** Role filter of the table: "all" or one role. */
export type RoleFilter = "all" | UserRole;

export type Reply = { readonly status: number; readonly body: unknown };

/** What a request to the users routes came back as. One sentence per outcome is chosen by the screen, never taken from the server. */
export type UserOutcome =
  | { readonly kind: "ok"; readonly body: unknown }
  | { readonly kind: "taken" }
  | { readonly kind: "invalid" }
  | { readonly kind: "last_admin" }
  | { readonly kind: "self" }
  | { readonly kind: "not_found" }
  | { readonly kind: "rate_limited" }
  | { readonly kind: "unavailable" };

/** Sends one request. Gives null when the network failed; a cancelled request rejects so the caller can ignore it. */
export async function send(method: "GET" | "POST", path: string, body: unknown, signal: AbortSignal): Promise<Reply | null> {
  try {
    const response = await sessionFetch(path, {
      method,
      headers: body === undefined ? {} : { "content-type": "application/json" },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      credentials: "same-origin",
      signal,
    });
    return { status: response.status, body: await response.json().catch(() => null) };
  } catch (error) {
    if (signal.aborted) throw error;
    return null;
  }
}

const CODES: Record<string, UserOutcome> = {
  CREATE_FAILED: { kind: "taken" },
  INVALID_INPUT: { kind: "invalid" },
  LAST_ADMIN: { kind: "last_admin" },
  SELF_CHANGE: { kind: "self" },
  NOT_FOUND: { kind: "not_found" },
};

/** Turns an answer into an outcome. Exported for tests. */
export function outcomeOf(reply: Reply | null): UserOutcome {
  if (reply === null) return { kind: "unavailable" };
  if (reply.status >= 200 && reply.status < 300) return { kind: "ok", body: reply.body };
  if (reply.status === 429) return { kind: "rate_limited" };
  const code = field(reply.body, "error", "code");
  return (typeof code === "string" ? CODES[code] : undefined) ?? { kind: "unavailable" };
}

function isRole(value: unknown): value is UserRole {
  return value === "admin" || value === "manager" || value === "dj" || value === "listener";
}

/** Reads one page of the list answer. Null when it does not have the expected shape. Exported for tests. */
export function pageFromAnswer(body: unknown): { readonly users: readonly UserRow[]; readonly next: string | null } | null {
  const users = field(body, "users");
  const next = field(body, "next");
  if (!Array.isArray(users) || (next !== null && typeof next !== "string")) return null;
  const rows: UserRow[] = [];
  for (const item of users as unknown[]) {
    const username = field(item, "username");
    const role = field(item, "role");
    const created = field(item, "createdAtUtcMs");
    if (typeof username !== "string" || !isRole(role) || typeof created !== "number") return null;
    const picture = field(item, "pictureUrl");
    rows.push({ username, role, createdAtUtcMs: created, you: field(item, "you") === true, ...(typeof picture === "string" ? { pictureUrl: picture } : {}) });
  }
  return { users: rows, next: next ?? null };
}

/** Reads the reset code answer: the code and when it expires. Null when it has another shape. */
export function resetCodeFromAnswer(body: unknown): { readonly code: string; readonly expiresAtUtcMs: number } | null {
  const code = field(body, "code");
  const expires = field(body, "expiresAtUtcMs");
  return typeof code === "string" && typeof expires === "number" ? { code, expiresAtUtcMs: expires } : null;
}

export function listPath(filter: RoleFilter, after: string | null): string {
  const query = new URLSearchParams();
  if (filter !== "all") query.set("role", filter);
  if (after !== null) query.set("after", after);
  const text = query.toString();
  return text === "" ? "/api/admin/users" : `/api/admin/users?${text}`;
}
