# Review: PR 89, connect the players to the timeline

Independent read-only review of head `649f48b`.

## Verdict: BLOCK (two fixes)

## Must fix

**B1. With real storage there is no sound (VERIFIED in Chromium with two real servers).**
The player routes each audio element into an `AudioContext` and never sets `crossOrigin`. Audio from another address then plays as silence, with no error. R2 and S3 public addresses are always another address than the app. Measured peak level: 0 with and without a CORS header on the file. After adding `el.crossOrigin = "anonymous"` before `el.src` in `deckHost.ts`: 0.37 with the header, 0 without.
Fix: set `crossOrigin`, and tell the person deploying that the bucket must allow `GET` from the site (CORS), in the setup docs or checklist. The line in `deckHost.ts` is older than this PR, but this PR is what connects real audio. Add a browser test with the file on a second origin that checks sound comes out.

**B2. One failed look while off air turns Play off until the page is reloaded (VERIFIED with a throwaway test).**
`station.ts`: `look()` catches a failed read and does not schedule another look. If the station was off air, `onAir` stays false. Probe: empty, then one 503, then tracks on the timeline: only 2 reads ever, Play still off. Fix: in the `catch`, look again if off air (or always while off air). Add the test.

## Warnings

- **Reads while off air.** Every visible open page asks `/api/timeline` every 30 s, 2,880 times a day. Workers Free allows 100,000 requests a day, shared with everything else. About 35 pages left open all day would use it up (arithmetic). The pace is an admin setting.
- **"Still listening" in the embed appears silently.** A screen reader is not told. The station page uses a dialog.
- The settings are read once more by the player than the page already does (small).

## Checked

- Typecheck, lint, style lint pass; 1,128 tests pass (1 skipped); `db:bundle` gives no change.
- The embed and player bar browser tests pass in Chromium. WebKit not run here.
- CI: lint, unit tests and build pass; both E2E jobs still running at review time.
- Not checked: a real station, real bucket, real phone.

## Re-check of head `8f366d4`

**Verdict: PASS.** Merge once both E2E jobs are green.

- B1 fixed: `crossOrigin = "anonymous"` is set before `src`, and the multi-host doc says the bucket (R2 too) must allow `GET` from the site. The new browser test uses a real second server; it passes, and fails with the line removed (VERIFIED in Chromium).
- B2 fixed: a failed look while off air schedules another. Tested.
- The embed now announces the "Are you still listening?" question to screen readers.
- The read cost while off air is written in the roadmap.

Checks: typecheck, lint and style lint pass, 1,129 tests pass (1 skipped), the player, embed and keyboard browser tests pass in Chromium (run on `abad61a`; `8f366d4` adds only roadmap text). CI on `8f366d4`: lint, unit tests and build pass; both E2E jobs still running at review time. Still not tried: a real bucket, a real station, WebKit locally.
