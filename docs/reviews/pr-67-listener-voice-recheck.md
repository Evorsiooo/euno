# Re-check: PR 67 (listener voice client), head `7d79df7`, 2026-12-17

Verdict: **PASS with one new warning.** The existing review `docs/reviews/pr-voice-listener-client.md` is on the branch.
- Code since that review's commit (352fac1): no change to the voice client, tests or settings; only main merges. VERIFIED (git diff empty for those paths).
- CI on the head: all 6 jobs green incl. WebKit. Typecheck and lint clean; full suite 899 pass, 1 skipped (run on this head). VERIFIED.
- No FTN, no session link. VERIFIED.

**New W (VERIFIED by reading + grep): `client.ts` uses `AbortSignal.timeout` and `AbortSignal.any`** (lines 147 and 154). The repo already avoids both on purpose, `app/entities/session/requestLimit.ts` says "older phone browsers lack" them. `AbortSignal.timeout(...)` sits outside the `try`, so where it is missing the call throws out of `post`, the ask rejects unhandled and the status can stay "connecting" forever; `AbortSignal.any` throws inside the `try` and counts as a failure that retries forever without ever joining. Fix: use `requestLimit` as the sign-in and other requests do, and add a test with the two APIs removed.

**Also worth noting (INFERRED):** a renewal for the same room keeps the old connection and ignores the new token. If a provider ejects at token expiry (the Daily adapter sets `eject_at_token_exp`), the listener drops at expiry and reconnects after a retry delay, which is a gap each time. UNKNOWN until a real provider run; real drivers are part B.

## Follow-up by the builder

- The client now uses `requestLimit` (no `AbortSignal.timeout` or `AbortSignal.any`). Test: a request that never answers is aborted with those two removed.
- INFERRED, UNKNOWN until a real provider run: a same-room renewal ignores the new token.
