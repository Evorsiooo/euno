# Phase 2 final independent review

Reviewed on 2026-12-12 at `main` commit `6c56c8a` by a reviewer who did not build any of it. Method: read the code and docs, ran the checks locally, read the CI runs. Labels: VERIFIED (read in the code or run), INFERRED (follows from the code, not run), UNKNOWN (needs a real run).

**Verdict: PASS. No blockers. 2 warnings need a product decision (below). 5 small doc errors were fixed in this change.**

## Checks

| Check | Result |
|---|---|
| CI on `main` (`6c56c8a`): typecheck and lint, unit tests, build and deploy dry-run, e2e Chromium, e2e WebKit | VERIFIED, all success |
| Local run: `typecheck`, `lint`, `lint:styles`, `db:bundle:check`, `test` | VERIFIED, clean; 688 tests pass, 1 skipped (the Turso test, which needs a real account) |
| Mutation run on `main` | The run for `6c56c8a` was still going when this was written. The last finished run (`64cd515`, 88.03%, break line 70) passed. VERIFIED: `git diff 64cd515 6c56c8a` touches only docs and one probe script, so no mutated code changed since |
| Migrations `0000` to `0006` match the bundled list | VERIFIED (`db:bundle:check`) |

## Roadmap steps against the code

VERIFIED present in the repo and covered by tests or a stored review: step 1 playback machine (`core/playback/`), 2 usage and limits (`platform/adapters/usage/`), 3 voice contract, Cloudflare, Daily and LiveKit adapters and routes (`platform/adapters/{cloudflare,daily,livekit,voice}/`, `worker/routes/voice.ts`, migration `0005`), 4 composition root (`worker/app.ts`, `worker/config.ts`), 5 CORS and body cap (`worker/http/`), anonymous limit (`worker/routes/rateLimitSeed.ts`, `deriveActorKey`), 6 sign-in, setup and reset (`worker/routes/accounts.ts`, `AccountService.ts`, migration `0006`), self-migrating schema and generated secrets (`worker/bootstrap.ts`, `platform/db/`), 7 `SqlCoordinator` and lazy cleanup, 8 Node host, libSQL, S3 and R2 (`hosts/`, `Dockerfile`), 9 tab ownership, studio snapshots (mixer descriptor is gone), 10 tempo matching, 11 settings store with 18 groups (`platform/settings/groups.ts`), 12 audit warnings, with the leftovers listed in the roadmap.

Exit gate: property, mutation, race and lease, stall and wake, hysteresis and browser chaos tests all exist and pass in CI (details in [pr-41-exit-gate](pr-41-exit-gate.md)). Not met by real devices, and said so in the roadmap: wake events are partly synthetic, and the WebKit position quirk has an UNKNOWN cause on real Safari.

## Findings

**W1. Anonymous voice joins can use up the voice allowance (WARN, needs a product decision).** VERIFIED from the code and seeds: `POST /api/voice/listen` is public, and each join counts its whole `joinTtlSeconds` (seed 600 s, `platform/settings/groups.ts`) as used minutes (`worker/voiceShows.ts`, `recordJoinUsage`). The seed limit for `voice.listen` is 30 per minute per visitor. By arithmetic one visitor could add about 300 minutes per minute, so a 10,000-minute allowance would be used in about half an hour while a show is live, and listeners would then see "live voice paused" (the DJ is not cut). The limits are admin settings, but the shipped seeds allow it. Not run. Options for the owner: safer seeds, a per-visitor join cap, or counting real minutes. Recorded in the roadmap, Future list.

**W2. Public read routes can be cache-busted (WARN, needs a design decision).** INFERRED: `/api/health` and `/api/station-settings` have no coordinator limit by decision (ADR 0004), and `/api/health` ignores unknown query parameters, so a caller can add a random one, miss the cache and cost a Worker request each time. `/api/clock` is `no-store` by design with no limit (audit item W5, already in roadmap step 12). On the Cloudflare free plan the Worker request count is the scarce thing. Nothing here is a leak. A possible fix (reject unknown query parameters, or a per-visitor limit) changes a recorded decision, so it is not done here.

**N1. Hardcoded value left in the Node host (NOTE).** VERIFIED: `SHUTDOWN_WAIT_MS = 8_000` and `DEFAULT_PORT = 8080` in `hosts/node/server.ts`. Both are marked in the code as host details, not station settings. The port is an environment variable. Left as is.

