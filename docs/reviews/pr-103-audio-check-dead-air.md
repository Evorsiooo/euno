# Review: PR 103, Audio check and dead-air protection

Head `eb9f594`. 2026-12-22.

## Verdict: PASS with warnings

Merge once CI is green.

## Fixed
- **B1:** the chosen input now opens, and an unplugged one falls back to the default. VERIFIED (Chromium, three fake inputs and a missing one).
- **W1:** the Studio defaults note is current.
- **W2:** Audio check does not open the microphone during a show.
- **W3:** a microphone that will not open has its own message.

## Warnings left
- **W4.** An admin can set "too low" above "too high".
- **W5.** The starting numbers are written twice (server and Studio).

## Checks
- Typecheck and ESLint pass. Unit tests: 1225 passed, 1 skipped. Live, settings and layout specs: 134 passed (Chromium).
- Merges cleanly with main. CI: browser tests (Chromium, WebKit) still running.
- Not tried on phones or Safari.

## Roadmap
"Dead-air protection" ticked: fine. "Audio check" stays open (leveller and compressor not built).

## First review (fbb7ce4): BLOCK
Choosing another input did nothing in Chromium.
