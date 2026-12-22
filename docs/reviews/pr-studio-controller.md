# Review: DJ studio controller (PR 94)

Head reviewed: 3503208. Base: main ff11425.

## Verdict: BLOCK

Two things to fix. The rest are warnings.

## Must fix

**B1. "Go live" from a second tab or device ends the running show.** VERIFIED (probe with the real routes).
The same DJ gets the same lease back. `broadcast.start` is refused because a show is already live. `goLive` then releases the lease, which is the one the first tab is using. The first tab drops to "lost" on its next command.
Where: `app/features/studio/model/session.ts`, the failed-start branch of `goLive`.
Fix: do not release when the start is refused because a show is already live. Or release only a lease this call created. Add a test.

**B2. Voice does not end when a takeover replaces the lease.** VERIFIED (probe on `VoiceShowService`).
`worker/voiceShows.ts` only checks that some lease exists on the channel. After a takeover (new holder, new epoch):
- listeners still join the old voice show,
- the new DJ joins the old show and rooms,
- the replaced DJ can still join voice.
The PR says voice follows the lease (ADR 0001 decision 8). It does not here.
Fix: store the lease epoch with the voice show and close the show when the epoch differs. Decide who may join without holding the lease (co-host comes later). Add a takeover test.

## Warnings

- **W1.** Reload while the network is briefly down forgets the show. VERIFIED. `resume()` gets no session id, calls it "lost" and erases the saved start time. The lease stays held until it runs out. Better: keep the saved value and retry when the server did not answer.
- **W2.** A renewal that never answers freezes the screen on "live". VERIFIED. `send` has no timeout and the next timer is only set after an answer. No countdown and no "lost", even long after the lease ran out. The browser may give up after some minutes (INFERRED). Add a timeout.
- **W3.** `takeOver` does not leave "off" until the release answers, so a double press sends two forced releases. INFERRED (read only).
- **W4.** Each listener join and heartbeat now asks the coordinator for the lease. On Cloudflare that is one more Durable Object request each time. INFERRED. Daily cost not measured (UNKNOWN).
- **W5.** `docs/roadmap.md` still says voice is not tied to the lease and that the browser that sends commands is not built. Update it.
- **W6.** Voice closes only when the next join or heartbeat arrives, not at the moment the lease ends. VERIFIED (read). Say so in the docs.

## Step 4 roadmap boxes

Can be ticked:
- "Decide in the studio route whether `applyAtUtcMs` may go backwards": decided, built and tested.

Keep open:
- "Voice ends when the studio lease ends": B2.
- "Persistent studio controller": no screen uses it yet.
- "Studio commands sent and applied by browsers": only the sending side exists.

## Checks

- Typecheck and ESLint pass. Unit tests: 1183 passed, 1 skipped.
- CI: unit, typecheck/lint/styles and build pass. Browser tests (Chromium, WebKit) were still running.
- No screens in this PR, so no layout check.
