# Review: PR 35, tempo matching

Independent read-only reviewer (fresh agent, no writer history). First pass: **FAIL, no BLOCK, 3 WARN.** After the fixes, a second fresh reviewer: **PASS, no BLOCK, no WARN.** Neither reviewer ran the real-device checks; neither ran the whole test suite (the writer did).

## Fixed after the first review
- The planner counted the overlap in wall-clock time where it needed media time. `incomingFadeEndMs` and the cue bound now count the extra media a faster incoming track uses (test added; one old expectation corrected).
- The hold came only from the previous item in the list, so a timeline without that item would play the track at the wrong position. The server now sends `tempoHoldMs`; the previous item is used only when it is absent (tests added; ADR and roadmap say so).
- The test host kept ramp timers running after a deck was released. They are cleared on release, and the ADR says the host drops a ramp then.
- Comment in the test host reworded: the real player must check `preservesPitch`.

## Left open, on purpose
- A sent `tempoHoldMs` is trusted (only clamped to the item length), as the server computes it once.
- Nothing builds a timeline yet (Phase 4 step 3); the roadmap lists what that builder must pass (`tempoHoldMs`, the tempo range, `transitions.tempoReturnMs`).
- A late preload (after the item's start) relies on the host applying a ramp whose start is in the past; the test host does, but no test covers that command order.
- Real-device checks (ADR 0001 decision 9) are UNKNOWN until run. No doc calls tempo matching verified.

## Checks recorded
Mutation score 89.37% over the whole scope (break threshold 70), 89.18% on the files touched after the review. 580 unit tests and 7 Chromium browser tests pass locally. WebKit e2e not run locally.
