# Review of PR 20: lazy cleanup trigger

Spec: ADR 0003 decision 6, `docs/architecture/multi-host.md`, AGENTS.md, `docs/roadmap.md` Phase 2 step 7.
Reviewer: one fresh, read-only reviewer with no writer history. It ran typecheck, lint and the unit tests and read the code. Browser tests ran in CI only.

## Round 1: PASS (0 BLOCK, 6 WARN)
- WARN, fixed: persistent delete failures could stall the sweep. With the per-run cap, enough stubborn rows at the front kept healthy rows behind them from ever being reached. A row whose object cannot be deleted is now postponed by one interval (`retryDelayMs`); a test shows a healthy row behind stubborn ones is removed.
- WARN, fixed: a database failure was retried on every admin or studio request. It now backs off for a minute like a normal pass (tested).
- WARN, fixed: a throwing log callback could make `poke()` reject, and an unhandled rejection on hosts without `waitUntil`. The log call is guarded, the fallback absorbs rejections, and the after-route hook is started inside a `try` so it can never change an answer (tested for a hook that throws at once and one that rejects).
- WARN, fixed in docs: a saved setting reaches other instances within a minute, so switching cleanup off can lag by that long. ADR 0003 now says so.
- WARN, accepted: the setting bounds exist both in the route schema and in the platform validator and could drift. Both are covered by tests that reject every out-of-range value. The largest allowed values (1,000 by 1,000 rows) exceed what one background run can finish; defaults are 100 by 5, and the admin sets the values. Whether Workers cuts such a run off is UNKNOWN.
- WARN, accepted: the "one sweep for five instances" test shares one serialising local database. It proves the claim is one atomic statement, not a real multi-connection race. A real race needs a real D1 or libSQL run (UNKNOWN until recorded).

## Checked and clean
The claim is one conditional upsert and nothing canonical is in memory; admin routes (401/403 matrix, site-admin only, strict schema, generic errors); settings fall back to defaults on damaged data; no hardcoded limits beyond documented safety bounds; layer boundaries; no data loss or double delete from the per-run cap (delete object first, then the row); docs match the code, including "not wired in the Cloudflare host".

## What is not covered
Not wired in the Cloudflare host (needs R2 storage, roadmap step 8). The conditional claim on real D1 is INFERRED. Idempotent delete of a missing object on R2 and S3 is UNKNOWN. Clock skew between instances is not tested; a claim written by a clock that is ahead delays the next sweep by up to the skew. Mutation tests do not cover these files.
