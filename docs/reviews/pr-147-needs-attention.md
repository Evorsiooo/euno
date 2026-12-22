# PR 147: "Needs attention" on the Admin Overview

Head 35791e258ab547fc00832de722af5db79a9f8343. Independent read-only review, 2026-12-22. Replaces the BLOCK given at 44db22a.

**Verdict: PASS.** Merge once both E2E runs are green; they were still running when this was written.

## Fixed since the BLOCK (VERIFIED in code and browser tests)
- Storage is called full only when every switched-on, usable store is full, and only once. New tests cover one store with room, a switched-off full store and two full stores.
- The list is read again when you come back to the page.

## Note
If that re-read fails, the list is replaced by the error with Try again. Not blocking.

## Checked
Typecheck, lint clean. Attention, setup, layout and keyboard browser tests (Chromium) 198 passed. Merges cleanly. No session links or reference-site name. Unit tests and build passed in CI. Looks unchanged from the screens looked at for the earlier review. Not tried on a real phone or Safari (UNKNOWN).
