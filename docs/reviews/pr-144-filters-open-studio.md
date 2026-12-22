# PR 144: filters in the page bar, Open Studio, mic button

Head 1ec04dd. Independent read-only review, 2026-12-22. Replaces the BLOCK given at 24ecc72.

**Verdict: PASS.** Merge once the WebKit E2E run is green; it was still running when this was written.

## Fixed since the BLOCK (VERIFIED in Chromium)
- The date message has its own line. History and Audit log at 320, 375, 812x375, 1024 and 1280: the dates stay readable, nothing is cut off, no sideways scroll. The bar grows to fit it.
- The filter bar now stays on screen only from 1280 wide; below that it scrolls away with the page.

## New: mic button (VERIFIED in Chromium)
- On the On air card the mute control is a mic button on the same row as the name (320 dark, 375 light, 1280 light). Muted shows a filled mic-off and "Muted"; it still moves to the page bar when the card scrolls away. It keeps its spoken label (Mute, Unmute, Turn microphone on).

## Works
- Open Studio on the admin Schedule, as before. The reference log page's layout (filters in the bar on desktop, own rows below on narrow screens) still matches.

## Checked
Typecheck, lint, stylelint clean. All Phase 3 and 4 screen tests (Chromium) 671 passed. Merges cleanly. No session links or reference-site name. CI: unit tests and Chromium E2E passed. Not tried on a real phone or Safari (UNKNOWN).
