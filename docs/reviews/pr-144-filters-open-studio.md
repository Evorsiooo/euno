# PR 144: History and Audit log filters in the page bar, Open Studio

Head 24ecc72. Independent read-only review, 2026-12-22.

**Verdict: BLOCK.** The "Pick a day on or after the start." message breaks both filter bars.

## Blocking (VERIFIED in Chromium, set "To" before "From")
1. Audit log at 1280: the filters wrap inside the 56 px bar, so the date and Person fields are cut off above the top of the window. Let the bar grow, or keep the row from wrapping and put the message below.
2. History and Audit log at 320: the "To" field shrinks to about 55 px and the date can't be read. At 375 the year is cut. Put the message on its own line.

Please add a browser test with the message showing at 320 and 1280.

## Warning
- From 768 wide the bar stays on screen while scrolling and is about 200 px tall with two or three rows (more than half of a 375 px tall landscape phone). Before this PR the filters scrolled away.

## Works
- Without the message: both pages at 1280 and 1440 keep a one-line bar, matching the reference log page (filters in the bar on desktop, own rows below on narrow screens). Builder's screenshots looked at (History 375 and 1280, Schedule 375).
- Open Studio shows on the admin Schedule when a hosted show is on or next. (From the code and the screenshot.)

## Checked
Typecheck, lint, stylelint clean. History, audit, schedule, settings, layout and keyboard browser tests (Chromium) 240 passed. Merges cleanly. No session links or reference-site name. Unit tests passed in CI; E2E still running. Not tried on a real phone or Safari (UNKNOWN).
