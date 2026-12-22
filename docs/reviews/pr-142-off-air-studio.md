# PR 142: off-air studio, two-letter row initials

Head d72fcb0. Independent read-only review, 2026-12-22.

**Verdict: PASS with warnings.** Merge once both E2E runs are green; they were still running when this was written.

## Works (VERIFIED in Chromium)
- Off air at 320, 375 and 768 with very long names: no sideways scroll, the replay Edit panel opens and closes, and going live removes the schedule and past shows. Builder's screenshots (375 light, 1280 dark) looked at.
- Compared with the reference studio before going on air: one centred column with the go-on-air box and past shows matches.
- Initials in people rows are two letters in a smaller outlined circle.

## Warnings
1. The schedule list is read once and never again, so a studio left open can keep saying "Now, until" for a show that has ended. The public schedule re-reads when you come back to the page; do the same here. (From the code.)
2. Two time styles on one screen: the schedule says "16:46", past shows say "03:46 PM".
3. The number of shows listed (3) is fixed in the code. Home already does this for "Up next", so not blocking.

## Checked
Typecheck, lint, stylelint clean. Live, replays, users, shortcuts, voice recording, layout and keyboard browser tests (Chromium) 259 passed. Merges cleanly. No session links or reference-site name. Unit tests passed in CI. Not tried on a real phone or Safari (UNKNOWN).
