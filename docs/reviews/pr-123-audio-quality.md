# PR 123: audio quality choice and step-down

Head 242c5fed2ed892dc1f94beac2cbe4a6eff10f008. Independent read-only review, 2026-12-22.

**Verdict: PASS with warnings.** Roadmap box "Audio quality choice Auto, Full, Lite, and automatic step-down" can stay ticked. Merge once E2E (webkit) is green; it was still running when this was written.

## Checked (VERIFIED)
- Typecheck, lint, stylelint, database bundle check: clean. Unit tests: 1328 passed, 1 skipped.
- Player, home, embed, layout and keyboard browser tests (Chromium): 235 passed.
- CI: all green except E2E (webkit), in progress.
- Merges cleanly with main. Commit authorship right. No session links or reference-site name in the diff.
- Choosing Lite is kept on the device and shown again after a reload.
- Full and Auto change only the next fade, never one already planned. Hidden pages are ignored. The new numbers are admin settings.
- Fade automation runs in Chromium without errors. Nobody listened to it.

## Looked at
Now playing at 320x568, 375x667, 768x1024, 1280x800 and 1280x500, light and dark, with a very long title. The "Audio quality" field is labelled, full width, 44px high and reachable by scrolling on short screens. The reference admin panel has no listener player, so there is no matching page; the field was judged against its plain form fields. Nothing broken in this change.

## Warnings
1. **A healthy device can read as struggling.** `health.ts` takes the smallest gap between frames as the normal one. One short gap (4 ms among 16 ms frames) reads as 70% of frames missed. A screen that drops from 120 to 60 Hz half way reads 25%, which is the pressure level. It takes 3 such looks in a row. How often real phones do this is UNKNOWN. Using the middle (median) gap avoids it.
2. **The first step down changes nothing.** Full to "visual trim" has the same sound and the player has no lighter screen, so Auto needs two steps (about 30 seconds of steady strain) before anything changes. The lighter screen of "visual trim" and the still progress bar of "minimal" (ADR 0001 decision 3) are not built, and no open roadmap box names them. Add one.
3. **A bad network counts as a weak device**, because each buffering or reconnect counts as broken sound.

## Note
Full quality fades now follow an equal-power curve instead of a straight line. This is heard by listeners and the PR text does not say it.
