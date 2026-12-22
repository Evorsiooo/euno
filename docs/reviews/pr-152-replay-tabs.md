# PR 152: one playing tab and lock-screen controls for replays

Head: abc16d3942f36b07dd91137a197d7fffb8211e9e
Verdict: PASS with warnings (merge once the two E2E checks are green)

## Checked
- VERIFIED: in Chromium, only one thing sounds at a time: live then replay in one tab, replay over live in another tab, live taking it back, and "Back to live".
- VERIFIED: the system Play and Pause controls drive whichever is in the player, the replay's name shows during a replay, and both still work after leaving the public pages and coming back.
- VERIFIED (code): the Live level bars under reduced motion now draw the loudest reading of each second.
- VERIFIED: typecheck and lint clean, unit tests 1390 passed and 1 skipped, 105 local Chromium tests (replays, player, live, co-host) passed.
- VERIFIED: merges cleanly with main, no forbidden names or links in the diff, author Evorsiooo, the copy of the PR 151 review matches.
- VERIFIED: CI unit, build and typecheck checks passed. E2E Chromium and WebKit were still running.
- No layout changes, so no new screenshots or reference page comparison.

## Warnings (small, not blocking)
1. VERIFIED (code): on Audio check under reduced motion, the bar still shows one instant each second. Only the Live bars changed. The words under the Audio check bar are not affected.
2. VERIFIED (read): the "Built" paragraph for replays in ux-spec does not mention the one playing tab or the lock-screen controls.
3. UNKNOWN: lock-screen controls and playback on a real phone, iPhone or Safari.

## Roadmap boxes
"Public Replays" CAN be ticked once both E2E checks are green. Keep the note "not tried on a real phone or in Safari", as other ticked lines do for untried real accounts.
