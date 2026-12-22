# Review: PR 110 (public player and embed)

## Re-check at `fa97a9c`: PASS with warnings

- Double click on Close: fixed. Close, double click, Escape and Back all stay on the right screen, also on a second opening. VERIFIED in Chromium.
- Main merged; now playing keeps both pause rules (code, tests).
- "Off-air re-checks" is unticked and the sentence corrected. The other eight ticks are fine.
- The earlier warnings still stand (up to 10 minutes to notice the station is back; "Finish setup" whenever nothing is on air).
- Typecheck, lint, DB bundle check pass. 1282 unit tests pass (1 skipped). Player, embed, Live page and keyboard browser tests pass in Chromium (161). Merges cleanly with main, #111 and #112.
- CI: unit, lint, build pass. E2E Chromium and WebKit still running. Merge only once they are green.

## First review (history)


Head `d01ad78`. Independent, read-only.

**Verdict: BLOCK** (small fixes).

### Block

1. **Double-clicking Close on Now playing also leaves the current screen.** Both clicks call `history.back()`. From Schedule it lands on Home; if the station was the first page opened, it would leave the site and stop the music (the last part is INFERRED). VERIFIED in Chromium. Escape twice is fine.
   Fix in `use-now-playing-history.ts`: call `setOpen(false)` before `history.back()` (VERIFIED with a temporary edit, then reverted). Add a test.
2. **The branch conflicts with main** (`worker/autoDj.ts`, because #109 merged), so CI has not run on this head at all. When resolving, `worker/autoDjNowPlaying.ts` must keep #109's two rules: use `playableItems(state)`, and say "auto_dj" with no track while paused.

### Roadmap ticks

Do not tick **"Off-air re-checks keep open pages inside the free plan"** yet. A page where the listener pressed Play still asks every 10 seconds after the station goes off air (about 8,600 a day per page). VERIFIED: 10 timeline requests in 100 seconds. Only pages that never pressed Play back off. This was already so before the PR. Either slow these down too, or leave the box open and correct the "about 150 times a day" sentence.

The other eight ticks match the code and tests (the Back box once block 1 is fixed).

### Warnings

- A visible page that is off air can take up to 10 minutes to notice the station is back (admin setting).
- Admins see "Finish setup" whenever nothing is on air, even on a fully set up station.
- The embed reads the schedule once even when its tab is hidden.
- With #108 also open: `INTEGRATING.md` conflicts between the two.

### Checked

- Typecheck, lint, DB bundle check pass. 1267 unit tests pass (1 skipped). Player, embed and keyboard browser tests pass in Chromium (122).
- Outside sign-in (#108) still lands on the right screen with both branches combined, although the player now also reads the session.
- UNKNOWN: WebKit, phones, the embed inside another site.
