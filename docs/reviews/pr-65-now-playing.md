# Review: public now-playing route (PR 65)

Independent read-only review, 2026-12-16. Scope: `GET /api/now-playing`, the `now_playing` table (migration 0009), the store, the tests.

**Result: PASS, no blockers.** Checked (VERIFIED by the reviewer running them): worker tests, typecheck, lint, `db:bundle:check`.

- Cache: only `channelId` is in the cache key. Warning found: no test proved it. Fixed: a test sends three query strings and sees two cache entries (default and `channelId=default`), none per junk value.
- Warning found: missing error-path tests. Fixed: wrong channel names (odd, 65 characters) get the generic 400, a valid-JSON row with a bad shape and a failing store both give a generic answer, no table or SQL words leak.
- Open to every site (CORS `*`) like the other public reads; `allowedOrigins` does not restrict it. Written in the roadmap.
- No private data: the store keeps only the known fields; no file location, account or listener data.
- Nothing writes the row yet (the Auto-DJ `advance` step does not exist). Recorded in the roadmap.
