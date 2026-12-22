# PR 129: public Schedule on phones as one list by day; Home titled "Home"

Head 2903d69. Independent read-only review, 2026-12-22.

**Verdict: PASS.** Merge once both E2E runs are green; they were still running when this was written.

## First round (head ad86101): BLOCK, now fixed (VERIFIED in Chromium)
The show on now was broken on phones: its title split mid-word. Now the time column is narrower, "On now" sits under the title and the picture is smaller. "Morning Show" stays on one line at 320 and 375, with a picture. A 320 px test covers it. Day headings now stay at the top while scrolling, as on the reference agenda.

## Checked
- The week grouped by day matches the reference agenda. Long titles read well. Home says "Home", the station name shows once, and the "Up next" row is level. Desktop grid unchanged.
- Typecheck, lint, stylelint clean. Home, Schedule and layout browser tests (Chromium): 137 passed. Merges cleanly. No session links or reference-site name.

## Looked at
Schedule at 320 and 375 with a live show, pictures and long texts, at the top and scrolled. Not tried on a real phone or Safari (UNKNOWN).
