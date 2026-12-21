# Review: Schedule screens, first version

Independent read-only review of `claude/project-thread-jj0ti8` at `a9f943e`, compared with `claude/auto-dj-advance` (PR 86, reviewed separately).

## Verdict: PASS with warnings

No security or data problem found. Fix W1 before opening the PR. The others can be fixed now or listed as open.

## Checks run (VERIFIED)

- Typecheck, lint, style lint and production build pass.
- `tests/app` and `tests/architecture`: 215 tests pass.
- `e2e/phase4-schedule.spec.ts` in Chromium: 17 tests pass. WebKit was not run here.
- CI has not run: the commit has no checks because there is no PR yet.
- The mocked answers in the browser tests match the real server routes (schedule, users with `role` and `after`, playlists).
- All admin reads need permissions that only admins have, so no role gets half a screen.
- Screenshots looked at: no pink, green accent, light and dark fine, phone and desktop layouts match ux-spec 3.3 and 5.4.

## Warnings

**W1. A failed delete of a repeating show looks like nothing happened (VERIFIED in Chromium).**
The "Only this one / This and all later ones" dialog stays open when the delete fails. The error message is drawn behind the dimmed backdrop and is hidden from screen readers. Fix: close the dialog when a choice is pressed (control it with `open`), or show the error inside it. Add a test for a failed delete. File: `app/features/schedule-admin/ui/delete-show.tsx`.

**W2. The public page can say "No shows" for days it never received (VERIFIED by reading).**
The page always shows 7 days. The server sends `schedule.publicWindowDays` days, which an admin can set from 1 to 60. At 3, days 4 to 7 say "No shows. Auto-DJ music plays." even if shows are planned. The answer already has `toUtcMs`; show only the days it covers. `publicMaxShows` (lowest value 10) can cut the list the same way. The default settings are not affected.

**W3. A show that runs past midnight is missing from the next day in the admin calendar (VERIFIED by reading).**
Airings are listed only on their start day (`model/calendar.ts`). At 00:30, the Day view for today does not show the show that is on air and has no "On now" mark. The public page already handles this.

**W4. An open public page does not refresh (VERIFIED by reading).**
The schedule is read once. A tab left open for some days keeps the old answer while the 7 days move forward, so later days look empty. Reading again when the tab becomes visible, or when the day changes, would fix it.

## Small points (no need to block)

- Moving to another screen with the side menu drops an unsaved show without asking. Only closing or reloading the tab is guarded. Other edit screens do the same (INFERRED for in-app navigation; not clicked through).
- Save and delete have no time limit, so a hung request stays on "Saving". `requestLimit` exists for this; the playlist screens do not use it either.
- If reading again after a save fails, the calendar keeps the old data while saying "Saved."
- "Add date" accepts a date the show does not air on. It is saved and does nothing.
- On a phone, Month view hides empty days, so they have no "Add show" button. "New show" still works.
- At 1280 px the "On now" badge wraps to two lines in the public week.

## Not checked

WebKit, a real phone, a screen reader, and the screens against a running database.

## After the review

W1 to W4 are fixed in the same PR (a failed delete closes the dialog and shows the error; the public page shows only the days it was sent and reads again when the tab is shown; a show past midnight is listed on both days). The small points stay open. A list cut by the public show limit is still not detected.
