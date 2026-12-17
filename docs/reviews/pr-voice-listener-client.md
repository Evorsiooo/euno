# Review: listener voice client (PR 67, branch claude/phase4-listener-voice)

Second review, read-only, of commit 67288ee on top of 8d79642. Labels: VERIFIED (read in code or run), INFERRED (follows from the code, not run), UNKNOWN (needs a real run).

## Verdict

PASS. No BLOCK. The three first-review BLOCKs are fixed in code and have tests. Four WARNs remain (none stops the merge; nothing uses the hook yet).

## First review fixed

- BLOCK 1, second ask during a join: fixed. `ask()` keeps a `busy` generation and returns if one ask is running; `refresh()` checks it too. Test "does not open a second connection when the tab comes back while one is connecting". VERIFIED
- BLOCK 2, wrong `off` and late `live` after stop: fixed in the hook (`stale` flag drops a stopped client's status) and in `switchTo` (generation check after the old room is left, so no `live` and no heartbeat after stop). Test "does not report live or start counting when stopped while the old room is being left". VERIFIED
- BLOCK 3, status stuck on `connecting` after a first failure: fixed. `failed()` shows `reconnecting` whenever nothing is connected. Test "shows reconnecting when the first join fails". Hook comment and roadmap now match. VERIFIED
- WARN 4, double heartbeat chain: fixed with `beatToken`; an old chain stops when the token changed. Test "keeps one heartbeat chain". VERIFIED (read, plus test)
- WARN 5, heartbeat and server minutes: comment and roadmap now say to change them together. Still two settings, not linked. VERIFIED
- WARN 6, fast renewal loop: renewal wait is at least `recheckMs`. VERIFIED (see remaining WARN A)
- WARN 7, flapping never backs off: `closedByItself` no longer resets `failures`; a heartbeat that goes through does. Test covers it. VERIFIED
- WARN 8, jitter: now a setting (`retryJitterRatio`, 0 to 1, seed 0.5); test "shortens a wait by the jitter setting". VERIFIED
- WARN 9, duplicated limits: one `LISTENER_VOICE_BOUNDS` in `core/station/defaults.ts`, used by the group and by the client. The `20` cap is gone. VERIFIED
- WARN 10, docs: roadmap says nothing uses the hook yet; the hook now has a `pagehide` handler (ignores `persisted` pages); the `loadDriver` rule is documented. VERIFIED
- WARN 11, public read test: added in `tests/worker/lookSettings.test.ts` (seeds present, bounds enforced, base above max refused). VERIFIED
- WARN 12, `refresh()` during first backoff: now works because the status is `reconnecting`, and the busy flag guards it. VERIFIED

## Remaining WARN

A. **The renewal floor can be later than the expiry.** `max(recheckMs, untilExpiry - renewBefore)`: with a 60 s floor, a join that lives under about 60 s is renewed after it ran out. Fine for a normal token life; ask for the real token life from the providers. INFERRED. A delay over about 24.8 days still overflows `setTimeout` if the server sends a far expiry (low risk). INFERRED

B. **Heartbeat errors are ignored.** In `beat()`, a null reply or a non-200 (429, 401, 5xx) changes nothing: status stays `live`, beats go on, and `failures` is not reset. If the server stops accepting beats, the listener still sees `live` and the connection may be uncounted. Decide what a failed beat should do (show nothing, or ask again after a few in a row). INFERRED

C. **`stop()` then `start()` on the same client can end `off`.** `stop()` sets `off` after `await leave()` without a generation check. The hook always makes a new client (and ignores the old one), so it is safe today; a direct caller that restarts the same instance would see a wrong `off`. Guard with the generation. VERIFIED by reading, not reached by the hook

D. **Roadmap wording and tab spam.** Roadmap says a drop "makes the client ask again at once"; the code waits one retry delay (about 1.5 to 3 s at the seed). Also `refresh()` on every `visibilitychange` skips the backoff, so rapid tab switching asks repeatedly (one at a time, but each is a `listen` call against the `voice.listen` limit). VERIFIED (wording), INFERRED (spam)

## Checks run

- `npm run typecheck` (both configs): clean. VERIFIED
- `npx eslint .`: clean. VERIFIED
- `vitest run tests/app/listenerVoiceClient.test.ts tests/worker/lookSettings.test.ts`: 2 files, 23 of 23 pass. VERIFIED
- Whole suite not rerun this time (first review: 857 pass, 1 skipped).
- Leaked timers: `stop()` clears the ask and beat timers; `leave()` clears the beat timer; stale chains end on a token or generation mismatch. VERIFIED by reading
- Layer rules: lint passes. VERIFIED

## Still UNKNOWN

- Whether a provider drops the connection when its token runs out; real drivers (part B) are not built, so nothing here ran against a provider.
- The server cost of every listener asking once a minute while no show is live (already in the roadmap).
