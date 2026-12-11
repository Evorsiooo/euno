# Review: remaining audit warnings (PR 37, roadmap Phase 2 step 12, part 2)

Independent read-only review by a separate reviewer session. It ran typecheck, lint and all unit tests (all passed) and read the full diff. The author then fixed the notes below.

**Verdict: PASS WITH NOTES.** No correctness bug in the code.

## Findings and what was done

1. VERIFIED: step 11 of the roadmap still said the reconnect defaults repeat `playback.reconnect*`, while step 12 said they are gone. Fixed: step 11 now says they are gone.
2. VERIFIED: "fed by the playback admin settings" is true by type only; the browser reads those settings in Phase 3. Fixed: wording now says "seed".
3. VERIFIED: reconnect jitter math is correct (cap holds, no pile-up at the cap). Not covered: the 1 ms floor.
4. VERIFIED: the "every error comes from `jsonError`" test is a text scan for `ok: false`. It is a guard, not proof (a hand-built answer without that text would pass). Kept as a guard; stated here.
5. VERIFIED: the limiter-failure 503 covers `checkRateLimit` only; failures in `deriveActorKey` and `resolveRateLimit` are still unhandled (listed as open in the roadmap). The "open" branch had no test. Fixed: test added.
6. VERIFIED: the listener-privacy test covers three requests and only finds reads through `clientAddress(`; reading a header directly in a route would escape it. Stated, not changed.
7. VERIFIED: the shared bounds had no test. Fixed: `tests/platform/bounds.test.ts` checks both validators against the shared edges.
8. INFERRED: the fixed batch size of 100 for one request could conflict with ADR 0003 ("cap is configured") if an adapter is configured lower. Recorded in the roadmap as open.
9. VERIFIED: the D1 batch limit comment is labelled UNKNOWN; the roadmap says to check Cloudflare's current limits page.
10. VERIFIED: "source-available, converts to MIT after two years" matches `LICENSE` ("second anniversary").
11. VERIFIED: the coordinator SQL and cleanup claim were already in the mutation scope; pass mark is 70%.
12. Readability: the "still open" paragraph in step 12 was one long line. Fixed: now a short list.

## Not checked
Mutation run, browser tests, build and deploy dry run (CI covers them). External facts about D1, R2 and Durable Objects stay UNKNOWN. The audit reports are outside the repo, so each "still open" item was not re-verified by this reviewer (the author's checks came from a separate read of the code).
