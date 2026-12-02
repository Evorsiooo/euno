# Multi-host design: one app, many hosts

- **Status:** Accepted design (recorded in [ADR 0014](../decisions/0014-multi-host-design.md) and [ADR 0015](../decisions/0015-generic-user-facing-messages.md)). No code is changed by this document.
- **Date:** 2026-12-02
- **Audience:** Adrien (owner) and anyone deploying or extending Euno.

This is the single document that settles how Euno runs on more than one host. It replaces the scattered notes in ADRs 0003, 0007, 0008 and 0009 for *how*; those ADRs stay the record of *why*. Where this document and an older ADR disagree, this document and ADR 0014 win (ADR 0014 lists what it amends).

**Labels.** Every outside fact is marked **VERIFIED** (read in the official docs, link given), **INFERRED** (reasoned from verified facts, not run) or **UNKNOWN** (not checked). Nothing here has been deployed or run on any host. "Tested on" means a recorded run exists (ADR 0007); today the list is empty.

---

## 1. The design in plain language

**One app, thin hosts.** Euno is a single web app (Hono, standard `Request`/`Response`, ADR 0003). It never talks to a vendor directly. It talks to five small interfaces in `platform/contracts/`:

| Interface | What it does |
|---|---|
| `Database` | SQL queries and batches (one SQLite dialect everywhere) |
| `ObjectStorage` | audio files; S3-compatible |
| `Coordinator` | leases (who is the live DJ), rate limits, usage counters |
| `VoiceTransport` | live voice rooms and tokens |
| `Auth` | sessions and roles |

A **host entry point** is a small file that does only three things: read that host's settings, build the five services from them, and hand them to one shared function, `createApp(services, config)`. No routes, rules or screens live in an entry point.

```
hosts/cloudflare/worker.ts   Workers: D1 binding, S3-compatible storage (R2 binding or any S3), Durable Object, voice
hosts/node/server.ts         Node/Docker: SQLite file or libSQL, S3 storage, SQL coordinator
hosts/<other>/...            e.g. Vercel, Netlify: wraps createApp the same way
```

Adding a host means writing one entry file and, at most, one new adapter for a service that host lacks. It never means touching `core/`, `modules/` or `app/`.

**Config is read once, at start, into one checked object.** A missing service fails at start with a plain message, not on the first listener request (ADR 0013, item 7).

**Day-one hosts.**

| Host | Label | Why |
|---|---|---|
| Cloudflare Workers + D1 + R2 + Durable Object | **Primary, to be tested first** | Everything Euno needs is one account; the code already targets it (`wrangler.jsonc`) |
| Node in a container (SQLite file on a disk) | **To be tested second** | One entry covers Fly.io, Oracle Always Free, a home server and any Docker host; no extra service. Needs an always-on process, which Euno allows but never requires (ADR 0007) |
| Cloud Run, Vercel, Netlify, Render, anything else | **Should work** | Same Node entry (Cloud Run, Render) or a thin wrapper (Vercel, Netlify), with the database from section 3. Not tested |

Nothing moves from "should work" to "tested on" without a recorded run. This answers open question 4.

---

## 2. Coordinator: it lives in the app's own database (decided)

**Decision.** There is no separate coordinator service. A new `SqlCoordinator` implements `Coordinator` on top of the `Database` contract. Cloudflare keeps its Durable Object.

**Why this works (VERIFIED against the repo today, `platform/contracts/coordinator.ts`, `platform/adapters/cloudflare/ChannelCoordinator.ts`).** All six operations are "read one row, decide, write that row": acquire, renew, release, force-release, rate-limit counter, usage counter. Each fits one conditional SQL statement (`INSERT ... ON CONFLICT DO UPDATE ... WHERE ... RETURNING`, `UPDATE ... WHERE holder = ? AND expires_at > ?`, `DELETE ... WHERE holder = ?`). None needs a lock held across two calls. The table `channel_leases` already exists in `platform/db/schema.ts`; rate-limit and usage tables are added.

**Per database (labels):**

