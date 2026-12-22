# PR 141: initials in people rows, save result stays in view

Head 9d839f7. Independent read-only review, 2026-12-22.

**Verdict: PASS with warnings.** Merge once both E2E runs are green; they were still running when this was written.

## Works (VERIFIED in Chromium)
- DJs and users at 320 and 375 (light and dark): initial beside each name, no Manage column, no sideways scroll. The name opens the account by keyboard, focus returns to it on close, and pressing elsewhere in the row opens it too. Your own row does not open. Builder's screenshots at 1280 looked at.
- Compared with the reference people list: initial beside the name and press to open match.
- Both PR 140 warnings are fixed: "Saved." is in view after saving from high up (320, 375, 1280) and goes away on the next edit.

## Warnings (small)
1. The reference shows two letters in a smaller circle with a border; this shows one letter in a larger one.
2. "Saved." now floats over the page until the next edit and can cover a field or switch on a phone until you scroll or it goes. Consider hiding it after a short time, using an admin-set value.
3. INFERRED: after saving, the focused button disappears with the bar, so a keyboard user can lose their place.

## Checked
Typecheck, lint, stylelint clean. Users, limits, settings, storage, updates, layout and keyboard browser tests (Chromium) 288 passed. Merges cleanly. No session links or reference-site name. Unit tests passed in CI. Not tried on a real phone or Safari (UNKNOWN).
