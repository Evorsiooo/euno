# PR 136: public Replays screens and playback

Head 757f78ed0e8b3218ea3da2fc79f4aa998fa246a4. Independent read-only review, 2026-12-22.

**Verdict: PASS with warnings.** Merge once both E2E runs are green; they were still running when this was written.

## Fixed (VERIFIED in Chromium)
- Starting the station takes the replay out: only one sound, also after three rounds and with the replay paused.
- The show name in the Player bar moves without reloading; the replay keeps playing.
- A song that starts clears the "could not be played" line (from reading the code).

## Warnings
1. INFERRED, UNKNOWN until a real device: an iPhone may refuse to start the next track by itself. Noted in the roadmap.
2. During a replay the bar has no volume or mute; they are only on the replay page.
3. From reading the code: the Player bar is only on public pages, so a replay left playing keeps sounding in Studio or Admin with no control there.

## Checked
- Typecheck, lint, database bundle check clean. Unit tests 1361 passed, 1 skipped. Replay, player, shortcut, layout and keyboard browser tests (Chromium) 217 passed. Merges cleanly. No session links or reference-site name.
- Screens looked at on the earlier head (320, 390, 768, 1280); this change does not alter them. Not tried on a real phone or Safari (UNKNOWN).

## Roadmap boxes
The two ticks ("Advanced page", "Seeking in Replays") are right. "Public Replays" rightly stays open.
