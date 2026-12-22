# PR 156: a voice provider switch or pause reaches the DJ and listeners sooner

Head: 218ea7a8cb1f303c0b0b7aa8424620811368229f
Verdict: PASS with warnings (merge once the two E2E checks are green)

## Both earlier warnings are fixed
- VERIFIED (ran it): a failed switch request is asked again, with waits growing to the set maximum (1, 2, 4, 8, 8 seconds in the test setup). Once it works it is asked once, with no loop.
- VERIFIED (code and tests): at the switch point, listener and co-host joins stay with the DJ. Only the DJ's join moves the show. Once the provider is used up, any join moves it.

## Warnings (small, not blocking)
1. INFERRED: once the provider is fully used up, a listener's join can still move the show before the DJ, so there can be up to about 60 seconds without voice. This is now a rare case.
2. INFERRED: if the DJ's switch request succeeds but the new provider refuses and the server keeps the DJ on the old one, the move is not asked again until the join is renewed. Listeners stay with the DJ, so nobody is cut off.

## Checked at this head
- VERIFIED: typecheck, lint and db bundle clean, unit tests 1399 passed and 1 skipped, 83 local Chromium tests (live, co-host, player bar) passed, merges cleanly, no forbidden names or links, author Evorsiooo. No screen or text change.
- VERIFIED: CI unit, build and typecheck passed. E2E Chromium and WebKit were still running.
- From the first pass, still true: the heartbeat's extra plan reads cached settings and usage (30 seconds), so the added database use is small (INFERRED, not measured on a deployed Worker).
- `docs/reviews/pr-156-faster-voice-handover.md` holds the first verdict (head 7fe86e9). Copy this one over it when convenient.

## Roadmap box
The ticked line is fair once CI is green. It already says it was not tried on a real provider.
