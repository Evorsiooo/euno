# Review: PR 178 (headless client and player, contributor-agreement trigger, one test timeout), head e730540

**Verdict: PASS (merge once CI E2E is green).**

VERIFIED: merges cleanly with main; tsc, eslint, database bundle clean; vitest 1538 passed, 1 skipped (at 0110d3a; e730540 only adds a test timeout); unit, lint, build CI green; `build:client` works; author Evorsiooo; no banned names or links.

## Workflow (safe)
- The claim holds: GitHub's changelog says `pull_request_target` is blocked by default in public repositories from 2026-12-02, and both runs here ended in startup_failure.
- `workflow_run` and `issue_comment` run main's files with a write token. It still checks out only `scripts/` from main, takes no artifacts from CI, puts no event text in a shell, and reads the pull request through the API (branch name URL-encoded). A fork that edits CI or adds a workflow named CI can only start the same check or prevent it; a prevented check is absent, not passed.
- UNKNOWN until merged: whether `workflow_run` really starts. After merging, confirm a run on the next pull request before ticking the CLA box.

## Client
The built files, served from a second address, read now-playing, schedule, history, replays, settings and the clock from the app (Chromium). Public reads answer any site; voice needs `allowedOrigins`, as INTEGRATING says. Audio elements set `crossOrigin`.

## Notes (not blocking)
- Two forks with the same branch name share one concurrency group, so a waiting run can be dropped. Add the head owner to the group. A comment and a CI run at once may also post the asking comment twice.
- With nothing on air the player's status stays `buffering` with no track; say in INTEGRATING that `getNowPlaying` tells whether the station is offline.
