# PR 198 review: legal module, part 1

Head `22c3eea`. Verdict: **BLOCK** (one fix).

## Checks (VERIFIED, my run)
- Typecheck, lint, styles, migration bundle pass. 1633 unit tests pass, 1 skipped. 70 related chromium specs pass.
- CI at this head: unit, build and lint green; both E2E runs still running when read.
- Commits by Evorsiooo, no banned names, merges cleanly.

## Must fix
1. **A track taken off the air can still be requested** (VERIFIED with a temporary test: track blocked, song requests on). It stays in the request list, the listener is told the request is queued, the request is marked done and the song never plays. The Studio's "Play next" on such a request does the same (by reading: the queue add does nothing and reports success). Leave blocked tracks out of the request list and refuse them.

## Should fix
- The Library list and the Studio's track list do not mark a track that is off the air. A DJ can queue it or load it on a deck and listeners hear nothing (by reading).
- With the Legal module switched off, blocked tracks stay off the air and no screen shows it or puts them back.

## Notes
- Access: every route needs admin; takedown and restore are in the audit log. A takedown also cuts the track if it is on air (by reading).
- The play limits cover Auto-DJ picks only. Listener requests that play by themselves can break them.
- SoundExchange file: plays older than the kept listener figures count as 0 performances. The screen's notice mentions the reach, the file does not.
- Report paging can skip a play that started in the same millisecond as the last one of a page.
- The file stays reachable by its direct address, as the roadmap says.
- The `legal-reports` screenshots are older than the code (they read "in arow"; the current screen reads "back to back").

## Screens
Looked at the builder's screenshots and my own renders (phone 375 and desktop 1280): the Rights part in the Library, before and after taking a track off, and the settings, play limits and reports on the Modules page. Nothing overflows; the layout matches the other module screens.

## Fixes after this review
- A track off the air is left out of the song request list, cannot be requested, and a waiting request for it can no longer be queued (it can still be removed).
- The Library list and the track form mark it; the studio's track list leaves it out. Putting it back still needs the Legal module on, which the track form says.
- The play limits text names listener requests.
- At bac2659: the desktop table was 6px too wide with the mark. The mark now reads "Off air", and a browser test measures the table with a track open.
