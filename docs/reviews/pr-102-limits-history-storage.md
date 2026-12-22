# Review: PR 102, Limits and usage, History and Storage pages

Head `9a9d6c1`. 2026-12-22.

## Verdict: PASS with warnings

Merge once CI is green.

## Fixed (VERIFIED by reading and tests)
- **B1:** Limits shows storage used against its cap, with loading, error and empty states.
- **W1:** a voice row says "Move to backup at"; the switch and section texts say it moves voice.
- **W2, W3:** noted in the spec and the roadmap.
- **W5:** the plan dialog says unsaved changes are lost.

## Warnings left
- **W4.** "Test connection" checks from the server only; browser uploads can still fail (bucket CORS rule).
- **W6.** The number boxes on Limits say "whole numbers" but give no range.

## Checks
- Typecheck and ESLint pass. Unit tests: 1213 passed, 1 skipped. New page and layout specs: 125 passed (Chromium).
- Merges cleanly with main. CI: browser tests (Chromium, WebKit) still running.

## Roadmap
All five boxes this PR ticks can stay ticked.

## First review (266a1ca): BLOCK
The Limits page box was ticked but the page showed no storage.
