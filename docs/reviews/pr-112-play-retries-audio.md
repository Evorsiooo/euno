# Review: PR 112 (Play asks for audio again while the browser has not answered)

Head `637e39c`. Independent, read-only.

**Verdict: PASS.** Merge once E2E Chromium and WebKit are green (still running).

## The changed test

The change is right. The old line "asks once while pending" described the bug. The new test is stricter: it asks on every press while unanswered, and checks that nothing more is asked once audio is ready.

## Checked

- With the first two audio requests never answered, the button stays "Play" and the third press starts the music. VERIFIED in Chromium with a temporary test.
- Several late answers are harmless (same state). From code.
- An interrupted player (phone call) now offers Play instead of Pause, so one press resumes it. From code.
- Typecheck, lint pass. 1281 unit tests pass (1 skipped). Player and embed browser tests pass in Chromium (35).
- Merges cleanly with main and with #110.
- UNKNOWN: whether this is the cause of the flaky WebKit test.
