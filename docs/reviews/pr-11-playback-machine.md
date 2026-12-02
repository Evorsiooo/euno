# Review of PR 11: playback machine rewrite (head d1f942c)

**Outcome:** changes needed. The should-fix findings F1 to F6 and the duplicate-id nit were fixed in the same PR (merged as 4fd7156). Not fixed, on purpose: F7 (idle-pause status over a manual pause), F8 (retry streak after a deck that moves once then stalls), the audio-clock claim for `schedule_transition` (now stated as not shown yet in the ADR). A second review of the fixes was not run.

Reviewer: independent, read-only. Nothing was edited, committed or commented on GitHub.
Scope: `core/playback/*`, `core/clock/time.ts`, `core/automix/transitionPlanner.ts` and `core/tiering/types.ts` changes, `tests/core/*`, `e2e/phase2-*`, and the doc edits.
Spec: ADR 0001 decisions 6 and 7, AGENTS.md, CONTRIBUTING.md, audit-core.md, audit-platform.md.

Labels: VERIFIED = read in code or reproduced by running the machine. INFERRED = follows from the code, not reproduced. UNKNOWN = cannot be decided from the repo.

## Verdict: changes needed

The structure is right and matches the spec: a pure reducer, one `isActive` answer, level-triggered `settle`, deadlines returned as `nextWakeMono`, generation ids, branded times, an exact fade time put in a command. Most audit blockers (C1, C2, C5, C7, C8, C10, C12, C13, D1 to D4) are fixed, and the old problems have tests that look at behaviour. No blocker was found, but there is one silent-failure gap and one request-volume problem that should be fixed first, plus doc contradictions.

Checks run (read-only): `tsc --noEmit` for both configs clean, `eslint` on the changed paths clean, `vitest run tests/core` 18 files / 127 tests pass. Playwright was not run (UNKNOWN for e2e, and WebKit in particular). `git status` stayed clean.

## Findings

### F1. No stall or drift watching while a fade is scheduled but not yet started (should fix, high). VERIFIED by running the machine
- `core/playback/steps.ts:131` (`fadingStep`) and `core/playback/deadlines.ts:82`.
- `prepareNext` schedules the fade as soon as the standby deck is ready, which with the default 90 s preload lead means up to about 90 s before the boundary. From then the transport is `fading`. `fadingStep` only checks that the schedule is unchanged and whether the fade has ended. The stall check, drift check and lookahead live only in `playingStep`, and the deadline for `fading` is only the fade end.
- Repro: two tracks, standby ready at 1.4 s, outgoing deck reports one position and then nothing. Waking every 2 s for 50 s keeps the transport at `fading` with status `playing` and emits nothing. The same deck with no next item goes `recovering` after 8 s.
- Effect: a zombie outgoing deck (silent, no error event) is not detected for up to about 90 s, and drift is not corrected. This is the "detect zombie states" rule in AGENTS.md, and the new tests do not cover it.
- Fix: run the stall and drift checks on `from` while `now < startsAt`, or schedule the fade only inside a short window before the boundary (keep the preload early and the fade command late). Add a test with a stalled outgoing deck during the pre-fade window.

### F2. In a throttled background tab, every wake looks like a suspend and triggers network requests (should fix). VERIFIED (probe), design conflict INFERRED
- `core/playback/housekeeping.ts:51` (`recoverFromSuspend`), `deadlines.ts:113`, ADR 0001 decision 6 (Preload and Failures bullets).
- The machine asks for a wake every `suspendGapMs / 2` (2.5 s) while active. If a host wakes only once a minute, which is exactly the case the ADR gives for the 90 s preload, each wake is a gap over 5 s. Each one emits `resync_clock` (`suspend_gap`) and a `request_timeline_refresh` (`wake_resync`), and forgives every stall timer. Probe with wakes at 60 s, 120 s, 180 s: three clock plus three timeline requests, one per minute per background listener.
- `flushDueRefresh` (`housekeeping.ts:22`) ignores `timelineRefreshCooldownMs`, so the cooldown does not protect against this.
- Effects: per-listener control-plane traffic once a minute on a path the ADR describes as normal; the stall watchdog is switched off whenever wakes are sparse. This works against the AGENTS free-tier and stampede rules (those are about hot-path reads; a cacheable timeline GET may be acceptable, so severity depends on how the host implements it).
- Fix options: gate suspend detection on a signal other than gap size (for example a monotonic-vs-wall-clock jump the host reports, or a visibility event), or make the forgiveness and refresh apply only when the gap far exceeds the throttle the ADR expects (several minutes), and route the refresh through the cooldown.

