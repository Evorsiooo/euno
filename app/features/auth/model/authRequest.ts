import { withBotCheck, type BotCheckHeaders } from "../../../entities/bot-check/botCheck";
import { field } from "../../../entities/session/json";
import { requestLimit } from "../../../entities/session/requestLimit";
import type { UserRole } from "../../../entities/session/roles";

/**
 * What a sign-in, reset or setup request came back as. Only these five outcomes exist on purpose: the screens
 * show one plain sentence per outcome and never pass server wording through (ADR 0004, decision 6).
 */
export type AuthOutcome =
  | { readonly kind: "ok"; readonly role: UserRole | null }
  | { readonly kind: "refused" }
  | { readonly kind: "invalid" }
  | { readonly kind: "rate_limited" }
  /** `ref`: the number the server's log knows this failure by, when it gave one. */
  | { readonly kind: "unavailable"; readonly ref?: string };

export type AuthEndpoint = "/api/auth/sign-in" | "/api/auth/reset" | "/api/auth/setup" | "/api/auth/sso";

/** Written as a full record so a new role in `UserRole` fails typecheck here until it is listed. */
const ROLE_NAMES: Record<UserRole, true> = { admin: true, manager: true, dj: true, listener: true };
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
  const role = field(body, "user", "role");
  return typeof role === "string" && ROLES.includes(role) ? (role as UserRole) : null;
}

function errorCodeOf(body: unknown): string | null {
  const code = field(body, "error", "code");
  return typeof code === "string" ? code : null;
}

/** Turns a finished answer into one of the five outcomes. Exported for tests. */
export async function outcomeOf(response: Response): Promise<AuthOutcome> {
  if (response.status === 429) return { kind: "rate_limited" };
  const body = await readBody(response);
  if (response.ok) return { kind: "ok", role: roleOf(body) };
  if (response.status === 400 && errorCodeOf(body) === "INVALID_INPUT") return { kind: "invalid" };
  if (response.status === 400 || response.status === 401) return { kind: "refused" };
  const ref = response.headers.get("x-request-id");
  return ref !== null && /^[0-9a-f]{8}$/.test(ref) ? { kind: "unavailable", ref } : { kind: "unavailable" };
}

/**
 * Sends one auth form. A request that is cancelled (the person left the screen) rejects with the abort error so the
 * caller can ignore it; any other failure of the network is "unavailable".
 */
export async function postAuth(endpoint: AuthEndpoint, body: Readonly<Record<string, string>>, signal: AbortSignal, timeoutSeconds?: number): Promise<AuthOutcome> {
  const send = async (extra: BotCheckHeaders): Promise<Response> => {
    // The station's own time limit (a public setting). A request that runs past it is "unavailable", like a lost connection.
    const limit = requestLimit(signal, timeoutSeconds);
    try {
      return await fetch(endpoint, {
        method: "POST",
        headers: { "content-type": "application/json", ...extra },
        body: JSON.stringify(body),
        credentials: "same-origin",
        signal: limit.signal,
      });
    } finally {
      limit.done();
    }
  };
  try {
    return await outcomeOf(await withBotCheck(send, signal));
  } catch (error) {
    if (signal.aborted) throw error;
    return { kind: "unavailable" };
  }
}
