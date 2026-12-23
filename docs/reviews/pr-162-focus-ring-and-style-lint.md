# PR 162 review: focus ring and backdrop tests, inline style lint

## Re-check: head `eb6fb5a`: PASS (merge once CI is green)

The focus ring now shows on the save bar in light and dark (VERIFIED in the browser: ring is the `ink-fg` colour on the `ink` bar), and the test covers it. tsc, eslint, stylelint clean; token and architecture tests pass; merges cleanly with main. CI unit passed; typecheck, build and E2E were still running. The two small lint-rule notes below stay, not blocking.

---

## First review
Head `1482a063e3274a8e7598a05644c67ee3b27a8636`. Read-only review.

## Verdict: BLOCK (one fix)

**The focus ring is invisible on the save bar.** VERIFIED on the running screen, light and dark. The bar is filled with `ink`, and `focus` is the same colour as `ink` in both themes (1:1). Tab to "Discard" or "Save changes" and nothing shows. The bug is older than this PR, but this PR says the ring keeps 3:1 "on every fill around a control" (test comment, roadmap note), and the test leaves `ink` out of its list.

Fix: give controls inside the save bar a ring in `ink-fg`, and add that pair to the test. Then the claim is true.

## Warnings

- The lint rule also refuses plain numbers that are not sizes, such as `opacity: 0.5` or `zIndex: 2` (read in the rule). Its message speaks of colours and sizes only.
- The rule does not catch `vw`, `vh`, or named colours outside its short list (read in the rule). It is a guard, not complete.

## Checked

- Timetable change is the same size on screen (spacing is 4 px: half is 2 px, 14 times is 3.5 rem).
- Roadmap notes: built CSS still has `light-dark()` (VERIFIED, 31 uses); 3 clock readings and 5 minutes are the shipped settings (VERIFIED).
- tsc, eslint, stylelint clean; app and architecture tests 361 passed; merges cleanly with main; no banned names; author Evorsiooo.
- CI: build passed; typecheck, unit and E2E were still running.

Looked at: the save bar with the focused button, light and dark, 1280 px. No other visible change in this PR.
