# PR 154: lighter quality levels, bad networks, Daily warning

Head: 08c7afdbc496226fd1869d84e73f08e9b87eb5f0
Verdict: PASS with warnings (merge once the two E2E checks are green)

## Checked
- VERIFIED: the decision to keep Daily and warn the admin is the owner's own ("Also yes to the daily thing", answering the Daily card).
- VERIFIED (package code, daily-js 0.96.0): it contains a Sentry address and sends a report on some call errors. The page wording matches.
- VERIFIED: looked at the Voice settings page at 320, 375 (dark), 768 and 1280. The note sits under Daily only, nothing overflows. This adds one line of text to an existing page, so no reference page comparison.
- VERIFIED: in Chromium at 320 and 1280, "visual trim" stops transitions, "minimal" shows "Length 0:55" and nothing on the page redraws, and going back to full restores both. I set the level directly; a real weak device was not tried.
- VERIFIED (code and tests): sound breaking off on a device that keeps up no longer steps quality down, and does not count as healthy either.
- VERIFIED: the tempo browser test passed 10 out of 10 repeats. I did not repeat the 40 runs or the 300,000-run property figures in the roadmap note.
- VERIFIED: typecheck, lint and styles clean, unit tests 1393 passed and 1 skipped, 74 local Chromium tests (player, voice settings, embed, home) passed, merges cleanly, no forbidden names or links, author Evorsiooo.
- VERIFIED: CI unit, build and typecheck checks passed. E2E Chromium and WebKit were still running.

## Warnings (small, not blocking)
1. INFERRED (the ADR says so too): a weak device whose only sign is broken sound, with screen and timers fine, now stays at full quality.
2. VERIFIED: the Daily note is small grey text, the same as the "Used this month" line, so it reads as part of it. A warning style or a gap would make it read as a warning.
3. INFERRED: the DJ's browser loads the same library, so it can report too. The note names listeners only.
4. UNKNOWN: a real weak device, a real bad network, and what Daily's remotely loaded call code sends.

## Roadmap boxes
The four ticks are fair once CI is green.
