import { timedFetch } from "../../../entities/session/timedFetch";
import { useEffect, useSyncExternalStore } from "react";
import { field } from "../../../entities/session/json";
import { forgetSignedIn, hasSignedInHint, rememberSignedIn, sessionEnded, signingOut } from "../../../entities/session/hint";
import type { UserRole } from "../../../entities/session/roles";

/** Who is signed in, as far as this page knows. One store, so every place that shows it agrees. */
export type SessionState =
  | { readonly status: "unknown" }
  | { readonly status: "signed-out" }
  | { readonly status: "signed-in"; readonly username: string | null; readonly role: UserRole; readonly id?: string; readonly pictureUrl?: string | null }
  | { readonly status: "unavailable" };

const ROLES: Record<UserRole, true> = { admin: true, manager: true, dj: true, listener: true };

let state: SessionState = { status: "unknown" };
let inFlight: Promise<void> | null = null;
/** Grows on every sign-out. A read that started before a sign-out must not put the person back in. */
let generation = 0;
const listeners = new Set<() => void>();

function set(next: SessionState): void {
  state = next;
  for (const listener of listeners) listener();
}

/** Turns the session answer into a state. Exported for tests. */
export function stateFromAnswer(status: number, body: unknown): SessionState {
  if (status === 401) return { status: "signed-out" };
  const role = field(body, "user", "role");
  const username = field(body, "user", "username");
  if (status !== 200 || typeof role !== "string" || !(role in ROLES)) return { status: "unavailable" };
  const id = field(body, "user", "id");
  const pictureUrl = field(body, "user", "pictureUrl");
  return {
    status: "signed-in",
    role: role as UserRole,
    username: typeof username === "string" ? username : null,
    ...(typeof id === "string" ? { id } : {}),
    ...(typeof pictureUrl === "string" ? { pictureUrl } : {}),
  };
}

async function load(): Promise<void> {
  const startedIn = generation;
  let next: SessionState;
  try {
    const response = await timedFetch("/api/auth/session", { credentials: "same-origin" });
    const body: unknown = await response.json().catch(() => null);
    next = stateFromAnswer(response.status, body);
  } catch {
    next = { status: "unavailable" };
  }
  if (startedIn !== generation) return;
  if (next.status === "signed-in") rememberSignedIn(next.role);
  if (next.status === "signed-out") {
    sessionEnded.report();
    forgetSignedIn();
  }
  set(next);
}

/** Reads the session unless a read is already running. Safe to call from every place that mounts. */
export function refreshSession(): Promise<void> {
  inFlight ??= load().finally(() => {
    inFlight = null;
  });
  return inFlight;
}

/** Who the server says is signed in now, whatever this page last heard. */
export function askSession(): Promise<SessionState> {
  return refreshSession().then(() => state);
}

/** Ends the session on the server and forgets it here. The page is signed out even if the request fails to arrive. */
export async function signOut(): Promise<void> {
  generation += 1;
  // First: what listens may still tell the server while the cookie holds.
  signingOut.report();
  forgetSignedIn();
  sessionEnded.dismiss();
  set({ status: "signed-out" });
  try {
    await timedFetch("/api/auth/sign-out", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: "{}",
      credentials: "same-origin",
    });
  } catch {
    // The network failed: the cookie may remain. The person is shown signed out; the next read tells the truth.
  }
}

function subscribe(onChange: () => void): () => void {
  listeners.add(onChange);
  return () => listeners.delete(onChange);
}

/**
 * The session. When a place that needs it mounts and the person is not known to be signed in, the state goes back to
 * "unknown" (so a stale "signed out" is never shown after signing in) and the server is asked once.
 * `onlyIfHinted` is for the Public pages: with no hint they stay "signed-out" and ask nothing.
 */
export function useSession(options: { readonly onlyIfHinted?: boolean } = {}): SessionState {
  const current = useSyncExternalStore(subscribe, () => state, () => state);
  const onlyIfHinted = options.onlyIfHinted === true;
  useEffect(() => {
    if (state.status === "signed-in") return;
    if (onlyIfHinted && !hasSignedInHint()) {
      if (state.status !== "signed-out") set({ status: "signed-out" });
      return;
    }
    if (state.status !== "unknown") set({ status: "unknown" });
    void refreshSession();
  }, [onlyIfHinted]);
  return current;
}

/** Test hooks. */
export function getSessionForTests(): SessionState {
  return state;
}
export function resetSessionForTests(): void {
  state = { status: "unknown" };
  inFlight = null;
  generation = 0;
}
