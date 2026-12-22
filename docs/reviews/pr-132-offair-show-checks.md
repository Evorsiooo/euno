# PR 132: fewer show checks while the station is off air

Head ef9f631176894b02c81eeb24dc14aee03e9981d2. Independent read-only review, 2026-12-22. No visual change.

**Verdict: PASS.** It closes the warning from the #131 review. Merge once both E2E runs are green; they were still running when this was written.

## Checked
- Off air, a playing page now asks at 0, 1, 3, 7 and 15 minutes, then every 10 minutes (VERIFIED by the new unit test). On air or with a DJ live the usual pace applies.
- The longest wait is the existing admin setting for off-air checks.
- Typecheck, lint, database bundle check clean. Unit tests 1340 passed, 1 skipped. Player and embed browser tests (Chromium) 41 passed. Merges cleanly. No session links or reference-site name.

## Minor note
If a DJ goes live while the station has no music at all, a page already left playing can take up to 10 minutes to hear them (before: about 1 minute). From reading the code.
