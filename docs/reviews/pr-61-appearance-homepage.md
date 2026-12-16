# Review: Appearance and Homepage settings (PR 61, Phase 4 step 1 part F2)

Independent read-only review by a fresh reviewer with no earlier context. Verdict: **PASS WITH WARNINGS, no BLOCK.**

Run by the reviewer (VERIFIED): `typecheck`, `lint` (layer rules hold), the new and related unit tests, `tests/app/tokens.test.ts`. Not run by the reviewer: Playwright, Stryker (the author ran the new browser specs in Chromium; WebKit runs in CI; `core/` is in the mutation run on main).

Confirmed (VERIFIED by reading): the accent numbers reach the page only as numbers through `String()`, the theme only from a closed list, and nothing renders the custom links yet; the server refuses `javascript:` and other kinds and trims before it checks; both groups ride on the existing public read (no extra request); saving needs a site-wide admin; layers hold; no FTN mention; texts are plain and vague.

| # | Level | Finding | Result |
|---|---|---|---|
| 1 | WARN | The roadmap linked this file before it existed | Fixed (this file) |
| 2 | WARN | No test could fail on the readability rule | Fixed: the rule is `accentIsReadable`, tested at the picker's range and shown to say no far outside it; the server wiring itself is covered only by the group definition (accepted) |
| 3 | WARN | The colour numbers were copied from `tokens.css` with nothing tying them | Fixed: a test reads `tokens.css` and compares every fill lightness and the label ink; another pins which fill is the weakest |
| 4 | WARN | The preview used raw colour numbers | Fixed: it uses the shared constants |
| 5 | WARN | The browser accepted a wider strength range than the server and never re-checked readability | Fixed: bounded by the same maximum, and a colour whose label is unreadable falls back to the starting one; tests |
| 6 | WARN | Nothing told the future Home how to render the links | Fixed: rule written in ux-spec 6.3 (plain text, check http or https again, `rel="noopener noreferrer"`) |
| 7 | WARN | After Remove, focus stayed on a button that then belonged to the next link | Fixed: focus goes to "Add a link"; browser test |
| 8 | WARN | The contrast number was in a live region and announced on every slider step; the disabled Save had no reason linked | Fixed: only the verdict is announced; Save points to it when disabled |
| 9 | NOTE | Link rules left open: addresses with a user name and password, no normalisation, control characters in labels | Accepted: nothing renders them yet; the Home rule above covers display |
| 10 | NOTE | Gamut: the maths clamps each channel; a browser may map out-of-range colours differently (blue hues at 0.17) | UNKNOWN, settled by a real-browser pixel check; the same method is used by `tokens.test.ts` |
| 11 | NOTE | The colour is applied after the public read, so a station set to Dark flashes light first | Accepted, like the station name; an inline start script would avoid it and is not built |
| 12 | NOTE | "Save disabled until changed", "unsaved changes protected on leave" and "Reset to defaults" (ux-spec section 6) are not built on these pages | Deferred to one change for all settings pages, recorded in the roadmap |
| 13 | NOTE | The limits 60 and 300 were repeated as literals | Fixed: shared constants |
