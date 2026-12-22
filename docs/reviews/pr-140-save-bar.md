# PR 140: one floating save bar on settings pages

Head d13de86. Independent read-only review, 2026-12-22.

**Verdict: BLOCK.**

## Must fix (both VERIFIED in Chromium, Limits page)
1. **A failed save shows nothing.** The "Could not save" message is at the end of the form. Edit a field near the top at 375 and press Save: the message is 360 px below the window. Near the end of the form the bar covers it (375 and 1280). Show the error in or just above the bar, so it is seen wherever Save was pressed. The same goes for "check the details".
2. **At 320 the bar is broken.** "Discard" splits mid-word ("Disca / rd"), "Save changes" wraps onto two lines and "Unsaved changes" is cut to "Unsaved cha…". Let the label give way or stack it above the buttons, and keep the buttons on one line.

## Warning
INFERRED: after a successful save the bar disappears with the focused button in it, so a keyboard user can lose their place.

## Fine
- The bar appears only after a change, stays at the foot of the window, and Discard puts values back. Matches the reference's shape.
- Typecheck, lint, stylelint clean. Unit tests 1371 passed, 1 skipped. Settings, storage, updates, layout and keyboard browser tests (Chromium) 296 passed. Merges cleanly. No session links or reference-site name. E2E on CI still running.

## Looked at
320, 375 (dark) and 1280 (dark): changed, failed save, saved. Not tried on a real phone or Safari (UNKNOWN).