### F3. Paused or stopped listeners still cause requests on `woke` (should fix, low). VERIFIED (probe)
- `core/playback/handlers.ts:145` (`onWoke`), `settle.ts:46` (`flushDueRefresh` runs before the `isActive` check), `deadlines.ts:104`.
- After `user_pause`, a `woke` emits `resync_clock` and, about 3 s later, `request_timeline_refresh`. A paused tab that becomes visible costs two requests it does not need. `onWoke` should do nothing unless the machine is active (or `isActive` becomes true later and the refresh happens on play).

### F4. Outgoing-deck error before the fade starts hands over to a deck that should not be playing yet (should fix, low). VERIFIED (probe)
- `core/playback/handlers.ts:82` to `97` (`onDeckError`, second `fading` branch).
- The branch assumes the fade has begun. In the pre-fade window an error on the outgoing deck releases it and sets the transport to `playing` on the incoming deck. Then `needsResync` fires (the incoming item is not "current"), the machine reloads the current item at once, drops the preloaded standby deck, and goes through `startCurrent` with no backoff and no `retryStreak` change. In the probe the state ended as `loading` on A.
- No `cancel_transition` is emitted for the pending host timer; the generation in the command is the only protection (INFERRED: the command docs do not say hosts must drop stale generations).
- The existing test "a failing outgoing deck hands over to the incoming one" only runs after the boundary. Branch on `serverNow >= startsAtUtcMs`: before it, treat it like a normal active-deck failure (`recover`).

### F5. ADR says a system-paused deck is "shown as paused", but the status is `idle` (should fix, doc). VERIFIED
- ADR 0001 decision 6, Failures bullet; `core/playback/handlers.ts:48`, `status.ts`.
- `deck_paused` sets `wantsPlay=false`, so status is `idle`. `PlaybackStatus` has no value for "paused by the system". The tests and the e2e spec assert `idle` and say so. Either add a status or reword the ADR ("treated as a listener pause").

### F6. ADR says the idle guard has no AFK state of its own; both the machine and the guard still do (should fix, doc). VERIFIED
- ADR 0001 decision 6, Idle guard bullet; `core/playback/types.ts` (`intent.afkPaused`), `core/playback/afkGuard.ts:19-23` (`isPlaying`, `autoPaused` still there).
- The audit asked for one owner (D7). The machine keeps `afkPaused`; `afkGuard.ts` is unchanged by this PR and keeps its own copy. Reword the ADR to match what exists, and list the guard merge as open work, or finish it.

### F7. `afk_pause` overrides a user pause in the status (nit). VERIFIED by reading
- `core/playback/status.ts:14`. `afkPaused` is checked before `wantsPlay`, so a listener who paused by hand and then got an idle pause is shown `paused_idle`. Low impact.

### F8. Retry streak resets on any single position change, so a flapping deck never reaches `failed` (nit). INFERRED
- `core/playback/handlers.ts:65` (`onDeckProgress`). A deck that plays one tick then stalls is retried forever at the base delay plus the 8 s stall wait. Consider resetting after a minimum healthy run.

### F9. Machine marks the incoming deck as `commandedPlaying` when the fade is scheduled, not when it starts (nit). VERIFIED
- `core/playback/transitions.ts:64`. A `deck_paused` on the standby deck in the pre-fade window is then treated as a listener pause (probe: intent flips to `wantsPlay=false`). Also `lastAdvanceAtMono` for it is `null` until the fade ends (`steps.ts` `fadingStep`), and the `onDeckError` hand-over path never sets it, so that deck has no stall watchdog in that path (INFERRED, follows from the code).

### F10. Contract gaps in the timeline and commands (nit). INFERRED
- `parseScheduledTimeline` (`timeline.ts`) does not reject duplicate `itemId`; `itemAfter` and `itemById` look up by id, so duplicates would confuse the fade logic.
- The timeline contract does not say the server must include the item currently on air. If a refreshed timeline omits it, the machine stops and goes idle (probe). Say so in the comment, or in the ADR timeline bullet.
- `load_deck` does not state that the host must reset `playbackRate` for a reused element; the machine resets its own `rate` to 1 (`decks.ts` `emptyDeck`) and emits no `set_deck_rate`. In practice `release_deck` plus `load()` resets it (the e2e host does this), so UNKNOWN for other hosts.
- `schedule_transition` is documented as "run on the audio clock". The e2e reference host runs it with `window.setTimeout` (`e2e/phase2-playback-browser.spec.ts`, `schedule_transition` case). The ADR claim is not demonstrated anywhere yet; say that in the ADR or in the e2e comment.

