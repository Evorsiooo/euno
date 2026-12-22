# Review: schedule layout rebuild

Branch `claude/project-thread-jj0ti8` at `de30e5b`, only the changes on top of the shared layout (`b6f5249`). 2026-12-21.

## Verdict: BLOCK (one layout bug)

## Blocking
**B1. The page bar breaks on tablets (VERIFIED, Chromium).** At 768 and 820 px wide, "Today" and the date range are written one letter per line, spill over the line below, and "Month" is cut off under "New show". At 900 px both still wrap onto two or three lines. It is fine from 1024 px. The width tests only measure page width, so they pass.
Fix: keep "Today" and the range on one line and let the view switch drop to a second row when narrow. Add a check at 768 px (for example, the height of "Today").

## Warnings
- **W1. Short shows cover each other (VERIFIED for 15 min).** With three 15-minute shows back to back, the first two names are hidden. INFERRED from the sizes: 30-minute shows overlap slightly too.
- **W2. A show past midnight is missing from the second day on the public phone list (VERIFIED).** The wide grid shows it on both days.
- **W3. One show past midnight stretches the grid to 24 hours (VERIFIED).** The week then opens at 00:00 and the afternoon and evening are below the screen (1280x720). The reference admin page keeps the week on one screen.
- **W4. At 768 px the day headings lose the date** ("Mon 2..."), admin and public (VERIFIED). "Mon 21" would fit.

## Checked and fine
- Matches the reference admin layout: page bar, now/next line, hour grid filling the page, side panel, phone list with sticky day headings.
- A failed delete now shows its error, for single and repeating shows. A show past midnight appears on both days in the admin.
- Unsaved changes ask first. An empty hour fills in the day and time. The "not filled with music" warning follows the length field, and the playlist total counts only tracks that exist.
- Typecheck, lint, style lint pass. 1,125 unit tests pass (1 skipped). `phase4-schedule`: 20 of 20 pass in Chromium.
- Not run: WebKit, the other browser specs, real devices.

## Roadmap boxes (on main since PR 91)
- After B1: tick "Admin Day, Week, Month views with an hour grid..." and "'Not filled with music' warning".
- Keep open: "Show form ... artwork ..." and "Schedule screens: save and delete time limits..." (a phone month view still cannot add on an empty day).
- Add boxes for any of W1 to W4 not fixed in this change.

## Re-check of `5e63710` (2026-12-22)

**Verdict: PASS with warnings.** This covers the schedule only. The shared layout under it is reviewed as PR 93, which is still blocked, so that has to be fixed and merged first.

- B1 fixed (VERIFIED, 320 to 1280 px): "Today" and the range stay on one line, nothing overlaps.
- W1 fixed: back-to-back 15-minute shows no longer cover each other. W2 fixed: the phone list shows an overnight show on both days. W3 fixed: an overnight show no longer forces scrolling. W4 fixed, except that today's heading still reads "Wed ..." at 768 px.
- **New warning (VERIFIED):** a show ending just after midnight (00:05) makes the grid scroll 1,326 px extra at 1280x720, because the 5-minute piece on the next day sets the hour height. Three 15-minute shows add 532 px. Fix: size the hours from whole show lengths, not the clipped pieces.

Checks: typecheck, lint, style lint pass. 1,152 unit tests pass (1 skipped). `phase4-schedule` 22 of 22 pass in Chromium. No CI run on this head, and WebKit not run.

Roadmap boxes to tick when it merges: "Admin Day, Week, Month views with an hour grid..." and "'Not filled with music' warning".
