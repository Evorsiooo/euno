# PR 129: public Schedule on phones as one list by day; Home titled "Home"

Head ad86101. Independent read-only review, 2026-12-22.

**Verdict: BLOCK.** The show that is on now is broken on phones.

## Must fix (VERIFIED in Chromium)
The time, the stripe, the "On now" badge and the picture all sit beside the title and leave it almost no room.
- 320 px: "Morning Show" breaks in the middle of the word ("Morni / ng / Show") and the description is one word per line.
- 375 px with a picture: the same break.
- 375 px without a picture: "Morning Show" still wraps onto two lines.

Suggested: on phones put "On now" on its own line under the title, and either narrow the time column (start over end) or put the time above the title. Add a browser check at 320 with a live show and a picture that the title stays on one line.

## Warning
The day headings scroll away; on the reference agenda they stay stuck at the top.

## Fine
- The week grouped by day matches the reference agenda otherwise; empty days, past-midnight shows and long titles read well for shows that are not on now.
- Home's page bar says "Home", the station name shows once, and the "Up next" heading row is level with the others.
- Desktop grid unchanged.
- Typecheck, lint, stylelint, database bundle check clean. Unit tests 1338 passed, 1 skipped. Home, Schedule and layout browser tests (Chromium) 136 passed. Merges cleanly. No session links or reference-site name. E2E on GitHub still running.

## Looked at
Schedule at 320, 375, 768 and 1280, light and dark, scrolled, with long texts, a live show and a picture, against the reference agenda. Home at 375 and 1280. Not tried on a real phone or Safari (UNKNOWN).

## Fixed after the review

On phones the time column is narrower, "On now" has its own line under the title, the picture is smaller, and day headings stick. A 320 px browser test covers the show on now.
