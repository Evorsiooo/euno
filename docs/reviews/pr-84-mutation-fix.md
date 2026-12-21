# Review: mutation run fix (PR 84)

Independent read-only review, 2026-12-21, at commit b30776d. Verdict: PASS.

- The cause is right: the job logs of four failed runs on main each show only `analyzeTrack > returns every figure for a beat with a loud body` passing the 5 s limit.
- Nothing is weakened: every assertion is kept, the expected duration follows the input (30 s to 10 s), and 10 s still goes through every measure (the analysis cap is 90 s).
- The `vi.setConfig` limit applies to that file's tests. The 19 tests, type check and lint pass.
- Open at review time: CI and the full mutation run were still running.

## Added after the review: the flaky tempo property test
`tests/core/tempo.test.ts` had failed now and then (seen twice) with an unknown cause. The property "returns to 1 for good" was wrong at one instant: with no return time, the last instant of the hold still has the planned ratio (the code holds "through" the hold). It failed in 12 of 3,000 seeded runs before the fix. The property now says so, and the example test pins that instant. The code is unchanged.