| Database | One-statement atomic? | Label |
|---|---|---|
| SQLite file, one process (Node) | Yes, full SQLite | VERIFIED (it is SQLite); a lease stays correct only with **one process** |
| Turso / libSQL | Each standalone statement runs in an implicit transaction ([Turso transactions](https://docs.turso.tech/sql-reference/statements/transactions)) | VERIFIED for atomicity; that `RETURNING` works over its HTTP client is INFERRED (SQLite feature), checked by the shared test below |
| Cloudflare D1 | Single-threaded per database; `batch()` is one transaction ([D1 limits](https://developers.cloudflare.com/d1/platform/limits/)) | VERIFIED; `ON CONFLICT ... RETURNING` on D1 is INFERRED |

**Why Cloudflare keeps the Durable Object.** On the D1 free plan every rate-limited request would spend rows-written from the same 100,000-per-day budget as real data, and an index doubles the writes per row ([D1 pricing](https://developers.cloudflare.com/d1/platform/pricing/), VERIFIED). The Durable Object has its own budget, is already built, and costs no setup. Two implementations behind one contract are acceptable only if both pass **one shared contract test suite** (same cases, run against each). That suite is part of the work in section 6.

**Rule that keeps this safe: a Node entry running more than one process must use a libSQL/Turso database, not a SQLite file.** The entry refuses to start with a file path when told it is one of several instances (see config in section 3).

**Clock.** Instances supply `now`. Leases last tens of seconds, so small skew is acceptable (INFERRED); where the database offers its own clock the coordinator uses it.

**What was not needed:** Turso as a coordinator on top of D1, Redis-style stores, row locks, interactive transactions.

---

## 3. Services per host, and the database decision

Euno needs four things from outside the code: a **place to run**, a **database**, **object storage** for audio, and (only for live shows) a **voice provider**.

**Database (decided).** One dialect, SQLite (ADR 0003 stands). Three adapters behind `Database`:

1. `D1Database` (Cloudflare binding), exists.
2. `LocalDatabase` (SQLite file via `node:sqlite`), exists. Always-on hosts.
3. `LibsqlDatabase` (Turso, over HTTP), new. The default for every host that has no free SQLite of its own: Cloud Run, Vercel, Netlify, Render.

Turso Free: 100 databases, 5 GB, 500M rows read and 10M rows written per month, no card; past a limit on any one metric the databases are blocked until upgrade ([Turso pricing](https://turso.tech/pricing.md), **VERIFIED**). That hard stop is why usage tracking (section 5) covers the database too.

Not chosen, and why: Postgres from Vercel or Netlify (a second SQL dialect to maintain, rejected in ADR 0003; Netlify Database's free plan allows 48 compute units per database per period and sleeps after 5 idle minutes, [Netlify docs](https://docs.netlify.com/build/data-and-storage/netlify-database/billing-and-usage/), **VERIFIED**, and constant polling would exhaust that, **INFERRED**). D1 over its REST API from outside Cloudflare: **UNKNOWN** (rate limits and latency not stated in the docs read); it is **deferred** until someone tests it, because it would remove the Turso account only if it works.

**Object storage (decided by Adrien, 2026-12-02): any S3-compatible provider.** `ObjectStorage` takes a generic S3 endpoint, region, bucket and credentials per storage target (several targets can be pooled, as `MultiBucketObjectStorage` already does). Nothing in the contract or config names a vendor. Cloudflare R2 is one option among others: R2 gives 10 GB, 1M Class A, 10M Class B per month and free egress ([R2 pricing](https://developers.cloudflare.com/r2/pricing/), **VERIFIED**); Backblaze B2 and Tigris were checked in the earlier hosting report (10 GB; 5 GB with a 100,000 GET cap; **VERIFIED** there). Whether R2's free tier needs a card on file: **UNKNOWN** (the pricing page does not say; checked 2026-12-02). Whether other S3 providers behave the same for ranged reads, conditional writes and presigned uploads is **UNKNOWN** until each is tested; the adapter's tests run against a recorded provider, not a mock. Always-on hosts may use a local-disk adapter (exists), at the cost of audio passing through the host's bandwidth.

**Voice (decided in section 4).** Cloudflare first. Voice never blocks a host: the host only makes outbound HTTPS calls to the provider (**VERIFIED** in the earlier hosting report).

### Minimum setup per host

Common to all: a Git account if a deploy button is used (the Cloudflare button clones the repo into the user's Git account, [Deploy buttons](https://developers.cloudflare.com/workers/platform/deploy-buttons/), **VERIFIED**); one **setup code** (any string the person chooses) used once to create the first admin, then ignored.

| Host | Accounts | Secrets the person sets | Steps |
|---|---|---|---|
| **Cloudflare** | 1 (Cloudflare) + Git account, if R2 storage and Cloudflare voice are used; +1 per other storage or voice provider chosen | setup code; voice id and token only if live voice is wanted (INFERRED from the adapter) | Click the deploy button (D1, R2, Durable Object are created for them, **VERIFIED**: supported-resources list). Open the site, enter the setup code, create the admin. R2 public read access: how to enable it by script is **UNKNOWN** |
| **Node container: Fly, Oracle, home server** | 0 to 1 (host) + one S3 provider if not using local disk + one voice provider for live shows (the same Cloudflare account can serve R2 and voice) | setup code; S3 endpoint, region, bucket, keys if not local disk; voice values | One `docker run` or `fly launch` with a volume. SQLite file created and migrated at start |
| **Cloud Run / Render** | host + Turso + any S3 provider + a voice provider = 3 to 4 (3 when R2 and Cloudflare voice share one Cloudflare account); Cloud Run also needs a billing account ([Cloud Run pricing](https://cloud.google.com/run/pricing), wording **VERIFIED**, card requirement **INFERRED**) | setup code, Turso URL and token, S3 endpoint/region/bucket/keys, voice values | Deploy the container, set the values |
| **Vercel / Netlify** | host + Turso + S3 provider + voice provider = 3 to 4 (same sharing rule) | same | Deploy, set the same values. Vercel Hobby cron is once a day (**VERIFIED**, earlier report), which is why there is no cron (below) |

So the honest minimum is **1 account on Cloudflare (R2 + Cloudflare voice), 0 to 1 on an always-on host with local disk, and 3 to 4 on other serverless hosts** (host, Turso, storage, voice; storage and voice can share one Cloudflare account). The extra accounts are the price of "no free SQLite or storage there"; they are not hidden. Adrien accepted Turso as the database on such hosts.

### What is automated so the person does less

- **No manual migrations.** The app applies its own migrations at start (first request on serverless), through the `Database` contract, using the bundled SQL files and a `schema_migrations` table. The same code path runs on every host. That DDL works through D1's binding is **INFERRED**; the fallback is the documented command `wrangler d1 migrations apply euno-db` in the deploy script.
- **No generated-secret chores.** `SESSION_SECRET` and `IP_HASH_SALT` are optional. If unset, Euno generates strong values once and stores them in the database. Tradeoff, stated plainly: anyone who can read the database can then forge sessions, but such a person already holds the password hashes and sessions; the database is already the trust boundary. Setting the environment variable overrides this. This amends ADR 0004 (no fallback secrets) and ADR 0013's missing-secret behaviour: a persisted generated secret is not a weak fallback.
- **No cron anywhere.** Expired uploads and stale leases are swept lazily (a small share of admin and coordinator requests does the sweep). Auto-DJ already needs no cron (ADR 0004). Removes Cloud Scheduler, Vercel's daily cap and Cloudflare cron config from every setup.
- **A setup script per host** (`scripts/setup/<host>.md` or a command) prints the exact manual steps left, so nothing is discovered by failure.
- **Off by default:** Turnstile, extra storage buckets, extra voice providers. Rate limits are the main abuse defence (ADR 0004).

---

## 4. Voice

**Contract (from ADR 0013, item 6).** `VoiceTransport` becomes provider-neutral:

- `capabilities`: audio only or audio+video, max participants, whether listeners can subscribe cheaply.
- `createJoin(channelId, role, userId)`: returns a **join descriptor**: provider id, client kind (which browser library to load), endpoint, token, expiry. Roles and permissions stay in Euno, never in the provider.
- `report(usage)`: every join and leave feeds the usage counters (section 5).
- A **router** in `platform/` picks the provider for each join by admin-set priority and remaining budget (not `modules/`, per ADR 0005).

**Providers.**

| Order | Provider | Free allowance | Label |
|---|---|---|---|
| 1 | **Cloudflare** | SFU: first 1,000 GB egress per month free, shared with TURN ([SFU pricing](https://developers.cloudflare.com/realtime/sfu/pricing/)); RealtimeKit: 10,000 audio participant-minutes per month ([pricing](https://developers.cloudflare.com/realtime/realtimekit/pricing/)) | VERIFIED |
| 2 | **Daily** (first backup, built after #1 works) | 10,000 free minutes per month ([Daily pricing](https://www.daily.co/pricing/webrtc-infrastructure)); card requirement UNKNOWN | VERIFIED / UNKNOWN |
| 3 | **LiveKit Cloud** (second backup) | $0, no card, hard cap, 100 concurrent participants ([limits](https://docs.livekit.io/deploy/admin/quotas-and-limits/)); minute or bandwidth allowance for the free plan UNKNOWN | VERIFIED / UNKNOWN |

Which Cloudflare product the first adapter uses (raw SFU or RealtimeKit) is decided when the adapter is rewritten, against the official API reference, not here: the audit found the current adapter calls rooms and tokens endpoints that the SFU docs do not list (INFERRED, `audit-platform.md` B1). Its test must run against the documented API, not a self-written mock (ADR 0009). The unit differs (egress data versus participant-minutes), which the usage model handles per provider.

**Switching (as seamless as possible, decided by Adrien).** Euno does not move a call; it changes what clients are told to join. The design aims for the shortest possible audio gap:

1. **Prepare early.** At a "prepare" threshold, lower than the switch threshold (both admin settings), the router names the next provider with budget and issues a backup join descriptor in the polled studio state (ADR 0010) with a new generation number.
2. **Pre-warm.** The DJ's client joins the backup room and publishes there while still publishing to the active one. Listeners' clients join the backup and keep it silent. This overlap is short and costs both providers' budgets briefly; it is limited to the minutes around the switch.
3. **Flip.** When the backup track is live and heard by the client, the client fades the old voice out and the new one in (a short crossfade), then leaves the old room.
4. **Fallback.** If pre-warming is not possible (client library not yet loaded, device limits, or the backup's budget cannot cover the overlap), the client does a plain leave-and-join on the next poll.
5. **What stays honest:** with pre-warm the gap should be a crossfade, without it about one poll interval plus join time. Both are **INFERRED**; the real gap is to be measured on the real providers before any wording like "seamless" is used in the product or docs (ADR 0009). Music is unaffected because it comes from storage, not the voice service. A DJ whose browser cannot publish to two providers at once falls back to step 4.
6. **No flapping:** after a switch Euno does not switch back during the same show; it re-evaluates at the next show.
7. Euno never hard-cuts a call at its own threshold. The provider's own limit is the hard stop; the thresholds exist to switch before it.
8. **No backup configured, or all near limits (decided by Adrien):** listeners keep hearing music and see "live voice paused"; the DJ's voice is never cut; a configured backup is always tried first. Admin can turn auto-switching and shedding off (section 5).

Listener count drives voice usage (ADR 0001, open question 3). That budget question is the one product question in section 7.

---

## 5. Usage and limits: one model on every host

**Metrics have neutral names**, registered by the adapter that causes them, never by vendor product. Starting set: `db.rows_read`, `db.rows_written`, `storage.bytes`, `storage.writes`, `storage.reads`, `http.requests`, `voice.minutes`, `voice.egress_bytes`. Each metric carries a **provider id** (which database, bucket or voice provider) and a **window** (day or month, UTC).

**Where it is stored.**
- Counters (additive increments) live behind `Coordinator` (`recordUsage`): Durable Object on Cloudflare, SQL table elsewhere. Same contract, same shared tests.
- Limits live in the app database in `usage_limits(scope, provider, metric, window, soft_limit, hard_limit, enabled)`, cached in memory for about 30 seconds (the cache time is itself a setting).
- Counting is **batched**: each instance accumulates in memory and flushes at most once per flush interval (admin setting) and after the response, so counting does not eat the very write budget it protects.

**Behaviour.**
- Soft limit: warn in Admin, shed optional heavy paths (uploads, extra voice joins, optional features) and trigger voice switching.
- Hard limit: refuse that metric's action; essential paths (playback, login, health) are never refused.
- **Off switches** (ADR 0008): one master switch for limits, one for automatic protection (shedding and voice switching). Both are explicit admin choices.

**No hardcoded caps.** Limits ship empty. Provider **presets** are data files, one per provider, each with the official source URL and the date checked, never applied silently. First-run setup asks the admin one question: "Free plan, paid plan, or custom?" Free applies the preset for the providers in use; paid turns protection off; custom opens the editor. Presets are editable and are not documented as facts beyond their cited date.

**Honesty rule.** Euno counts its own calls; that is an estimate of what the provider bills. Admin shows it labelled "estimated by Euno". Reading provider analytics APIs is a later optional addition (ADR 0003 allows it). Until counters are written at real call sites, docs say "not wired" (ADR 0008, ADR 0012).

---

## 6. What changes in code and docs, in order

Each item is one task in the phase loop (implement, CI, independent review, merge). No code in this PR.

0. **Generic-message rule (ADR 0015):** add the leaky-copy review item and a test that scans user-facing strings (AGENTS.md and CONTRIBUTING.md carry the rule now).
1. **Contracts first:** add `recordUsage`/metric registry, provider-neutral voice join and `Database` migration helper to `platform/contracts/` (ADR 0013 items 5, 6).
2. **Composition root:** `createApp(services, config)` plus checked config; move `worker/index.ts` Cloudflare wiring to `hosts/cloudflare/worker.ts` (ADR 0013 item 7). Remove Cloudflare names from generic layers (`CLOUDFLARE_FREE_TIER_QUOTA_LIMITS`, `r2_class_a` in `LocalCoordinator`).
3. **Self-migrating schema and generated secrets;** first-admin setup with the setup code (also needs the auth rewrite, ADR 0013 item 8). Drop `users.email` in the same migration (open question 7).
4. **`SqlCoordinator` and the shared contract test suite**, run against Durable Object, SQL on `LocalDatabase`, and libSQL.
5. **Usage and limits model** (section 5), with the first real call sites wired; delete the Cloudflare-numbers defaults, add preset files.
6. **Lazy cleanup** replaces `CloudflareCleanup` cron assumptions.
7. **`hosts/node/server.ts`** and a Dockerfile; first recorded test on Docker, then Fly. Then `LibsqlDatabase`, tested against a real Turso database.
8. **Voice:** router and contract, then the corrected Cloudflare adapter tested against its official API, then Daily, then LiveKit.
9. **Docs in step with each task:** README host section, `docs/architecture.md` (link to this file), `docs/roadmap.md`, per-host setup pages, ADR 0003/0004 "Amended by" lines (done in this PR), open questions list (done in this PR).

---

## 7. Deferred, and the product questions

**Deferred (with reason):**
- D1 over REST from other hosts: UNKNOWN limits; test first, adopt only if it removes an account.
- Vercel Marketplace Postgres and Netlify Database: second dialect, small free limits.
- Seamless voice failover: not required (ADR 0009).
- Provider analytics APIs: later, optional.
- Self-hosted SFU (LiveKit on a VM): heavy, needs open UDP ports; not a default.
- Turnstile by default: rate limits first.
- R2 card requirement, R2 public-access automation, deploy-button migration behaviour, Vercel Hobby terms, Cloud Run card: UNKNOWN, to be settled by a real deployment, never claimed before.

**Product decisions made by Adrien (2026-12-02), recorded in ADR 0014:**
1. **Voice budget:** when free voice runs out, listeners keep music and see "live voice paused"; the DJ's voice is never cut; a backup provider is tried first; the switch is as seamless as possible (section 4).
2. **Accounts:** Turso is accepted as the database on hosts without a free SQLite; storage is any S3-compatible provider; voice is Cloudflare or another provider (Daily, LiveKit). More accounts on those hosts are accepted.

**Open product questions: none.** New rule recorded the same day: [ADR 0015](../decisions/0015-generic-user-facing-messages.md) (vague, generic user-facing messages; detail only in server logs).
