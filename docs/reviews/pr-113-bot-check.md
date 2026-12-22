# Review: PR 113 (bot check)

## Re-check at `a04871e`: PASS

Both blocks are fixed.

- The doc now says to remove both keys.
- A listener is checked only when a join would be handed out (same rule the join uses; test). With no show, no voice or listeners paused there is no check. Code and tests.
- Small note: while the check is on and a show is live, a request with no answer now reads the show from the database before it is refused, with no rate limit on it.
- Typecheck, lint, DB bundle check pass. 1290 unit tests pass (1 skipped). Bot check, sign-in and player browser tests pass in Chromium (33). Merges cleanly with main.
- CI: unit, lint, build pass. E2E Chromium and WebKit still running. Merge only once they are green.
- The "Bot check" roadmap box can be ticked. UNKNOWN until a real run: real keys, live voice with a provider.

## First review (history)


Head `be78dfb`. Independent, read-only.

**Verdict: BLOCK** (two issues). The server gate itself is sound.

### Block

1. **The lockout advice takes the whole station down.** `docs/architecture/multi-host.md` says "If a wrong key locks you out, remove the secret key here". With only one key set, start-up throws "partly set up", so nothing runs. VERIFIED (ran `parseAppConfig`; both hosts call it at start). Say "remove both keys".
2. **With the check on, every playing listener is checked once a minute, even with no show.** The player asks `/api/voice/listen` every 60 s (seed `recheckMs`) and the gate runs before the station looks whether anything is live. Each ask becomes a refused request, a check, a second request and a call to Cloudflare, and the box can appear over the player. VERIFIED from code.
   Fix: answer "off" without a check when no join would be made, and ask for the check only for a real join. Add a test.

### Warnings

- If the settings cannot be read, the check is skipped. The rate limit still applies.
- A request with no answer is not rate limited (cheap refusal).
- With a custom page on another website, live voice cannot be joined while the check is on (documented).

### Checked

- A request with no answer is refused before the limit; an answer is verified only after the limit allows it; rejected, timed-out or unreachable checks are refused. Code and tests.
- Off by default: no third party is contacted and nothing changes.
- The secret key stays on the server; only the site key is sent.
- Typecheck, lint, DB bundle check pass. 1289 unit tests pass (1 skipped). Bot check, sign-in and player browser tests pass in Chromium (33). Merges cleanly with main.
- CI: unit, lint, build pass. E2E Chromium and WebKit still running.
- UNKNOWN: real keys, live voice with a provider, Safari and phones.

### Roadmap

Do not tick "Bot check" yet. It can be ticked once both blocks are fixed.
