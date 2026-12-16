# Review: audit log (PR 58, Phase 4 step 1 part D)

Independent read-only review by a fresh reviewer with no earlier context. Verdict: **PASS WITH WARNINGS, no BLOCK.**

Run by the reviewer (VERIFIED): `typecheck`, `lint` (layer rules hold), `db:bundle:check`, the audit tests. Not run by the reviewer: Playwright and Stryker (the author ran the browser specs in Chromium; WebKit runs in CI).

Confirmed (VERIFIED by reading and tests): no entry can hold a password, reset code or setting value (a closed list of actions plus a target that is a name, a settings group or a preset id); only the server writes entries; the read route needs a site-wide admin (401 anonymous, 403 DJ), is rate limited and `no-store`; all SQL values are bound parameters; no ids leave the API; paging by (time, id) is correct for equal times; writing an entry is one batch (insert plus retention delete); retention, page size and the rate limit are admin settings; no FTN mention; texts are plain and an unknown action shows "Changed something".

| # | Level | Finding | Result |
|---|---|---|---|
| 1 | WARN | The roadmap linked this file before it existed | Fixed (this file) |
| 2 | WARN | The audit write is awaited, so a slow database delays an admin's answer, and a lost write is only logged | Accepted: it is one small batch on a path that already writes; awaiting keeps the entry and the answer in order, and a background write is not guaranteed to finish on every host. Recorded in the roadmap |
| 3 | WARN | Tests did not pin equal-time paging or the from, to and retention edges | Fixed: `tests/platform/auditLog.test.ts` on the real migration |
| 4 | WARN | Targets were the typed name (" Anna"), not the stored one; the person filter was case sensitive | Fixed: `normalizeUsername` moved to the contracts and used for targets and the filter (server and screen); new tests |
| 5 | WARN | A day that rolls over (31 February) or lies before 1970 was accepted and the server then answered 400 | Fixed: such a day counts as no day; new test |
| 6 | WARN | No route-level test for the usage and cleanup entries, or for a failing sink | Fixed: `tests/worker/auditHook.test.ts` |
| 7 | WARN | New files were not in the mutation run | Fixed: `SqlAuditLog.ts` and `worker/audit.ts` added to `stryker.config.mjs` |
| 8 | NOTE | Sign-in, first-admin setup, redeeming a reset code, sign-out and studio actions are not recorded | By design (ux-spec 6.10 lists account and settings changes); stated in the roadmap |
| 9 | NOTE | The name "Signed in from another site" is also shown for a deleted actor account | Accepted |
| 10 | NOTE | No keyboard-order or DST-day browser test; no concurrent-write test | Accepted for now: the browser test allows a 23 to 25 hour day; one batch per request has no read-modify-write |
