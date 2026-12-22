# PR 139: replay follow-up (request limit, pause outside public pages)

Head be67625c2c77097b379227bcd68ddf0d62d56dad. Independent read-only review, 2026-12-22. No visual change.

**Verdict: PASS.** Merge once both E2E runs are green; they were still running when this was written.

## Checked
- Replay reads now use `requestLimit` with the station's time limit (VERIFIED in code).
- Leaving for Studio or Admin pauses the replay; a browser test covers it.
- Typecheck, lint clean. Unit tests 1371 passed, 1 skipped. Replay and player bar browser tests (Chromium) 37 passed. Merges cleanly. No session links or reference-site name.
