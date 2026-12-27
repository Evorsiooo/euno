# PR 266: fewer waits before the first answer and the first paint

Independent read-only review. **First verdict: BLOCK**, fixed in the same pull request.

- BLOCK (VERIFIED in Playwright WebKit), fixed: a `rel=preload` of the station settings was not reused by the app's fetch, so Safari would have downloaded them twice and warned. The page now starts the fetch itself and the app takes that answer over; one request for `/` and `/sign-in` (Chromium checked; WebKit runs in CI).
- NOTE (INFERRED): any failed read of `schema_migrations` now tries to create the table and reads again; a lasting failure still ends in the same error.
- NOTE: no problem found with the parallel settings read, the parallel secrets reads, instances starting together or the content security policy.
