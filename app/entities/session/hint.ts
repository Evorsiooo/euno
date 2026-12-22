import type { UserRole } from "./roles";

/**
 * A hint that this browser had a signed-in session. The Public pages use it to skip asking the server who is signed in
 * on every listener's page load (a free-tier rule: no extra per-listener calls). It holds no secret and decides nothing:
 * the server checks every request. Storage can be blocked (some in-app browsers); then the hint is simply never there.
 */
const HINT_KEY = "euno:signed-in";

export function hasSignedInHint(): boolean {
  try {
    return window.localStorage.getItem(HINT_KEY) === "1";
  } catch {
    return false;
  }
}

/** Set when a signed-in browser is told it no longer is (not when the person signs out themselves). */
let ended = false;
const listeners = new Set<() => void>();

function setEnded(next: boolean): void {
  if (ended === next) return;
  ended = next;
  for (const listener of listeners) listener();
}

export const sessionEnded = {
  get: (): boolean => ended,
  subscribe: (onChange: () => void): (() => void) => {
    listeners.add(onChange);
    return () => listeners.delete(onChange);
  },
  /** The server no longer accepts this browser. Only news to someone who was signed in. */
  report: (): void => {
    if (hasSignedInHint()) setEnded(true);
  },
  dismiss: (): void => setEnded(false),
};

/** Set beside the hint when the account is a listener's, so their pages do not load what only DJs and admins use. */
const LISTENER_KEY = "euno:listener";

/** Signed in before, and not known to be a listener. Without a known role the answer is yes. */
export function mayUseStudio(): boolean {
  try {
    return hasSignedInHint() && window.localStorage.getItem(LISTENER_KEY) !== "1";
  } catch {
    return false;
  }
}

export function rememberSignedIn(role?: UserRole): void {
  setEnded(false);
  try {
    window.localStorage.setItem(HINT_KEY, "1");
    if (role === "listener") window.localStorage.setItem(LISTENER_KEY, "1");
    else window.localStorage.removeItem(LISTENER_KEY);
  } catch {
    // Storage blocked: nothing to remember.
  }
}

/** Call after `sessionEnded.report()` when the server ended the session, so the news is not lost with the hint. */
export function forgetSignedIn(): void {
  try {
    window.localStorage.removeItem(HINT_KEY);
    window.localStorage.removeItem(LISTENER_KEY);
  } catch {
    // Storage blocked: nothing to clear.
  }
}

const signOutListeners = new Set<() => void>();

/** The person pressed sign out in this tab: whatever is sending their microphone stops. */
export const signingOut = {
  subscribe: (onSignOut: () => void): (() => void) => {
    signOutListeners.add(onSignOut);
    return () => signOutListeners.delete(onSignOut);
  },
  report: (): void => {
    for (const listener of [...signOutListeners]) listener();
  },
};
