# Review: PR 87, studio command and sync routes, lease epoch

Independent read-only review of head `9001786`, checked against ADR 0001 decision 8, ADR 0004 decisions 3, 4 and 6, and ux-spec 4.3.

## Verdict: BLOCK (two small fixes)

## Must fix

**B1. CI is red (VERIFIED, CI and local).** `tests/platform/coordinatorAndLease.test.ts` has 304 lines and the limit is 300 (`max-lines`), so "Typecheck, lint, styles" fails.

**B2. The public sync sends the mic state (VERIFIED on a local Workers run).** ADR 0001 decision 8 and the PR text say it hides it. The snapshot drops `micMuted`, but the command list still contains `{"type":"mic.mute","payload":{"hostId":"host","muted":true}}`. Fix: do not send `mic.mute` entries to the public (the reader then continues from `lastSeq`, so say that gaps in `seq` are allowed), or replace them with an empty entry. Add a test on the `deltas` answer.

## Warnings

**W1. A show ended by its lease still has a playing deck (VERIFIED).** After a release the public snapshot says `live: false` but deck A says `playing: true`, so its position keeps moving. `broadcast.end` stops the decks; do the same when `ended`.

**W2. The public sync can be made to skip the cache (VERIFIED by reading).** `sessionId`, `sinceSeq` and `channelId` are part of the cache key, accept any value, and the route has no rate limit. Each new value costs a database read and, while live, one coordinator call (a Durable Object request on Cloudflare). One way out: key the answer by channel only and always send the snapshot plus the recent commands. Then one stored answer serves every listener.

**W3. Polling once a second does not fit the free plan (to settle before the listener side is built).** The settings comment says a listener polls about once a second. That is 3,600 requests per listener per hour. Workers Free allows 100,000 requests a day, about 27 listener-hours, and cached answers still count ([pricing](https://developers.cloudflare.com/workers/platform/pricing/)). Durable Objects Free is also 100,000 requests a day ([pricing](https://developers.cloudflare.com/durable-objects/platform/pricing)). D1 reads (5 million a day) are less tight. The client is not built, so the pace is still open. It should be an admin setting, and slow or off when no show is live.

## Small points

- `studioProtocol.logMaxEntries` allows 100,000. The log is one database row, and a very large value would likely make every save fail on D1's row size limit (INFERRED, not tested).
- A command in flight during a takeover can still be saved into the old session until the new DJ starts a show (by reading). Listeners see that session as ended, so it does no harm. ADR 0001 "cannot write late" is slightly stronger than the code.
- `deck.pfl` (headphone cue, private to the DJ) and free text such as the skip reason are public.
- Live voice sessions are not tied to the lease, so ending a lease does not end voice by itself. This was so before this PR; settle it when the Studio screens are built.

## Checked and fine

- Epoch rule is the same in all four coordinators: it grows on takeover, stays on renew, and survives release, forced release and sweep (by reading; unit tests pass).
- The save refuses an older epoch and a stale version in one statement.
- Release, expiry and takeover all end the show; the old epoch gets 409; a new start makes a new session (tests, and release on a local Workers run).
- The command route needs sign-in, `studio:control` for that channel, the lease and its epoch. The server sets channel, sender, number and time, and the parser drops unknown fields.
- No account ids in the public answer. Error texts are generic.
- Migration `0013` applies; `db:bundle` gives no change.

## Checks run

- Typecheck passes; all 1,114 tests pass (1 skipped); lint fails (B1).
- Local Workers run (real Durable Object and D1): setup, sign-in, lease, start, commands, sync, release, sync, new lease, old epoch refused.
- CI at review time: unit tests and build pass, lint fails, both E2E jobs still running.
- Not tested: upgrading an already created Durable Object that lacks the epoch column; Turso/libSQL.

## Fixes made after this review

- B1: the coordinator cases moved to `tests/platform/coordinatorCases.ts`.
- B2: mic and headphone commands are no longer sent, headphone state is cleared, and the skip reason is removed. Tested.
- W1: an ended show now applies the same change as `broadcast.end`, so decks stop. Tested.
- W2: the answer is keyed by channel only; `sinceSeq` and `sessionId` are gone. Made-up channel ids still cost a database read (open, in the roadmap).
- W3: the server sends the poll pace (5 s live, 60 s idle, admin settings); ADR 0001 decision 8 records the choice and the limits.
- Small points: `logMaxEntries` now tops out at 2,000.

## Re-check of head `8f5dea5`

**Verdict: PASS with one small open point.** Merge once both E2E jobs are green.

- B1 fixed: lint passes. The split kept all 21 coordinator tests (VERIFIED).
- B2 fixed: mic and headphone commands are not sent, mic and headphone state is cleared, the skip reason is removed. Tested (VERIFIED by tests and reading).
- W1 fixed: an ended show stops its decks. Tested.
- W2 fixed for the query values: the cache key is the channel only. Still open: made-up channel ids cost one database read each (no coordinator call), and the route has no rate limit. Listed in the roadmap.
- W3 settled: the server sends the poll pace (5 s live, 60 s idle, admin settings), recorded in ADR 0001 decision 8. The listener side still has to follow it.
- `logMaxEntries` now tops out at 2,000.

Checks on this head: typecheck, lint and style lint pass, 1,134 tests pass (1 skipped), `db:bundle` gives no change, migrations 0012 and 0013 are in order after the merge of main. CI: lint, unit tests and build pass; both E2E jobs still running at review time. The local Workers run was not repeated.