**N2. Behind a proxy without `CLIENT_ADDRESS_HEADER` all visitors share one address (NOTE).** INFERRED from `hosts/node/clientAddress.ts`: the connection's address is the proxy's, so rate limits are shared by everyone. The Node host documents `CLIENT_ADDRESS_HEADER`; the Dockerfile comment does not mention it. UNKNOWN until a host test records what Fly and Cloud Run send.

**N3. Generated secrets live in the app database (NOTE).** VERIFIED (`platform/db/generatedSecrets.ts`): the session secret and the visitor-key salt are rows in `app_settings`. Anyone who can read the database can forge a session. That is the cost of "no setup step" and is the same trust level as the password hashes in the same database. An owner who wants them elsewhere sets `SESSION_SECRET` and `IP_HASH_SALT`, which always win.

**N4. Password reset does not end open sessions (NOTE).** VERIFIED and already decided (ADR 0004, "Ending a session early"): a session ends at cookie expiry (default 24 hours), or when the account is deleted or its role changes.

**N5. Weakest mutation scores (NOTE).** VERIFIED in the exit-gate review: `bootstrap.ts` 43%, `providerHttp.ts` 69%, `deadlines.ts` 70%, `generatedSecrets.ts` 72%. The total passes. Start-up code is hard to mutate-test; its race behaviour is covered by tests of the real code.

**N6. The roadmap's Phase 2 section is long (NOTE).** VERIFIED: steps 3, 8, 11 and 12 are single very long bullets. A new session starting from AGENTS.md does not need them; they are a record. Shortening them risks losing recorded UNKNOWN items, so it was not done. A reader who wants only open items should read the "Still open" list in step 12 and the "Real-account and real-device checks" list after Phase 5.

**Checked and clean:**
- Every error answer comes from `jsonError` and is generic (VERIFIED, `tests/worker/errorText.test.ts`). Details go to server logs only. The two plain-wording messages for a bad content type and bad JSON name no internals.
- Sign-in answers the same for an unknown user and a wrong password, with a dummy hash for equal work (VERIFIED, `AccountService.signIn`). Setup code is compared by hash. Reset codes are 100 bits, stored hashed, one use.
- Every route that needs sign-in re-reads the account (VERIFIED, `resolvePrincipal`). The body cap runs before parsing. CORS answers only listed sites for non-read routes.
- A visitor cannot choose the address used for rate limits on the Node host (VERIFIED: `server.ts` overwrites the header on every request).
- The Dockerfile runs as a non-root user and copies no secrets (VERIFIED). No Docker build has been run (stated in the file).
- Limits and timings are admin settings with seed defaults; the remaining fixed numbers are true invariants listed in roadmap step 11 (VERIFIED by a search of `worker/`, `hosts/`, `platform/`, `core/` for large literals; every one found is a seed default, a bound or a host detail).
- Cloudflare's 10 ms CPU limit and password hashing (100,000 rounds): UNKNOWN until a real deploy; already recorded in the roadmap (step 6) with the admin setting to lower it.

## Doc errors fixed in this change (VERIFIED against the code)

1. README, AGENTS.md, `architecture.md`, ADR 0004 and ADR 0005 still said Phase 2 was in remediation and the auth model was old.
2. `architecture.md` said migrations are applied by hand, that a missing `SESSION_SECRET` closes protected routes, and that the deploy serves only health and clock. The app now migrates and generates secrets itself and serves all the API routes.
3. Roadmap steps 3, 5, 6, 8, 10, 11 and 12 said "built (this change)" or "done once CI passes" for work that is merged. They now name the PR and review.
4. Roadmap step 11 gave the wrong group count; the code has 18 groups (`accounts` was not counted).
5. Roadmap step 5 repeated one sentence.

## Open items (known, recorded, not blockers)

W1 and W2 above; the lists in roadmap step 12 ("Still open"); the real-account and real-device checks after Phase 5; the flaky tempo property test (one failure, UNKNOWN cause, seed reproduces it); the Docker, Turso-over-HTTP and Cloudflare-header facts that need a real run.

## Follow-up: W1 and W2 fixed (2026-12-12)

Both warnings were fixed as Phase 2 work, with the recommended options (roadmap Phase 2, step 13). The verdict above still stands; nothing else in it changed. Details and the independent review of the fix: [voice-minutes-and-cache.md](voice-minutes-and-cache.md).
