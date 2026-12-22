# PR 157: DJ desk (listener side and the DJ's screen)

Head: c8822addffa39e5a38777be0ea4c7753a4606a54
Verdict: PASS with warnings (merge once the two E2E checks are green)

## The three blocks are fixed
- VERIFIED (`createAirMix` in Chromium, test tone as the microphone): what is said while muted no longer comes out after unmuting, on the sent voice or the replay copy.
- VERIFIED (same): turning the delay on, or off and on again, replays nothing. Talk and pads still come out once, after the delay.
- VERIFIED (looked at 768): "Deck A", "Middle" and "Deck B" each stay on one row.

## Warnings (not blocking)
1. VERIFIED (code and the same test): whenever someone joins the voice room, the DJ's words still waiting in the delay (up to about 8 seconds) are dropped. When they leave, there is a gap of the same length.
2. VERIFIED (code): with someone else in the room, pads are not held back either, so listeners with live voice hear them about 8 seconds early against the desk music.
3. INFERRED (code): with RealtimeKit or Daily, another person turning their audio off and on at the provider, or a provider switch, could count as leaving and joining, with the same drop and gap. The app's own mute button probably does not (not tried on a real provider).
4. VERIFIED (code): a tab that ran an earlier show remembers "desk closed". If a later desk show is moved to that tab while a deck plays, it opens on Simple and the DJ has no control of the playing deck (DJ desk then shows empty decks). Fix: reopen whenever a deck is playing.
5. INFERRED (code): fader sends still wait in one line behind each other; with a slow server, later presses reach listeners late. A send that fails still shows on the DJ's desk. Faders now send twice a second, so listeners hear a crossfade in half-second steps.
6. VERIFIED (code): replays of a desk show play the Auto-DJ tracks (stated as the next PR; keep the roadmap box open).
7. VERIFIED (code): a listener who joins gets changes not yet due at once (listed as a known limit).
8. The new default of 60 kept commands does not change a value an admin has already saved.

## Looked at
The desk at 320, 768, 1024 (dark) and 1280x800, plus the "Back to Simple?" box at 320 and 1280. No sideways scroll, nothing cut off or overflowing, both decks fit at 1280x800. The reference admin panel has no DJ desk page to compare with.

## Checked
- VERIFIED: typecheck, lint, styles and db bundle clean, unit tests 1405 passed and 1 skipped, 96 local Chromium tests (player, desk, live, co-host) passed, merges cleanly, no forbidden names or links, author Evorsiooo.
- VERIFIED: CI unit, build and typecheck passed. E2E Chromium and WebKit were still running.
- UNKNOWN: real devices, real voice providers, a real storage service.

## Roadmap
"DJ Desk Mode" stays unticked, which is right until replays are done.
