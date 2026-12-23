# Review: PR 177 (failure-text tests, embed main landmark, roadmap notes), head a5b47cb

**Verdict: PASS (merge once CI E2E is green).** VERIFIED: merges cleanly with main; tsc, eslint clean; vitest 1523 passed, 1 skipped; the new state tests and the embed spec pass locally (Chromium); unit, lint, build CI green; author Evorsiooo; no banned names or links; the voice empty-state sentence matches the screen. All three boxes correctly stay unticked.

## DG8 screenshots box: do not tick yet
Looked at contact sheets of the set at 375 px light and 1280 px dark: nothing broken. But the set has none for Admin Schedule (each schedule test keeps only its last, public, picture), Studio defaults or Modules, and Studio Replays only at 320 and 1280. The keyboard Tab walk is not committed, so I could not check that claim (UNKNOWN).

## Screen states box (UX1, DG3): checked screen by screen, head a5b47cb
**May be ticked.** VERIFIED by reading code (not by clicking through each failure):
- Loading (skeletons that stay hidden for the first second), error with Try again, and filled: Home (per block), public Schedule, public Replays list and show, Overview (per block), Library, Playlists and its tracks, admin Schedule, DJs and users, History, Audit log, Live (queue, pads, search spinner), Studio Replays, Station, Appearance, Homepage, Storage, Voice, Studio defaults, Limits, Rotation, Advanced, Updates.
- Empty sentences: first run and no match present where the screen plan asks (Library, History, Schedule, Users, Audit, Replays, queue, jingles, search, Storage, Voice, Playlists, Modules).
- Long work: uploads show a progress bar with time left and Cancel.
- No data to load: Modules, Audio check (has its own microphone states).

## Merge
All checks passed at a5b47cb and PR 177 was merged.
