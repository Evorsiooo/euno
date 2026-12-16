# Review: setup checklist (PR 59, Phase 4 step 1 part E)

Independent read-only review by a fresh reviewer with no earlier context. Verdict: **PASS WITH WARNINGS, no BLOCK.**

Run by the reviewer (VERIFIED): `typecheck`, `lint` (layer rules hold), the two new unit test files. Not run by the reviewer: Playwright (the author ran the new specs and the Phase 3 layout and keyboard specs in Chromium; WebKit runs in CI).

Confirmed (VERIFIED by reading): the route needs a site-wide admin, has its own rate limit setting (`admin.setup.read`), is never cached and returns only ids and true or false; the "limits" check reads the real usage store and is recomputed on every read, so it cannot get out of step; one page load costs two small reads and nothing polls; layers hold; no FTN mention; texts are plain and vague.

| # | Level | Finding | Result |
|---|---|---|---|
| 1 | WARN | The roadmap linked this file before it existed | Fixed (this file) |
| 2 | WARN | No test for a failing check (503, not cached, no detail), for a missing usage service, or for the rate limit | Fixed: new cases in `tests/worker/setupRoutes.test.ts` |
| 3 | WARN | An empty list, or a list of only unknown ids, would read as "Setup is complete." | Fixed: such an answer is treated as an error; new unit test |
| 4 | WARN | Existing browser specs open `/admin` without answering the new route | Checked: Phase 3 layout, keyboard and account menu specs pass (they test geometry and focus, and show the error block) |
| 5 | NOTE | One failing check turns the whole answer into 503 | Accepted while there are two items; revisit when steps 2 to 4 add theirs (a failed check could then show as an error on its own line) |
| 6 | NOTE | The "admin" item is always done | By design: reaching the route needs an admin. Its hint says when it counts |
| 7 | NOTE | Focus is not moved after Try again; "Setup is complete." has no live region role | Accepted, low priority |
