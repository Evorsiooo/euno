# PR 147: "Needs attention" on the Admin Overview

Head 44db22a4a4e8c5b61e0d8f3a12557acb9e9074fc. Independent read-only review, 2026-12-22.

**Verdict: BLOCK.** It can say uploads are stopped when they are not.

## Blocking (VERIFIED in Chromium with made-up storage answers; upload rule read in code)
Each full store adds "Storage is full. New uploads are stopped." But uploads go to the next switched-on store with room (`selectWritableTarget`):
1. Two stores, one full and one with room: the message still shows.
2. A switched-off store that is full: the message still shows.

Show it only when every switched-on, usable store is full, once. (Two full stores now give two identical rows with identical button names.) Add a test for both cases.

## Small
- The list is read once; it is not re-read when you come back to the page.

## Works
- Layout matches the reference front page (a "needs you" list on top, "Nothing needs you right now." when empty). Builder's 375 light screenshot and 320 dark looked at: no sideways scroll, long names clipped to two lines.
- Limits show only what the server reports as near or reached; no new thresholds.

## Checked
Typecheck, lint clean. Overview, station, limits, layout and keyboard browser tests (Chromium) 221 passed. Merges cleanly. No session links or reference-site name. Unit tests and build passed in CI; E2E still running. Not tried on a real phone or Safari (UNKNOWN).
