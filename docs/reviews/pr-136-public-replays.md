# PR 136: public Replays screens and playback

Head 13f21963882cb28ff0d702c16730d4fb8c67f31f. Independent read-only review, 2026-12-22.

**Verdict: BLOCK.**

## Must fix (both VERIFIED in Chromium)
1. **Replay and live station can play together.** Play a replay, go to Home, press "Listen": both sound at once. The bar still shows the replay, so its Pause does not stop the station. Starting the station from anywhere (Home button, system media keys) must close or pause the replay. The effect only reacts when the replay starts. Add a browser test.
2. **Tapping the show name in the Player bar stops the replay.** It is a plain link, so the page reloads and the replay is gone. Move there without reloading, as the list links do. Add a browser test.

## Warnings
1. INFERRED, UNKNOWN until a real device: each track is a new audio element started by a timer. iPhone Safari may refuse to start the second one, which would pause the replay at every track change.
2. One file that fails leaves "This replay could not be played" up for the whole show, even while later files play.
3. During a replay the bar has no volume or mute; they are only on the replay page.

## Fine
- Jingles are no longer named (worker change and test).
- Loading, empty, missing and error states are plain and generic. Jumping off hides the slider and disables track buttons.
- Typecheck, lint, stylelint, database bundle check clean. Unit tests 1361 passed, 1 skipped. Replay, player, layout and keyboard browser tests (Chromium) 215 passed. Merges cleanly. CI: E2E still running when written. No session links or reference-site name.

## Looked at
320, 390 (dark), 768 and 1280: list with long names, show page while playing, the Player bar. Nothing overflows. The reference has no admin screen for this; compared by the design guide and Euno's other public pages. Not tried on a real phone or Safari (UNKNOWN).

## Roadmap boxes
- Can be ticked now: "Advanced page: every remaining settings group" (the Replays group appears there; INFERRED from code).
- After the two fixes: "Seeking in Replays from the player" (slider and track buttons).
- Stays open: "Public Replays" (other tabs, lock-screen controls, real phones).

## Fixed after this verdict
Both must-fix items, each with a browser test. A song that starts now clears the "could not be played" line.
