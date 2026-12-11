# Review: PR 30, tab ownership, studio snapshots, CORS and body cap

Independent read-only reviewer (fresh agent, no writer history), run on the first commit of the branch. Result: **PASS, no BLOCK, 9 WARN.** The reviewer ran typecheck and four test files; it did not run e2e or the full suite. CI and the author's local run cover those (see the PR).

## Fixed after the review
- A tab closed while its lock request waited could still take the lock and silence the other tab. Now the request is skipped (test added).
- A late answer to an older lock request could make a tab yield wrongly. Each request now has an id (covered by the same driver).
- A `GET` or `DELETE` declaring a large `Content-Length` got 413; the size check now applies only to methods with a body (test added).
- Tests added for 403, 429 and 500 answers carrying the cross-origin headers.
- The idle guard comment now says the host must keep ticking while paused.
- Roadmap now says nothing calls the tab driver yet, and the host must send `fade_done`.

## Left open, on purpose
- The route layer reads the policy twice per request; the closed fallback inside `registerRoutes` holds a literal that is only used for header decisions (commented).
- The `http` size floor (4,096 bytes) does not stop one `PUT` that is itself larger (for example 30 long origins). The admin sends fewer origins first.
- Removing an origin from the allow-list takes effect at once; if an admin screen is ever served from another site, removing that site blocks it. Phase 3 should account for it.
- `applyAtUtcMs` is not required to be non-decreasing across `seq`; the snapshot follows `seq`. The Phase 4 studio route decides the rule.
- `yielding` stays "may play" until the host reports `fade_done`; a re-claim during a fade has no command to cancel the fade. Phase 3 host work.

## Checks recorded
Mutation score 89.38% (break threshold 70). WebKit e2e not run locally.
