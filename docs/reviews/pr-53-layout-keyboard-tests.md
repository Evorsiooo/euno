# Review: Phase 3 part 3, layout and keyboard browser tests (PR 53)

Independent read-only reviewer (a fresh agent with no chat history, given the spec and the workspace). It ran the checks itself and tried to break the tests.

## Verdict: PASS (3 WARN, all addressed; no BLOCK)

**Ran (VERIFIED by the reviewer, commit a703a38):** typecheck, eslint, stylelint, `npm test` (710 passed, 1 skipped), and the two new specs in Chromium and in WebKit (133 passed each, no failures, about 28 runs with no flaky result seen).

**Deliberate defects (each applied alone, then restored):**

| Defect | Caught |
|---|---|
| 600 px wide block | yes |
| text clipped by `overflow-hidden` | yes |
| two overlapping siblings | yes |
| 30 px high button | yes |
| phone menu stays open after a choice | yes |
| dialog without focus trap | yes |
| dialog without focus return | yes |
| focus ring rule emptied | yes |
| `outline-none` on Button | yes |
| skip link removed | yes |
| menu entry out of the Tab order | yes |
| reduced-motion override removed | yes (by one test only) |
| table wrapper made unfocusable | **no** |

## Findings and what was done

| # | Finding | Result |
|---|---|---|
| WARN 1 | No test covered the table keyboard fix (the missed defect above). | Fixed: a test checks that the table region is named, is focusable and really scrolls at 320 px. The author removed the `tabIndex` again and WebKit failed the new test (VERIFIED). |
| WARN 2 | The 48 px test could pass with any button; 44 px checks ran in light only, on 3 pages. | Fixed: it measures the main-action button (48) and a regular one (44); the 44 px checks now run in light and dark, at 320 and 768, and again with 60-character labels. |
| WARN 3 | Tab order ran only at 375 and 1280; overlays only in light; keyboard tests have no stress text; the focus-ring check does not measure ring contrast. | Tab order now runs at 320, 375, 768 and 1280. Overlays in dark, stress text in keyboard tests and ring contrast stay uncovered and are listed in the roadmap as not covered (the ring colour is checked in the unit test `tests/app/tokens.test.ts`). |
| NOTE | The roadmap Progress line is one long paragraph. | Kept; it is the single place the list lives. |

The reviewer also confirmed: no session link, no "Requested by" line and no outside product name in the diff; the docs state their limits (8 px spacing, screen reader, real phone, Firefox).

**Not run by the reviewer:** mutation tests, the rest of the e2e suite, a real phone, real Safari.
