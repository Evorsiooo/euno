# PR 116 review: one playing tab, clock sampling, browser engine, settings

Head `b44a4703f5b6b9e52a669d102e64d45ce2c58557`. Independent, read-only.

## Verdict: PASS with warnings

No blocker. E2E (Chromium and WebKit) on CI was **still running** when this was written; merge only once both pass.

## Checked (VERIFIED, run at this head)

- `tsc`, `eslint`, `db:bundle:check` clean. Unit tests: 1300 passed, 1 skipped. No new migration.
- Player, embed and settings browser tests in Chromium: 50 passed.
- Merges cleanly with `main`. CI: typecheck, unit tests, build pass.
- Two real tabs in Chromium: the old tab fades from 1 to 0, pauses, and gets its volume back. Repeated switching ends with only the last tab playing, one lock held.
- Audio suspended and resumed from the page (stand-in for a call): the music stops, then picks up again.
- No outside names or session links in the diff.

## Warnings

1. **VERIFIED. A newly opened tab never fades in on its first Play.** Only the old tab fades. Probe: the new tab's volume stayed at 1 through the switch. The tab channel is made with the session, on the first press, so the tab has heard no earlier claim and `onLockGranted` asks for a 0 ms fade. The roadmap line says "the old tab fades out while the new one fades in". Either fix it (open the channel earlier, or ask `navigator.locks.query()`), or correct that line.
2. **VERIFIED (merge check). Conflicts with PR 115** in `playbackSession.ts`. Whichever merges second has to resolve it and run the checks again. With both in, a pad already playing carries on after its tab yields (PR 115 warning 1 covers the fix).

## Small points (read in code)

- The tab fade time is read once, when the session is made. Settings that arrive after the first Play do not change it.
- Each clock sync is now 3 requests (about +24 an hour per listener at the 5 minute resync). If every answer is slower than the limit, or fails, Play waits for all 3.
- A stall that recovers by itself, without a reload, does not restart the "healthy run" timer. Stall recovery normally reloads, so this is unlikely to matter.

## Roadmap boxes the PR ticks

All are supported by the code. Media Session and `audioSession` were already on `main`. Fix the "new one fades in" wording (warning 1). Phones are untried.

## Not checked

Phones, Safari, Firefox, WebKit locally.
