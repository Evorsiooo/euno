# Phase 2 exit gate check (PR 41)

Independent read-only review of the PR by a fresh reviewer: **PASS, no BLOCK, 3 WARN (all fixed in the PR).**

- WARN 1: the WebKit repro was not in the repo. Fixed: `scripts/probe-webkit-routed-rate.mjs` (manual, not in CI); the doc now says "Playwright 1.65.1's WebKit on Linux".
- WARN 2: the WebKit seek after the plan still happens with the 120 s file. Fixed: roadmap step 10 and ADR 0001 decision 9 now say so.
- WARN 3: the Phase 3 advice and "the servo's seek is the right reaction" were not labelled. Fixed: both are marked INFERRED.

## What the gate has (VERIFIED from CI runs and local runs, 2026-12-12)

| Gate item | Where | Result |
|---|---|---|
| Property tests (`fast-check`) | 14 test files under `tests/` | pass in CI (688 unit tests) |
| Mutation score | `stryker.config.mjs` scope, run 48908970899 on the PR branch | **88.03%** over 6,216 killed or timed-out mutants of 7,092; break threshold 70 passed. Files under 80%: `bootstrap.ts` 43%, `providerHttp.ts` 69%, `deadlines.ts` 70%, `generatedSecrets.ts` 72%, `steps.ts` 77%, `migrator.ts` 80% (weakest first, none below the break line as a whole) |
| Coordinator SQL and cleanup claim in the mutation scope | `SqlCoordinator.ts` 94%, `CleanupTrigger.ts` 92% | in scope and scored |
| Race and lease tests | `tests/platform/coordinatorAndLease.test.ts`, `sqlCoordinator.test.ts` (Durable Object, local SQLite, libSQL) | pass |
| Stall and wake | unit: `playbackDeadlines`, `playbackSteps`; browser: `e2e/phase2-playback-browser.spec.ts` (real server that stops sending mid-file, new in this PR) and the wake test in `phase2-audio-chaos.spec.ts` | pass in Chromium and WebKit |
| Step-down hysteresis | `tierLadderProperties.test.ts`, `phase2-audio-chaos.spec.ts` | pass |
| Browser audio and network chaos (Chromium) | the three e2e specs: real offline and online, a missing media file, a mid-file stall | pass, 8 of 8 in Chromium and WebKit, three local runs each |
| Recorded real-WebKit playback test | `e2e/phase2-playback-browser.spec.ts` on WebKit in CI | passes; no seek during the tempo plan |

## What the gate does not have

- **Wake events in the chaos spec are partly synthetic:** `phase2-audio-chaos.spec.ts` dispatches `online` and `visibilitychange` itself. The offline switch, the network failure, the missing file and the stalled stream are real. A page that is truly suspended is not tested (needs real devices, list after Phase 5).
- **WebKit position quirk:** with a routed element WebKit (Linux build) reports a position far ahead of the sound after a speed change, and the machine seeks back after the plan. Whether real Safari does this, and whether the sound is affected, is UNKNOWN (ADR 0001, decision 9).
- **Flaky tempo property test:** `tests/core/tempo.test.ts` failed once in a full run of another task. It did not fail in 60 reruns, nor in 500,000 runs per property with the shipped generators. The cause is UNKNOWN. If it happens again, the seed printed by `fast-check` reproduces it.
- **Mutation run summary:** the GitHub run summary still cannot upload (over 1 MB); the score table is in the job log. This does not fail the run.
- **Lease epoch and cache seam:** not built in Phase 2. Placed in Phase 4 steps 4 and 3 (a fencing token needs a downstream write, and there is no timeline to cache yet).
- The final independent review of all of Phase 2 has not run; it is a separate task.
