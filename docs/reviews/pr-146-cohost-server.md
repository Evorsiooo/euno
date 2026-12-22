# PR 146: co-hosting, server side

Head 0d0b90292c158a931ce2df3eb89c7fe99b799d33. Independent read-only review, 2026-12-22. No visual change. Replaces the BLOCK given at a6eb4d2.

**Verdict: PASS.** Merge once all CI checks are green; typecheck, build and both E2E runs were still running when this was written.

## Fixed since the BLOCK (VERIFIED in code and tests)
- A co-host who went quiet can no longer come back past the limit; they must join again, which checks it.
- A join that gives no voice (off, paused or failed) gives the place back.
- Only the DJ running the show can end its voice (when nobody holds the studio, any DJ can, as before).
- Co-host join has its own admin-set limit (30 a minute).

## Note for the screens
If a co-host's renewal join fails for a moment, they lose their place and have to join again.

## Checked
Typecheck, lint, bundle check clean. Unit tests 1376 passed, 1 skipped. Merges cleanly. No session links or reference-site name. Not tried on a real voice provider (UNKNOWN).
