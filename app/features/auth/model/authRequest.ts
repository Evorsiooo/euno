import type { UserRole } from "../../../../platform/contracts";

/**
 * What a sign-in, reset or setup request came back as. Only these five outcomes exist on purpose: the screens
 * show one plain sentence per outcome and never pass server wording through (ADR 0004, decision 6).
 */
export type AuthOutcome =
  | { readonly kind: "ok"; readonly role: UserRole | null }
  | { readonly kind: "refused" }
  | { readonly kind: "invalid" }
  | { readonly kind: "rate_limited" }
  | { readonly kind: "unavailable" };

export type AuthEndpoint = "/api/auth/sign-in" | "/api/auth/reset" | "/api/auth/setup";

/** Written as a full record so a new role in `UserRole` fails typecheck here until it is listed. */
const ROLE_NAMES: Record<UserRole, true> = { admin: true, dj: true, listener: true };
const ROLES: readonly string[] = Object.keys(ROLE_NAMES);

async function readBody(response: Response): Promise<unknown> {
  try {
    return await response.json();
  } catch {
    // An answer that is not JSON carries nothing the screen may show; the status alone decides.
    return null;
  }
}

function roleOf(body: unknown): UserRole | null {
  if (typeof body !== "object" || body === null || !("user" in body)) return null;
  const user = (body).user;
  if (typeof user !== "object" || user === null || !("role" in user)) return null;
  const role = (user).role;
  return typeof role === "string" && ROLES.includes(role) ? (role as UserRole) : null;
}

function errorCodeOf(body: unknown): string | null {
  if (typeof body !== "object" || body === null || !("error" in body)) return null;
  const error = (body).error;
  if (typeof error !== "object" || error === null || !("code" in error)) return null;
  const code = (error).code;
  return typeof code === "string" ? code : null;
}

/** Turns a finished answer into one of the five outcomes. Exported for tests. */
export async function outcomeOf(response: Response): Promise<AuthOutcome> {
  if (response.status === 429) return { kind: "rate_limited" };
  const body = await readBody(response);
  if (response.ok) return { kind: "ok", role: roleOf(body) };
  if (response.status === 400 && errorCodeOf(body) === "INVALID_INPUT") return { kind: "invalid" };
  if (response.status === 400 || response.status === 401) return { kind: "refused" };
  return { kind: "unavailable" };
}

/**
 * Sends one auth form. A request that is cancelled (the person left the screen) rejects with the abort error so the
 * caller can ignore it; any other failure of the network is "unavailable".
 */
export async function postAuth(endpoint: AuthEndpoint, body: Readonly<Record<string, string>>, signal: AbortSignal): Promise<AuthOutcome> {
  try {
    const response = await fetch(endpoint, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
      credentials: "same-origin",
      signal,
    });
    return await outcomeOf(response);
  } catch (error) {
    if (signal.aborted) throw error;
    return { kind: "unavailable" };
  }
}

/** The shell a role lands in after signing in (ux-spec 3.6). An unknown role lands on Public. */
export function homeFor(role: UserRole | null): string {
  if (role === "admin") return "/admin";
  if (role === "dj") return "/studio";
  return "/";
}
