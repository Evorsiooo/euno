# Review: voice leftovers (Phase 2 step 3), Daily and LiveKit adapters, voice routes

Two independent read-only reviewers (fresh agents, no writer history). First review: **no PASS, 2 BLOCK, 11 WARN.** Second review, after fixes: **no BLOCK, 3 WARN** (below). Both ran typecheck, lint and the full test suite. Neither ran mutation testing or any real provider account.

## Fixed after the first review
- Stale docs said no voice route reported usage; rewritten, with the estimate and its limits stated.
- Ending or retiring a show deleted its row without checking the version, so a late cleanup could delete a newer show. Removal is now a compare-and-set, and rooms are closed only by the request that removed the row (tests added).
- A request that lost a save race left a provider room that no stored show referred to. Those rooms are now closed (test added).
- A failed room close is logged with the room reference, so an admin can clean up.
- The join retry count is the `voice.saveAttempts` setting; the route rate limits take their seeds from the `rateLimits` group.
- Unexpected errors are logged with name and message (server log only).
- A listener's save after a switch no longer extends the show's life.
- LiveKit tokens no longer carry `nbf`.
- Request shapes are labelled INFERRED in the roadmap and `multi-host.md`; the listener cost and the minutes-burning risk are documented.

## Fixed after the second review
- `end` could report success without ending a show that changed under it. It now retries and then answers "unavailable" (test added).
- ADR 0003 decision 7 now says room references live in `voice_sessions`; the stale "step 3" note in roadmap step 4 is corrected.

## Added after the reviews (owner decision, 2026-12-11)
- LiveKit also counts `voice.minutes` with a 5,000-minute seed preset (switch at 80%); its budget is the worse of minutes and people at once. Small change, covered by new tests; not re-reviewed separately.

## Left open, on purpose
- Anyone can ask to listen, and each ask counts a whole join, so a few visitors can use up the free minutes (documented; the per-listener cap is the Future-list item).
- Usage is an estimate (a join counts its whole life), and the peak metric can read high when two joins race. Both err toward switching early.
- The route rate-limit seeds are read when the app is built; the admin's saved values apply (as for the lease routes).
- No load test with many listeners; every listener join is one database read and one provider call.
- Nothing ran against a real Cloudflare, Daily or LiveKit account: the switch gap, real minutes against the estimate, and every request shape stay UNKNOWN or INFERRED until that run (roadmap, step 3).

## Checks recorded
- Typecheck, lint, 530 tests: pass locally after the last change. CI result: see the pull request.
- Mutation score on the new and changed voice files (`stryker`, voice files only, run 2026-12-11 after the last change): 82.99% (threshold 70). Lowest file: `providerHttp.ts` 69.23%. The full-repo mutation run is left to CI.
