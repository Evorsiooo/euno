# PR 143: audio check as one centred box, off-air schedule fixes

Head a1b4b6c. Independent read-only review, 2026-12-22.

**Verdict: PASS.** Merge once both E2E runs are green; they were still running when this was written.

## Works (VERIFIED in Chromium)
- Audio check is one centred box. Microphone refused at 320 (dark) and 768 (light): clear message, no sideways scroll, Continue is off. Builder's screenshots (375 light, 1280 dark) looked at. The reference panel has no audio check page; the box matches this app's off-air page.
- The studio's schedule is read again on coming back to the page, and a failed re-read keeps the old list.
- Both PR 142 warnings are fixed: re-read on return, and schedule times follow the same clock format as past shows.

## Checked
Typecheck, lint, stylelint clean. Live, replays, shortcuts, voice recording, layout and keyboard browser tests (Chromium) 233 passed. Merges cleanly. No session links or reference-site name. Unit tests passed in CI. Not tried on a real phone, Safari or a real microphone (UNKNOWN).
