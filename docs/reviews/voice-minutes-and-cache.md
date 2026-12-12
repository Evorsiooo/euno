# Review: voice minutes and cache keys (PR 43)

Independent read-only review of the fix for W1 and W2 in [phase-2-final.md](phase-2-final.md). The reviewer did not write the change and did not run the tests; the author ran them (typecheck, lint, 697 tests) and CI is checked before merge.

**Verdict: PASS after fixes. No blocker.**

Found and fixed in this change:
- Docs claimed heartbeats never count more time than has passed. That holds on average only (the limiter uses fixed windows, so a burst at a window edge can be about double). Reworded in the roadmap and `multi-host.md`.
- No test showed that a stored answer does not carry one site's CORS headers to another. Added (`tests/worker/responseCache.test.ts`).
- A stored answer with `set-cookie` is now never stored (`isCacheable`). Cacheable reads are public GET routes by type, so no signed-in answer can be stored.
- Two comments sat above the wrong code; moved.

Left, recorded in the roadmap (step 13): varying `channelId` on `/api/health` still misses the store; the store saves the route's work, not the Worker request (INFERRED); `workers.dev` behaviour UNKNOWN; heartbeats count even when listeners are paused, and for a visitor who never joined (the server cannot see who is connected); the store write is awaited, not run in the background.

Checked and fine (read in the code): amounts are integers; all four numbers are admin settings; failures answer the generic 503; invalid input and `no-store` answers are never stored; `/api/clock` is never keyed.
