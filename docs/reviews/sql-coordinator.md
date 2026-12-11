# Independent review: SqlCoordinator (commit d0a0e3a vs origin/main)

Reviewer: read-only subagent. Nothing in the repo was changed. For mutation checks I used a throw-away copy in /tmp.

Checks run on the branch as it is: `npx vitest run` 54 files / 485 tests pass; `npx tsc --noEmit` clean; `npx eslint .` clean; `drizzle-kit generate` reports "No schema changes", so migration 0004 and its snapshot match `platform/db/schema.ts`.

## Verdict: PASS (no BLOCK; 5 WARN, two of them worth fixing before merge)

## What I checked and found correct

- Acquire (SqlCoordinator.ts:52-80): one upsert with `WHERE same holder OR expires <= now`. Parameter order (7 values) matches the placeholders. Boundary `expires == now` counts as expired, the same as the Durable Object and LocalCoordinator. Same holder keeps `acquired_at`; takeover or re-acquire after expiry resets it. A losing call reads the row and reports the real holder.
- Renew (:82-97): `UPDATE ... holder = ? AND expires > now`; expired or missing row reads as "free" (`NOT_HELD`), another holder's live lease is reported. Same answers as the other two coordinators.
- Release / force release (:99-117): release only deletes a live lease of that holder; force release deletes any row and returns true only if it was still live. Same return values as the others. An expired row is left in place instead of being deleted (the Durable Object deletes it); harmless, the sweep removes it.
- Rate limit (:119-145): one upsert; a finished window restarts at count 1 with a new reset time. `allowed = count <= max`, `remaining` is floored at 0, window length is fixed by the first call. Results match the other coordinators. Sweeper uses the same `<= now` boundary as the coordinator, so it never removes a running window.
- Usage (:147-176): batch of upserts, validated before any write; empty list returns without a write; a batch larger than `maxBatchSize` is rejected whole (tested, nothing written). Same validation as the Durable Object.
- Validators moved to `coordinator/validate.ts`; text is identical to the old copies, so the three coordinators share one set of rules.
- Migration 0004, journal entry and schema agree. Hard-coded numbers: none of consequence (only the 2-attempt retry, see WARN 2).
- Error text: new messages are internal strings thrown from the platform layer; none were added to a user-facing path in this diff. (`"Rate limit counter returned no row"` at :135 is internal; make sure the future route layer maps it to a generic message.)

## Findings

### WARN 1 - The retry loop in acquire is not tested (tests/platform/sqlCoordinator.test.ts:116-143, code SqlCoordinator.ts:53)
The test is meant to cover "lose, find no row, retry, win". But it sets the lease expiry to exactly `T0` while the clock is also `T0`, so `expires <= now` is true and `b` wins on the first attempt; the retry never runs. I confirmed this: changing `attempt < 2` to `attempt < 1` in a copy leaves all 8 tests in that file green. The "stuck" case also gives the same answer with or without the loop. To fix: make the first attempt lose (live lease held by `a`) and have the hiding wrapper also remove or expire the row between the write and the read, so only the second attempt can win; assert that a second write was made.

### WARN 2 - Refused rate-limit calls still write to the database (SqlCoordinator.ts:125-130, doc comment :119-122)
The Durable Object and LocalCoordinator stop counting at the limit and do not write for a refused call. SqlCoordinator adds 1 on every call, so a flood of refused requests costs one row write each (plus the index write on `reset_at_utc_ms`). The code comment and the roadmap say the count "keeps rising", but neither states the cost: on Turso or a small host this spends the very write budget that usage limits protect, and it hurts most during an attack. Either cap the increment in the statement (`count + 1` only `WHERE count <= max`, which needs the limit passed as a parameter, and still returns the row) or write the tradeoff down in multi-host.md section 2 as a known limit. The hard-coded `1` start value and the unbounded growth are otherwise safe (SQLite integers are 64-bit).

### WARN 3 - Doc overclaims (docs/roadmap.md step 7; docs/architecture/multi-host.md section 2, line 78 and the "Clock" paragraph)
- Roadmap says each operation is "one conditional SQL statement". True for the winning path. Not true for: usage (a batch), and the lose paths of acquire and renew (a second SELECT afterwards). Reword to "one conditional statement decides the result; a second read only fills in who holds it".
- multi-host.md "Clock" paragraph says "where the database offers its own clock the coordinator uses it". SqlCoordinator uses the instance clock (`nowFn`). With several instances and clock skew, a lease can be lost or held a little long. Say so, or remove the sentence for this adapter.
- The roadmap sentence "shared suite run against ... libSQL" in the step title is not true yet (only local SQLite; the roadmap text itself later says libSQL is UNKNOWN). Fine in the body, but the step heading reads as done.

### WARN 4 - Concurrency tests cannot prove cross-process atomicity (tests/platform/sqlCoordinator.test.ts:79-86 and the shared "exactly one winner" case)
`LocalDatabase` runs every call through one queue, so a "race" is really serial calls. These tests would catch a read-then-write implementation (the interleaving of separate calls still occurs) but say nothing about SQLite in several processes, libSQL, or D1. The docs correctly mark libSQL/D1 as INFERRED/UNKNOWN; just keep it that way and do not call the race tests proof for those hosts.

### WARN 5 - Shared suite assertion on pruning is weaker for SqlCoordinator (tests/platform/coordinatorAndLease.test.ts, `getRateLimitCount`)
For SqlCoordinator the helper counts only rows with `reset > now`, so the case "stale bucket is pruned" cannot fail for it. That is intended (the sweep prunes), and a separate sweep test covers it (sqlCoordinator.test.ts:88-98), so this is acceptable; noting it because the shared case name still says "prunes expired buckets".

## Sweeper change (ExpiredDataSweeper.ts:99-115)
Correct and consistent with the lease delete: same cutoff, runs even if the upload sweep failed, new result field covered by the test with an exact expected value (`expiredRateLimitsCleared: 1`) and the surviving row checked. Existing tests were updated for the new field. On Cloudflare the new DELETE finds nothing (coordinator lives in the Durable Object); the comment says so.

## Test quality summary
Expected values are written out by hand (timestamps, rows), not computed with production code. I also mutated `count <= maxRequests` to `count < maxRequests` in a copy: 3 tests failed, so the rate-limit edge is really covered. The one weak test is the retry case (WARN 1).

## Verdict
PASS. Fix WARN 1 and WARN 2/3 (test the retry properly; state or remove the write cost of refused calls; trim the two doc overclaims) before calling step 7 done.

---

## Follow-up by the author (after the review)

- WARN 1 fixed: the retry test now makes the first attempt lose and the second win.
- WARN 2 fixed: a refused rate-limit call no longer writes (the update only applies below the limit); a test checks it.
- WARN 3 fixed: roadmap and `multi-host.md` now say the instance clock is used, that usage counters are a batch, and that libSQL and D1 are not yet tested.
- WARN 4 and 5: kept as labelled in the docs (INFERRED until step 8 runs a real Turso database; the sweep test covers pruning).
- Mutation score after the fixes: 93.3% on `SqlCoordinator.ts`, `validate.ts` and `CleanupTrigger.ts` (`CleanupTrigger.ts` alone 92.0%).
- Re-review: the fixes are small and covered by tests; a second independent pass was not run (UNKNOWN whether you want one).