## Correctness against the spec (checked and fine)
- Purity: reducer reads no clock; `now` always comes from the event. VERIFIED.
- Level-triggered settle: `settle.ts` runs housekeeping then transport steps until stable (cap 4). Property test checks `nextWake > now` and bounded retries. VERIFIED.
- Deadlines mirror conditions in `settle` (`deadlines.ts`), with a `now + 1` floor. VERIFIED, and `playbackDeadlines.test.ts` pins each one.
- Generation ids: `isCurrentGeneration` guards ready, progress, paused and error; ids unique per load (property test). VERIFIED.
- Late cut: `lateFadeToleranceMs` 250; late means `fadeMs 0`, `hard_cut`, start position taken from the current server time (`transitions.ts:55`). Test at 60 500 vs 60 250 is a real boundary test. VERIFIED.
- Position age: `observedPositionNow` extrapolates by age and rate (fixes C5); sparse-report test checks no nudge. VERIFIED.
- Planner: one shared `resolveTransitionExecution`; out-of-range tempo ratio is no longer reported as beatmatched (fixes C6); `cut` renamed to `hard_cut` for the tier mode (N5). Studio `"cut"` remains for the DJ crossfader, so the two meanings are now distinct names. VERIFIED.
- Suspend: gap-based forgiveness works for the single-suspend case and is tested (see F2 for the throttled case).
- Failure/recovery: standby failures bounded (2), active failures go through backoff then `failed`, `user_play` clears `failed` and the streak. VERIFIED by tests and reading.

## Test quality
- Good: `Sim` (`tests/core/support/playbackSim.ts`) is a behavioural fake host with a simulated clock, throttling and measured silence; the gapless property test checks audible silence rather than commands. Expected gains in the fade test are written out independently (`10^(6/20)`), not from production helpers. Names say what is promised; one scenario per `it`. This addresses the audit's test-theater finding.
- Weak: `Rig`-based tests (`playbackStates`, `playbackFades`, `playbackFailures`, `playbackSteps`) assert internal state fields (`retryStreak`, `preloadFailure`, `lastClockResyncMono`, `slot.generation`). They will break on any refactor of state shape and say little about what the host sees. Prefer commands and `derivePlaybackStatus` where possible.
- Missing cases (each would have caught F1 to F4): stalled or drifting outgoing deck during the pre-fade window; sparse 60 s wakes counting requests; `woke` while paused; outgoing-deck error before the boundary; duplicate item ids.
- Error-message strings are asserted (`toThrow("...")` in `timeAndTimeline.test.ts`), which the audit called out as wording turned into API (nit).
- E2E: the new `phase2-playback-browser.spec.ts` drives real `<audio>` elements, real `online` events and a real 404, a real improvement over the hand-fed reducer. Gaps: no real `visibilitychange` or `AudioContext.suspend()` case (audit C4 asked for it); the drift test and playback test skip silently (`driftKind !== "skipped"`) when the browser blocks play, which is the kind of escape hatch the audit objected to; Chromium only run here, WebKit UNKNOWN. `e2e/chaosHelpers.ts` is still used by `phase1-geometry.spec.ts`, so keeping it is right.

## Docs
- Accurate: preload 90 s, standby at most twice, 250 ms minimal cap, -14 LUFS "tuning default", tab ownership marked as still old code, features.md and open-questions 9 and 10 match the code (beatmatch not executed; suspend clock behaviour UNKNOWN).
- Contradictions: F5 and F6 above. The ADR's "Preload ... first wake inside the window" sits badly with the suspend rule (F2).
- Formatting nit: ADR 0001 has no blank line between items 6 and 7 but one before 8 (`docs/decisions/0001-core-broadcast-architecture.md`, decision 7).
- The roadmap line "rewritten, awaiting CI and independent review" is status text inside a roadmap and will go stale; fine for now, but remove it on merge.
- `driftServo.ts` config comments still mention `loadedAtMonoMs` (the field no longer exists) and one doc-comment line runs long (nit).

## User-facing text
- VERIFIED: the machine emits no listener text. `PlaybackStatus` is a closed set of generic values (`recovering`, `failed`, ...). Failure codes (`cors`, `stall`, `timeout`) live only in `transport.code` and never in a status. `RangeError` messages are developer-facing.
- UNKNOWN: no app code maps statuses to wording yet (`grep` in `app/`, `packages/`, `worker/` finds none), so the "never leaks internals" rule cannot be checked end to end. Whoever writes the mapping must not surface `transport.code`.
- E2E test titles and comments contain internals but are not user-visible.

## Suggested order of fixes
1. F1 (stall blind window) with a test.
2. F2 and F3 (request volume on throttled and paused tabs) with tests.
3. F4 (error before fade start).
4. Docs F5 and F6, and the F10 contract notes.
5. Nits.
