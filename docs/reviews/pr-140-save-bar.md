# PR 140: one floating save bar on settings pages

Head 71d0651. Independent read-only review, 2026-12-22.

**Verdict: PASS with warnings.** Merge once both E2E runs are green; they were still running when this was written.

## Fixed (VERIFIED in Chromium, Limits page at 320, 375, 1280)
- A failed save is said just above the bar, in view.
- At 320 and 375 "Discard" and "Save changes" sit on one line each.

## Warnings
1. After a successful save from high up the page, "Saved." is below the window on phones; only the bar disappearing shows it worked. Keep the notice stuck too.
2. On the Station page, editing again after a save shows "Saved." together with "Unsaved changes". Clear the old result on the next edit.
3. INFERRED: the bar disappears with the focused button in it, so a keyboard user can lose their place.

## Checked
- Typecheck, lint, stylelint clean. Unit tests 1371 passed, 1 skipped. Settings, storage, updates, layout and keyboard browser tests (Chromium) 297 passed. Merges cleanly. No session links or reference-site name. Not tried on a real phone or Safari (UNKNOWN).
