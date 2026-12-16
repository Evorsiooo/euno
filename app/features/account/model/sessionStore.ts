import { useEffect, useSyncExternalStore } from "react";
import { field } from "../../../entities/session/json";
import type { UserRole } from "../../../entities/session/roles";

/** Who is signed in, as far as this page knows. One store, so every place that shows it agrees. */
export type SessionState =
  | { readonly status: "unknown" }
  | { readonly status: "signed-out" }
  | { readonly status: "signed-in"; readonly username: string | null; readonly role: UserRole }
  | { readonly status: "unavailable" };

const ROLES: Record<UserRole, true> = { admin: true, dj: true, listener: true };

let state: SessionState = { status: "unknown" };
let inFlight: Promise<void> | null = null;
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
  return { status: "signed-in", role: role as UserRole, username: typeof username === "string" ? username : null };
}

async function load(): Promise<void> {
  try {
    const response = await fetch("/api/auth/session", { credentials: "same-origin" });
    const body: unknown = await response.json().catch(() => null);
    set(stateFromAnswer(response.status, body));
  } catch {
    set({ status: "unavailable" });
  }
}

/** Reads the session unless a read is already running. Safe to call from every place that mounts. */
export function refreshSession(): Promise<void> {
  inFlight ??= load().finally(() => {
    inFlight = null;
  });
  return inFlight;
}

/** Ends the session on the server and forgets it here. The page is signed out even if the request fails to arrive. */
export async function signOut(): Promise<void> {
  try {
    await fetch("/api/auth/sign-out", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: "{}",
      credentials: "same-origin",
    });
  } catch {
    // The network failed: the cookie may remain. The person is shown signed out; the next read tells the truth.
  }
  set({ status: "signed-out" });
}

function subscribe(onChange: () => void): () => void {
  listeners.add(onChange);
  return () => listeners.delete(onChange);
}

/** The session, read once when something that needs it mounts and not signed in yet. */
export function useSession(): SessionState {
  const current = useSyncExternalStore(subscribe, () => state, () => state);
  useEffect(() => {
    if (state.status !== "signed-in") void refreshSession();
  }, []);
  return current;
}

/** Test hook: puts the store back to its first state. */
export function resetSessionForTests(): void {
  state = { status: "unknown" };
  inFlight = null;
}
