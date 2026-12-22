# PR 133: admin Playlists as a list with the open playlist beside it

Head f1e6ae3. Independent read-only review, 2026-12-22.

**Verdict: BLOCK.** One row layout fault on tablets. The earlier block (rename jumped to another playlist) is fixed.

## Must fix (VERIFIED in Chromium at 768)
Every track row puts its Remove button alone on a second line, so each row is twice as tall with a large gap. The reference screen keeps a row on one line (from its code). It was there at dac99db too: I saw it only at 320 then and called it a warning. It happens whenever the open playlist pane is narrow (768 and 320). A single button should sit beside the title; with Up and Down as well, drop the cover or number to make room.

## Fixed (VERIFIED)
- Renaming the playlist that opened by itself keeps it on screen and says "Saved."; a browser test covers it.
- "Saved." and errors sit under Save and stay in view when scrolled, also after creating a playlist.
- On phones the top of the playlist stays pinned. At 768 Delete and Save sit side by side.

## Checked
- Typecheck, lint, stylelint clean. Unit tests 1339 passed, 1 skipped. Playlists, layout and keyboard browser tests (Chromium) 205 passed. CI green except WebKit E2E, still running. Merges cleanly. No session links or reference-site name.

## Looked at
320, 390 (dark), 768 and 1280: rename and save, 30 tracks scrolled, new playlist with a long name, a failed save. No sideways scrolling. Not tried on a real phone or Safari (UNKNOWN).
