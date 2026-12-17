# Review: PR 68, Phase 4 step 3 part A (browser player engine)

Reviewer: independent, read-only. Head `56a093d`. Date 2026-12-16.
Verdict: **PASS with warnings** (no blockers).

## What was checked
- Full diff (10 files, +1153): `deckHost.ts`, `playbackSession.ts`, `mediaSession.ts`, `playerSettings.ts`, `playerGroup.ts`, `groups.ts`, roadmap line, 2 unit files, 1 e2e file.
- CI on `56a093d`: all 6 jobs green, including E2E (webkit) and E2E (chromium). VERIFIED (GitHub check runs).
- Local, on the PR head: `tsc --noEmit` clean, `npm run lint` clean, the 2 new unit files pass (14 tests). VERIFIED. (Full suite and e2e not re-run; CI covers them.)
- No FTN mention, no session link, no co-author line in the diff or the commit messages. VERIFIED (grep).
- No migration in this PR, so numbering and `db:bundle` do not apply. VERIFIED.
- No new route, so no authz matrix change. The `player` group is public and read-only through the existing `GET /api/station-settings`. VERIFIED by reading `playerGroup.ts` (`defineGroup("player", "public", ...)`).
- Nothing hardcoded: every timing comes from the `player` group or the machine config; bounds in the group are safety limits only. VERIFIED.
- User-facing text: no UI strings in this part (screens are part B). VERIFIED.

## Findings

**W1 (warning, VERIFIED by reading + grep): tempo matching is not switched off where the device cannot keep pitch.**
Roadmap step 10 says the player must report `allowTempoMatch` false where `preservesPitch` is missing. `PlaybackSessionOptions.canPreservePitch` is passed to `DeckHost`, whose only use is the getter `tempoCapable`, and nothing reads that getter. The machine's tier (`allowTempoMatch`) is never changed from the session. So on such a device the machine still plans tempo changes and the host sets `playbackRate` with pitch shifting. Neither unit nor e2e tests cover `canPreservePitch: false` (both pass `true`). Fix: feed the flag into the machine's tier at creation (or an event), and add a test for `false`. Acceptable to land in part B only if the roadmap line says so; today the roadmap and the PR body imply it is handled.

**W2 (warning, VERIFIED by reading + grep): requests have no timeout.**
CONTRIBUTING requires an explicit timeout and abort path on every request. `PlaybackSession` creates an `AbortController` per request (abort on close, good) but never aborts on a timer. `playerSettings.ts` reads `requestTimeoutSeconds` from the `station` group, but nothing uses it. A hung schedule or clock request stays open until close. Fix: wrap each request in a timeout using that setting, or state that the injected sources must do it and test that. Either must be in part B at the latest.

**W3 (warning, INFERRED): overlapping clock and schedule reads are not de-duplicated or ordered.**
`resync_clock` and `request_timeline_refresh` each start a new request; `loadTimeline` also calls `syncClock` when the clock is missing. Two in flight can answer out of order, and the older answer can overwrite the newer clock anchor. The machine has refresh cooldowns, which limits this, but a sequence check (or a single in-flight request per kind) is the repo's own rule ("race and leak safety"). Low risk; no test for it.

**W4 (warning, VERIFIED by reading): two copies of the starting values.**
`PLAYER_FALLBACK` repeats the seeds of `PLAYER_GROUP` (7_200_000, 300_000, 15_000, 400, 50). The comment says they must match, but nothing tests it, unlike the `station` group, which has one home (`core/station/defaults.ts`). They can drift apart silently. Fix: one shared constant, or a test that compares them.

**W5 (minor, VERIFIED by reading): `applySettings` only updates the idle prompt and the machine numbers.** `deckPreRollMs`, `rateRampStepMs` and `idleCheckIntervalMs` are fixed when the session is created. The doc comment on `applySettings` does not say so. Acceptable, but say it in the comment.

**N1 (note, VERIFIED): `close()` is sound for timers.** It sends `user_pause`, whose `stopAll` emits `pause_deck` and `release_deck`, which clear the deck start and ramp timers; then it clears the wake and idle timers, aborts requests and removes the page listener. It does not remove the element event listeners or close the audio context (the elements and context are owned by the caller). Fine for one session per visit; the caller in part B must own that cleanup.

**N2 (note, VERIFIED): audio unlock is inside the gesture.** `play()` dispatches `user_play` synchronously, and the machine's `unlock_audio` command calls `context.resume()` in the same call. OK.

**N3 (note, UNKNOWN): real devices.** Audio Session, Media Session and the WebKit position quirk with a changed rate are not exercised on real phones or real Safari. The PR and roadmap already say so.

## Spec check
Matches roadmap Phase 4 step 3 part A, ADR 0001 decisions 7 and 9 (tab ownership not wired yet, stated), and ux-spec 3.1 (no screens in this part). The roadmap "Not built" list is accurate except that W1 implies something that is not done.

## Verdict
PASS with warnings. Merge is fine once the builder either fixes W1 and W2 or writes them into the roadmap as open work for part B. W3 to W5 are cheap and worth doing in the same change.

## Follow-up by the builder (after the review)

- W1 fixed: the session now tells the machine `allowTempoMatch: false` when the device cannot keep pitch. Test: `tests/app/playerSession.test.ts`.
- W2 fixed: every read has the station's time limit and ends when the session closes, even if the read ignores its cancel signal. Test: same file.
- W3 fixed: a newer clock or schedule read wins; an older answer that arrives late is dropped.
- W4 fixed: `tests/app/playerSettingsMatch.test.ts` fails if the fallback values drift from the `player` group's starting values.
- W5 fixed: the comment on `applySettings` says which values are read once.
