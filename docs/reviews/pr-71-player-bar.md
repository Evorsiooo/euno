# Review: PR 71, Phase 4 step 3 part B (Player bar and Now playing)

Reviewer: independent, read-only. Head `d1e5f10`. Date 2026-12-17.
Verdict: **PASS with warnings** (no blockers), once the two E2E jobs finish green. At review time Typecheck/lint/styles, Unit tests and Build were green; E2E (webkit) and E2E (chromium) were still running (UNKNOWN until they finish).

## Checked
- Full diff (12 files). `tsc --noEmit` clean, `playerWording` tests pass (3). VERIFIED.
- Screenshots read: bar light 375, Now playing dark 1280 (all 8 exist in `euno/screenshots/phase4-player/`). Layout is clean, 48 px main button, green accent per the approved look. VERIFIED.
- No FTN mention, no session link in code or docs. Wording is plain and generic ("Offline. We will reconnect when you are back."). VERIFIED.
- Persistence: bar sits in the Public shell slot, outside the changing page; e2e proves play survives a route change. VERIFIED by reading the spec (result pending CI).
- Audio unlock: the session and `AudioContext` are created inside the press handler. VERIFIED by reading `toggle`/`ensureSession`.
- Nothing hardcoded except UI words; no new route, migration or settings.

## Findings
**W1 (VERIFIED by reading): the system media controls are rebuilt every second.** `useView` builds a new `media` object on every render, and `PlayerBar` re-renders every second while a track is on air (`useSecondTick`). The `useEffect` depends on `info`, so every second it runs `detach` (metadata null, state "none", handlers cleared) and then `attach` again. On a lock screen this can flicker or drop the controls. Fix: memoise `info` on title/artist/album/cover, or keep the tick out of `PlayerBar`.

**W2 (VERIFIED against ux-spec 3.1): parts of section 3.1 are missing and the roadmap "Not built" list does not say so.** Missing: "Back closes Now playing (adds one history entry)"; the audio quality choice (Auto, Full, Lite); a "Try again" button in the bar (only in Now playing, and not after "the station's give-up time"); the quiet "Finish setup" link for a signed-in admin on the empty bar. Either build them or add them to the roadmap list as open.

**W3 (VERIFIED): thin tests.** No test for the idle prompt dialog (Keep listening, Stop, Escape = pause), the failed/"Try again" state, the media session wiring, or the disabled bar with no source beyond one e2e. `wording.ts` is covered; `runtime.ts` and the UI states are not.

**W4 (INFERRED): Escape or the close button on the idle prompt pauses the sound** (`onOpenChange(false)` calls `pause`). Matches "Stop" in the spec, but an accidental Escape stops the radio. Acceptable; confirm that was intended.

**N1 (note): `canPreservePitch` is `"preservesPitch" in HTMLMediaElement.prototype`.** Older Safari only has the prefixed name, so tempo matching stays off there. Safe direction. UNKNOWN on real devices.

**N2 (note): `runtime.ts` keeps one module-level session and never closes it** outside tests. Intended (one per visit). Fine.

## Verdict
PASS with warnings. Merge when CI is green. W1 is cheap and worth fixing now; W2 needs either work or a roadmap line.

## Follow-up by the builder

- W1 fixed: the media info is memoised on its text, so the lock-screen controls are not redrawn every second.
- W2: the missing ux-spec 3.1 items are listed as open work in the roadmap (step 3, Part B).
- W3 fixed: e2e tests for the idle question (appears, answered, unanswered pauses), the offline wording and the system media controls.
