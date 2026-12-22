# PR 151: calmer meters under reduced motion

Head: 2d2346f4328acef69eaf71aab5adbd2151dbd6bf
Verdict: PASS with warnings (merge once the two E2E checks are green)

## Checked
- VERIFIED: Chromium with a fake changing mic, counted over 4 seconds. Without reduced motion: Audio check meter changes about 10 times a second, Live bars about 5 times a second. With reduced motion: both change about once a second or less.
- VERIFIED: looked at Audio check and Live with reduced motion at phone (390) and desktop (1280) sizes. Layout is as before. This change adds no new layout, so no reference page comparison.
- VERIFIED: on Audio check, the words under the meter ("too high" and so on) still use every reading over 2 seconds.
- VERIFIED: the other moving studio items are clocks in whole seconds and the jingle "Playing" bar, which steps once a second with no animation.
- VERIFIED: typecheck and lint clean, unit tests 1390 passed and 1 skipped, 59 local Chromium tests (live, co-host) passed.
- VERIFIED: merges cleanly with main, no forbidden names or links in the diff, author Evorsiooo, the copy of the PR 150 review matches.
- VERIFIED: CI unit, build and typecheck checks passed. E2E Chromium and WebKit were still running.

## Warnings (small, not blocking)
1. INFERRED: once a second, the bar shows one short instant of sound, not the loudest of that second. A pause between words can show as nearly silent. On Live, the in-between readings are not taken at all, so the PR text "the loudest moment is still taken from every reading" is true for Audio check only. Showing the loudest of the last second would fix both.
2. VERIFIED (code): the reduced motion setting is read when the meter starts, so changing it takes effect the next time the meter starts.
3. VERIFIED: the comment on DRAW_MS in useAudioCheck.ts still says it is how often the meter is redrawn and counts "redraws"; with reduced motion it is how often it is read.
4. UNKNOWN: not tried with a real microphone, or in Safari.

## Roadmap box
"Meters and clocks stop animating under reduced motion" CAN be ticked once both E2E checks are green. Change its note to say reviewed.
