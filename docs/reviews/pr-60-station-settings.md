# Review: Station settings (PR 60, Phase 4 step 1 part F1)

Independent read-only review by a fresh reviewer with no earlier context. Verdict: **PASS WITH WARNINGS, no BLOCK.**

Run by the reviewer (VERIFIED): `typecheck`, `lint` (layer rules hold), the three new test files. Not run by the reviewer: Playwright, mutation tests (the author ran the new browser specs in Chromium; WebKit runs in CI).

Confirmed (VERIFIED by reading): the group is public and holds only a name, a tagline, a time zone and a time limit; saving needs a site-wide admin (401, 403 tested) and is audited without values; the text is shown only as React text (no raw HTML, the tab title is a plain string); bounds hold on the server (name 1 to 80, tagline 0 to 160, zone checked, time limit 1 to 120, unknown fields refused); layers hold; no FTN mention; texts are plain and vague.

| # | Level | Finding | Result |
|---|---|---|---|
| 1 | WARN | After a save, the browser's stored answer could bring back the old name | Fixed: the read after a save bypasses the stored answer; test |
| 2 | WARN | `AbortSignal.any` and `AbortSignal.timeout` are missing in older phone browsers (support UNKNOWN, not checked) | Fixed: `app/entities/session/requestLimit.ts` builds the limit by hand (an abort controller and a timer, cleared when the request ends); tests |
| 3 | WARN | The shared read had no time limit, and an older read could finish after a newer one | Fixed: it uses the station's own limit, a newer read cancels the older, and a failed read keeps the values (tests) |
| 4 | WARN | Weak tests (a loose time bound, nothing on the shared read, bounds not pinned) | Fixed: exact-time tests with fake timers, `tests/app/stationStore.test.ts`, boundary values on the server, the checklist item with only a tagline changed |
| 5 | WARN | The roadmap linked this file before it existed, and part A still called the client-settings read open | Fixed |
| 6 | NOTE | Free tier: one more cached public read per page load (5 seconds by default) | Accepted: it is the read the Public site needs anyway; not a hot path |
| 7 | NOTE | A brief flash of "Your station" before the read answers | Accepted, recorded in the roadmap |
| 8 | NOTE | Time zone names are stored as typed (case and offset forms pass the runtime check) | Accepted; UNKNOWN whether the Workers runtime has every zone, recorded in the roadmap |
| 9 | NOTE | The page has no unsaved-change protection or reset to defaults that the spec names for settings pages | Deferred: decided together with the other settings pages (F2 and later steps) |
| 10 | NOTE | The zone list was rebuilt on each key press; an alias read like the old constant | Fixed |
