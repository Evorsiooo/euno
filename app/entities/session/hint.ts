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

export function rememberSignedIn(): void {
  try {
    window.localStorage.setItem(HINT_KEY, "1");
  } catch {
    // Storage blocked: nothing to remember.
  }
}

export function forgetSignedIn(): void {
  try {
    window.localStorage.removeItem(HINT_KEY);
  } catch {
    // Storage blocked: nothing to clear.
  }
}
