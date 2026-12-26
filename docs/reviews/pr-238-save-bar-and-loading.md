# PR 238: one save bar, faster loading, small fixes from testing

Testing notes 4, 5, 6, 9, 17 and 18. Reviewed 2026-12-26 by a fresh read-only reviewer, in rounds, until it passed.

**Verdict: PASS**

## Found and fixed

- VERIFIED: a missing built file was answered with the app page and kept for a year as immutable. Caching is now one day, then reused while checked again. The Worker cannot catch this: with a `run_worker_first` list such requests never reach it.
- VERIFIED: the rights form's unsaved typing was lost without a question. It is now guarded.
- VERIFIED: with two guards, Back could leave without asking. Guards are now a list; the newest asks, once.
- VERIFIED: after agreeing to leave, a later menu click asked again about a closed track.
- VERIFIED: one form that could not be saved disabled Save for the others; sending a test webhook showed "Saving".
- VERIFIED: a failed save's message could be out of sight; it is now brought into view.

## Accepted

- INFERRED: a browser holding a wrong copy of a built file can keep it for up to a day.
- INFERRED: on Playlists at desktop width the bar covers the foot of the two panes until the page is scrolled on.
- VERIFIED: on a new playlist the bar shows at once.

## Not checked

- UNKNOWN: load times on the live site, and whether Smart Placement moves a quiet station; both need a redeploy.
- The browser test `phase5-accessibility` for `/admin/schedule` (colour contrast) also fails on `main` locally.
