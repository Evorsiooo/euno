import { hasSignedInHint, sessionEnded } from "./hint";
import { timedFetch } from "./timedFetch";

let checking: Promise<void> | null = null;

/** Asks once whether the session really is over, so one odd refusal never covers a screen with the prompt. */
function confirmEnded(): void {
  if (checking !== null || !hasSignedInHint()) return;
  checking = timedFetch("/api/auth/session", { credentials: "same-origin" })
    .then((response) => {
      if (response.status === 401) sessionEnded.report();
    })
    .catch(() => undefined)
    .finally(() => {
      checking = null;
    });
}

/**
 * `fetch` for every request that needs a sign-in. A 401 is checked against the session read, and if the session is over
 * the screens say so in one place instead of each showing "could not load". The answer is passed on unchanged.
 */
export async function sessionFetch(input: string, init?: RequestInit, seconds?: number): Promise<Response> {
  const response = await timedFetch(input, init, seconds);
  if (response.status === 401) confirmEnded();
  return response;
}
