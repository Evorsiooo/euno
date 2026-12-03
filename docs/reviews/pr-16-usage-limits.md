# Review of PR 16: usage and limits layer

**Outcome:** four independent read-only review rounds. Rounds 1 to 3 returned FAIL; every blocking finding and every actionable warning was fixed in the same PR. Round 4 returned PASS on the code before its last small fixes (items 1 and 3 below), which were then made and tested.

Reviewers: fresh, read-only, no writer history. They read the code and tests; they did not run them. Checks run by the author after the final edit: typecheck, lint and 233 unit tests pass; CI green on earlier heads (latest head: see the PR); mutation score on the six usage logic files 90.5 overall, lowest file 81.4 (`UsageEvaluator.ts`).
Spec: ADR 0003 decision 5, `docs/architecture/multi-host.md` section 5, AGENTS.md, `docs/roadmap.md` Phase 2 step 2.

## Round 1: FAIL (2 BLOCK, 5 WARN), all fixed
- BLOCK: a settings change over 100 statements would commit in separate pieces on D1. Fixed: one change is at most 100 statements in the route and in both stores (tested).
- BLOCK: counts flushed after a cache load were missing from `used`. Fixed: the evaluator adds what the process flushed since the load (tested).
- WARN, fixed: failing store was hit on every call (backoff added); Cloudflare presets sat in the generic adapter (moved); the Durable Object imported a validator from the in-memory store (moved to `validate.ts`); invalidation only affects the current instance (documented).
- WARN, accepted and documented: nothing consumes `check` yet; "playback, login and health never refused" is a convention (callers must not call `check`), stated in `multi-host.md`.

## Round 2: FAIL (1 BLOCK, 3 WARN), all fixed
- BLOCK: a vendor word in the contract comment. Fixed.
- WARN, fixed: an in-flight load could undo `invalidate()` (generation counter); a batch being written was invisible to `check` (kept as in-flight); a cached snapshot from an earlier UTC day or month was served (window keys checked).

## Round 3: FAIL (1 BLOCK, 4 WARN), fixed
- BLOCK: a caller could join a load that started before `invalidate()`. Fixed: loads are tagged with a generation and never joined across generations (tested with the exact interleaving).
- WARN, fixed: no backoff without a snapshot; a stale-window snapshot was served when the store failed (now the error surfaces).
- WARN, accepted: a flush racing a load can overcount by at most one batch, which errs toward refusing; invalidation is per instance (documented).

## Round 4: PASS (0 BLOCK, 4 WARN)
- Fixed: `cachedSettings()` fell back to defaults after `invalidate()`, so the admin's flush interval was ignored until the next load (now kept); the retry wait is capped at 60 seconds; tests added for both.
- Accepted, documented: after an admin save followed by a store outage, `check` throws rather than serving data that predates the change, so callers must fail open (not built yet because no caller exists).

## What is wired
Counters are written for Worker requests and D1 rows read and written. Nothing sheds or refuses on a limit yet. Storage, Durable Object, Turso and voice counters are not wired. The admin screen is Phase 4. These statements are in the roadmap, `architecture.md` and `multi-host.md`.
