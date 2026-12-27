# PR 261: browser tests on three machines

Independent read-only review of head `2045c034`. **Verdict: PASS**, no blockers or warnings.

- VERIFIED: every step of the old workflow still runs; the with-modules-removed browser tests moved to their own job and need no earlier build.
- VERIFIED (`--list`): 354 x 3 = 1062 tests for Chromium and for WebKit; 309 x 3 = 927 with modules removed.
- VERIFIED: 6 `E2E` and 3 `E2E with modules removed` checks appear, artifact names do not clash, docs-only and station-copy conditions are unchanged, and `main` requires no named check.
- INFERRED: shards hold equal numbers of tests, not necessarily equal run times. Only the CI run shows every test passes in its new grouping.
