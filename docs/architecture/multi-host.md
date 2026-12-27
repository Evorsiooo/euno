# Multi-host design: one app, many hosts

- **Status:** Accepted design. The decisions themselves are in [ADR 0003](../decisions/0003-runtime-stack-platform-adapters-and-portability.md) (hosts, coordinator, storage, usage, voice) and [ADR 0004](../decisions/0004-control-plane-concurrency-and-auth.md) (secrets, messages). This file is the detail behind ADR 0003.
- **Date:** 2026-12-02 (kept up to date in place)
- **Audience:** the project owner and anyone deploying or extending Euno.

This is the detail document that settles how Euno runs on more than one host. Read ADR 0003 first; read this only when working on hosts, storage, database, voice or usage. If this file and ADR 0003 ever disagree, fix both in the same change.

**Labels.** Every outside fact is marked **VERIFIED** (read in the official docs, link given), **INFERRED** (reasoned from verified facts, not run) or **UNKNOWN** (not checked). Nothing here has been deployed or run on any host. "Tested on" means a recorded run exists (ADR 0003); today the list is empty.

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
hosts/cloudflare/worker.ts   (exists) Workers: D1 binding, Durable Object coordinator, usage counting per invocation, voice providers built from settings (order is an admin setting); storage is the list kept on the Storage page
hosts/node/server.ts         (exists, no recorded Docker run) Node/Docker: libSQL (file or Turso), S3 storage or local disk, SQL coordinator, answers kept in memory
hosts/<other>/...            (not built) e.g. Vercel, Netlify: wraps createApp the same way
```

Adding a host means writing one entry file and, at most, one new adapter for a service that host lacks. It never means touching `core/`, `modules/` or `app/`.

**Config is read once, at start, into one checked object.** A missing service or a bad setting fails at start with a plain message, not on the first listener request (ADR 0003, decision 2). Code: `worker/config.ts` (`parseAppConfig`, the same names on every host), `worker/app.ts` (`createApp`), `worker/services.ts` (the shared builders for usage and voice). On Workers there is no start hook, so "at start" means the first request of an isolate: a bad setting then fails that request and every later one until it is fixed (VERIFIED by `tests/hosts/cloudflareWorker.test.ts`, which checks static pages too and two failing requests in a row).

**Settings read at start** (every value, secrets included, is trimmed of surrounding spaces, and a blank value counts as unset, every setting is optional):

| Setting | Meaning | Default |
|---|---|---|
| `SESSION_SECRET` | Signs sessions. At least 32 characters; a weaker value fails at start. Unset: the app makes a random one on first start and keeps it in its database (`secret.session`); setting this replaces it and is never stored. **Changing it later** (or setting it for the first time) means every key saved on the website, storage keys included, has to be typed again, and the bot check is off until then | generated |
| `SESSION_COOKIE_NAME`, `SESSION_TTL_SECONDS`, `SESSION_COOKIE_SECURE` | Session cookie name, lifetime (whole seconds, 1 to 31,536,000, a safety bound) and the `Secure` flag (`true` or `false`) | `euno_session`, 86400, `true` |
| `BOT_CHECK` | `off` switches the bot check off whatever the website says. Only for getting back in after wrong keys | unset |
| `SETUP_CODE` | The one-time code that creates the first admin (any string you choose, kept private). Works only while no admin exists, so it is ignored once one does. Unset on the Node host with one instance: while no admin exists, a new code is made at each start and written to the log (a host that may run several copies without saying so, such as an autoscaling one, needs `SETUP_CODE` set). Unset anywhere else: first-admin setup is off and the setup route answers its generic failure. To recover when the only admin is locked out, see [ADR 0004](../decisions/0004-control-plane-concurrency-and-auth.md), decision 4 | unset |
| `IP_HASH_SALT` | Salt for hashed anonymous rate-limit keys. Unset: generated once and kept in the database (`secret.ipHash`) | generated |
| `DB_MAX_BATCH_SIZE` | Largest database batch the plan allows (whole number, at least 1) | the adapter's own default |
| `PBKDF2_ITERATIONS_CEILING` | The host's own cap on password-hashing rounds, applied on top of the admin's `security` setting (whole number, at least 1). The Cloudflare entry sets 100,000, the Workers limit stated in the code comment of the auth adapter (INFERRED from that comment, not re-checked against Cloudflare's docs); other hosts leave it unset | unset (Cloudflare: 100000) |
| `R2_PUBLIC_URL`, `R2_ACCOUNT_ID`, `R2_BUCKET_NAME`, `R2_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY` (Cloudflare host); `S3_ENDPOINT_URL`, `S3_REGION`, `S3_BUCKET`, `S3_ACCESS_KEY_ID`, `S3_SECRET_ACCESS_KEY`, `S3_PUBLIC_BASE_URL`, `S3_TARGET_ID` (Node host) | **Older installs only.** Storage is set up in Admin, Settings, Storage (section 3). If a full set is present (all of R2's five, or S3's six), the first start copies it into that list once, as "Main storage", with its cap and on/off switch, and keeps the same id so stored files are still found. On the Node host, new uploads to the disk are then switched off. After that the values are ignored: delete them. A partial set is ignored | unset |
| `DATABASE_URL`, `DATABASE_AUTH_TOKEN` | Node host only. A `file:`, `libsql:`, `https:` or `wss:` address, and the Turso token if it needs one | `file:./data/euno.db` |
| `MEDIA_DIR` | Node host only. The folder for files kept on disk | `media` beside the SQLite file, else `data/media` |
| `PUBLIC_URL` | Node host only. The site's address alone (`https://radio.example.com`). File addresses then start with it; unset, they are paths (`/media/...`), which work behind any proxy. Set it if other websites or programs read the station's file addresses without `@euno/client` | unset |
| `INSTANCE_COUNT` | Node host only. How many copies of the server you run. Above 1 it refuses to start with a `file:` database, or while the disk holds files; the disk is then not used. It is what you declare; nothing counts the copies | 1 |
| `REQUEST_TIMEOUT_SECONDS` | Node host only. The longest one request may take to arrive, uploads included (1 to 86,400) | 900 |
| `EUNO_START_SECONDS` | `npm run serve` only. How long a newly installed version may take to answer before the old one is put back | 120 |
| `PORT`, `CLIENT_ADDRESS_HEADER` | Node host only. Port to listen on; the name of a header your own proxy sets with the visitor's address (first value used). Unset: the connection's address | 8080; connection address |

**Why these stay on the host.** Each is needed before the site can run, or protects the database itself: the database address and token (nothing can be read without them), `SETUP_CODE` (it proves who may create the first admin, before anyone can sign in), `SESSION_SECRET` (it opens the keys saved on the website, so it is safest outside that database; optional), and the values that describe the machine (folders, ports, proxy headers, plan limits, the number of copies).

**Set up on the website.** Keys of other services are typed on the site, by an admin, and kept in the database with secrets encrypted under the session secret (the same limit as for storage keys, [ADR 0003](../decisions/0003-runtime-stack-platform-adapters-and-portability.md)): storage (Settings, Storage), voice (Settings, Voice), and sign-in with another account, sign-in from your own website and the bot check (Settings, Advanced; the password is asked again and the change is in the audit log). A change applies at once on the server that saved it and within `server.storageListCacheSeconds` (seed 30) on others. Server-called addresses typed there must be public `https` or `wss`.

**Older installs** that set these on the host (`CLOUDFLARE_VOICE_*`, `DAILY_API_KEY`, `LIVEKIT_*`, `TURNSTILE_*`, `OAUTH_*`, `CROSS_ORIGIN_SSO_*`): the first start copies each complete set to the website once, and they are not read after that, so delete them. An incomplete set is logged and not used. If wrong bot check keys lock everyone out, set `BOT_CHECK=off` on the host, sign in, fix the keys or switch the check off, then remove the setting.

**Web pages on the Node host:** `npm run build:node` builds the pages (`dist/client/`) and the server, and the server sends them itself (`hosts/node/pages.ts`): real files as they are, any other address outside `/api` gets the app page. Cloudflare does the same with its static assets.

The host also supplies what only it knows: its bindings, and how to read the visitor's address (`cf-connecting-ip` on Cloudflare). `DB_MAX_BATCH_SIZE` reaches the D1 adapter and the libSQL adapter (no limit when unset on libSQL; no hardcoded cap). `CLIENT_ADDRESS_HEADER` must name a header your proxy sets itself and a visitor cannot forge: do not name `x-forwarded-for` unless your proxy overwrites it (the first value is the one a visitor can fake). On the Node host, a bind-mounted data folder must be writable by the container's `node` user (a named volume is).

**Admin settings (stored in the app database).** Everything that is a tuning number, as opposed to a secret or a binding, is an admin setting kept in `app_settings` as one JSON value per group, key `settings.<group>`. Code: `platform/settings/` (the groups, their seed defaults and their safety bounds) and `platform/adapters/settings/` (the cached reader and writer). Rules:

- The numbers in `platform/settings/groups.ts` are **seed defaults**: where a fresh install starts. Values that came from core code are imported from `core/`, so each seed has one home. Most are UNVALIDATED tuning guesses and say so where they are defined.
- A group nobody saved, or whose saved value is damaged or out of range, gives its seed defaults. A saved value that misses a field added later gets that field from the defaults.
- Site admins read and replace a group with `GET` and `PUT /api/admin/settings/<group>`. A `PUT` names every field of the group; unknown fields and values outside the safety bounds get the generic 400. The bounds are there so a typo cannot break the app (for example a timeout of zero); they are not product limits.
- The browser reads the groups marked `public` in `platform/settings/` from the cacheable `GET /api/station-settings` (for example `playback`, `loudness`, `station`, `appearance`, `homepage`, `player`, `clocks`). `@euno/client` has `getStationSettings()`. Groups marked `admin` (for example `voice`, `rateLimits`, `security`, `storage`) are never in that answer.
- In the `clocks` group, `clientTimeoutMs`, `clientMinTimeoutMs` and `clientClockSamples` reach a `@euno/client` client once it has read the settings; options the integrator set win. `clientClockSamples` also sets the player's reads.
- Settings are cached in memory for `server.settingsCacheSeconds` (itself a setting, seed 30). A save applies at once in the instance that handled it; other instances catch up within that time. If the database cannot be read, or does not answer within `server.settingsReadTimeoutMs` (seed 3,000), the last known values stay.
- Usage limits and cleanup are older groups with their own routes (`/api/admin/usage`, `/api/admin/cleanup`).
- Request limits are one table, `rateLimits`, keyed by route scope. A route carries its own numbers only as the fallback for a scope with no saved value; a test keeps the table and the routes in step.
- Not stored here, on purpose: secrets and bindings (host config, above), the Cloudflare tracing sample rates in `wrangler.jsonc` (a deploy file the platform reads before the app runs), true protocol invariants (listed in the roadmap, Phase 2 step 11), and a few small fixed values in module code, such as the MCP list cache time.

**Day-one hosts.**

| Host | Label | Why |
|---|---|---|
| Cloudflare Workers + D1 + R2 + Durable Object | **Primary, to be tested first** | Everything Euno needs is one account; the code already targets it (`wrangler.jsonc`) |
| Node in a container (SQLite file on a disk) | **Tested after Cloudflare** (after the whole site is built; order in [roadmap](../roadmap.md)) | One entry covers Fly.io, Oracle Always Free, a home server and any Docker host; no extra service. Needs an always-on process, which Euno allows but never requires (ADR 0003) |
| Cloud Run, Vercel, Netlify, Render, anything else | **Should work** | Same Node entry (Cloud Run, Render) or a thin wrapper (Vercel, Netlify), with the database from section 3. Not tested |

Nothing moves from "should work" to "tested on" without a recorded run.

---

## 2. Coordinator: it lives in the app's own database (decided)

**Decision.** There is no separate coordinator service. `SqlCoordinator` implements `Coordinator` on top of the `Database` contract. Cloudflare keeps its Durable Object.

**Why this works (VERIFIED against the repo, `platform/contracts/coordinator.ts`, `platform/adapters/cloudflare/ChannelCoordinator.ts`).** All six operations are "read one row, decide, write that row": acquire, renew, release, force-release, rate-limit counter, usage counter. Each fits one conditional SQL statement (`INSERT ... ON CONFLICT DO UPDATE ... WHERE ... RETURNING`, `UPDATE ... WHERE holder = ? AND expires_at > ?`, `DELETE ... WHERE holder = ?`). None needs a lock held across two calls. Its tables (`channel_leases`, `rate_limits`, `usage_counters`) are in `platform/db/schema.ts`.

**Per database (labels):**

| Database | One-statement atomic? | Label |
|---|---|---|
| SQLite file, one process (Node) | Yes, full SQLite | VERIFIED (it is SQLite); a lease stays correct only with **one process** |
| Turso / libSQL | Each standalone statement runs in an implicit transaction ([Turso transactions](https://docs.turso.tech/sql-reference/statements/transactions)) | VERIFIED for atomicity; that `RETURNING` works over its HTTP client is INFERRED (SQLite feature), checked by the shared test below |
| Cloudflare D1 | Single-threaded per database; `batch()` is one transaction ([D1 limits](https://developers.cloudflare.com/d1/platform/limits/)) | VERIFIED; `ON CONFLICT ... RETURNING` on D1 is INFERRED |

**Why Cloudflare keeps the Durable Object.** On the D1 free plan every rate-limited request would spend rows-written from the same 100,000-per-day budget as real data, and an index doubles the writes per row ([D1 pricing](https://developers.cloudflare.com/d1/platform/pricing/), VERIFIED). The Durable Object has its own budget, is already built, and costs no setup. Both implementations pass **one shared contract test suite** (same cases, run against each).

**Rule that keeps this safe: a Node entry running more than one process must use a libSQL/Turso database, not a SQLite file.** The deployer declares the number with `INSTANCE_COUNT` (default 1); above 1 the Node host refuses to start with a `file:` database, and also without S3 storage, because a disk is one instance's own (a shared network volume is not supported: nothing here has been checked on one). The host cannot see how many copies really run, so a second copy started without the setting is not caught.

**Clock.** Instances supply `now`. Leases last tens of seconds, so small skew is acceptable (INFERRED). `SqlCoordinator` uses the instance clock; a database clock is not used.

**What was not needed:** Turso as a coordinator on top of D1, Redis-style stores, row locks, interactive transactions.

---

## 3. Services per host, and the database decision

Euno needs four things from outside the code: a **place to run**, a **database**, **object storage** for audio, and (only for live shows) a **voice provider**.

**Database (decided).** One dialect, SQLite (ADR 0003 decision 1 stands). Three adapters behind `Database`:

1. `D1Database` (Cloudflare binding), exists.
2. `LocalDatabase` (SQLite file via `node:sqlite`), exists. Always-on hosts.
3. `LibsqlDatabase` (`@libsql/client`: Turso over HTTP, or a libSQL file), exists; tested on a local libSQL file only, Turso itself is UNKNOWN until run. The default for every host that has no free SQLite of its own: Cloud Run, Vercel, Netlify, Render.

Turso Free: 100 databases, 5 GB, 500M rows read and 10M rows written per month, no card; past a limit on any one metric the databases are blocked until upgrade ([Turso pricing](https://turso.tech/pricing.md), **VERIFIED**). That hard stop is why usage tracking (section 5) covers the database too.

Not chosen, and why: Postgres from Vercel or Netlify (a second SQL dialect to maintain, rejected in ADR 0003; Netlify Database's free plan allows 48 compute units per database per period and sleeps after 5 idle minutes, [Netlify docs](https://docs.netlify.com/build/data-and-storage/netlify-database/billing-and-usage/), **VERIFIED**, and constant polling would exhaust that, **INFERRED**). D1 over its REST API from outside Cloudflare: **UNKNOWN** (rate limits and latency not stated in the docs read); it is **deferred** until someone tests it, because it would remove the Turso account only if it works.

**Object storage (decided by the owner, 2026-12-02): any S3-compatible provider.** `ObjectStorage` takes a generic S3 endpoint, region, bucket and credentials per storage target (several targets can be pooled, as `MultiBucketObjectStorage` already does). Nothing in the contract or config names a vendor. Cloudflare R2 is one option among others: R2 gives 10 GB, 1M Class A, 10M Class B per month and free egress ([R2 pricing](https://developers.cloudflare.com/r2/pricing/), **VERIFIED**); Backblaze B2 and Tigris were checked in the earlier hosting report (10 GB; 5 GB with a 100,000 GET cap; **VERIFIED** there). Whether R2's free tier needs a card on file: **UNKNOWN** (the pricing page does not say; checked 2026-12-02). The app uses no R2 bucket binding: a binding cannot sign upload links ([presigned URLs](https://developers.cloudflare.com/r2/api/s3/presigned-urls/), read 2026-12-11), so every storage, on every host, is added on the Storage page with its S3 keys. On Cloudflare's free plan, reads and deletes in a storage therefore count against the 50 requests to outside services that one request may make ([Workers limits](https://developers.cloudflare.com/workers/platform/limits/), read 2026-12-26). **The bucket must allow `GET` and `PUT` from the site's address, with the headers `content-type` and `if-none-match` (CORS)**, or listeners cannot play the files and uploads fail. Also allow `range`: a browser that asks first for a ranged read otherwise starts tracks by timer ([ADR 0001](../decisions/0001-core-broadcast-architecture.md), decision 6). Whether other S3 providers behave the same for ranged reads, conditional writes and presigned uploads is **UNKNOWN** until each is tested; the adapter's tests run against a recorded provider, not a mock. (`LocalObjectStorage` is in memory, for tests.)

**Local disk (the Node host, built).** With one copy of the server, audio and pictures are files in `MEDIA_DIR` (`platform/adapters/disk/`), behind the same `ObjectStorage` contract, as the target `local`. No setup step. The app itself serves them under `/media`:

- **Uploads** use a link signed with a key derived from the session secret. It fixes the key, the type, the exact length, the expiry and write-once; anything else gets 403, a repeat of a write-once upload 412. Bytes stream to a temporary file and take their name in one step, so a broken upload leaves nothing.
- **Reads** are public, like a public bucket: `HEAD`, one byte range (206, or 416), `ETag`, any site (CORS `*`), and `Cache-Control: immutable` for `server.localMediaCacheSeconds`.
- **The `storage` settings** (on/off, size cap) apply to it; the Storage page lists it as "This server". The seed cap of 10 GB is the same as for a bucket; raise it on the Storage page if the disk holds more. Free disk space itself is not checked (a full disk answers 507).
- **Storage added on the Storage page** takes over only once the disk is at its cap or switched off.
- **Moving to a bucket:** add it on the Storage page and switch off new uploads for "This server". Files already on disk stay served from `/media` as long as the folder is there. Nothing moves them.
- **A host whose disk is thrown away** at restarts (many serverless container hosts) loses these files: use a bucket there. The app cannot tell such a disk apart.
- **Backups:** the database and `MEDIA_DIR` together are the station.

**Public answers (the Node host).** Cacheable public reads are kept in this process's memory for as long as their `max-age` says (`server.answerCacheMaxEntries`, `server.answerCacheMaxBytes`; 0 turns it off). Nothing canonical is kept there, and each instance keeps its own. As on Cloudflare, a change can take that long to show.

**Voice (decided in section 4).** Cloudflare first. Voice never blocks a host: the host only makes outbound HTTPS calls to the provider (**VERIFIED** in the earlier hosting report).

### Minimum setup per host

Common to all: a Git account if a deploy button is used (the Cloudflare button clones the repo into the user's Git account, [Deploy buttons](https://developers.cloudflare.com/workers/platform/deploy-buttons/), **VERIFIED**); one **setup code** (any string the person chooses; on a single Node server it can be left unset and read from the log) used once to create the first admin, then ignored.

| Host | Accounts | Secrets the person sets | Steps |
|---|---|---|---|
| **Cloudflare** | 1 (Cloudflare) + Git account, if R2 storage and Cloudflare voice are used; +1 per other storage or voice provider chosen | setup code; voice id and token only if live voice is wanted (INFERRED from the adapter) | Click the deploy button (D1 and the Durable Object are created for them, **VERIFIED**: supported-resources list). Open the site, enter the setup code, create the admin, then add a storage on the Storage page (the bucket, its public address, keys and CORS rule are made at the provider) |
| **Node container: Fly, Oracle, home server** | 0 to 1 (host) + one voice provider for live shows; an S3 provider only if the files should not be on the disk | setup code; voice values | `docker compose up -d` (HTTPS included) or `fly launch` with a volume. SQLite file created and migrated at start; the setup code is printed in the log if none is set |
| **Cloud Run / Render** | host + Turso + any S3 provider + a voice provider = 3 to 4 (3 when R2 and Cloudflare voice share one Cloudflare account); Cloud Run also needs a billing account ([Cloud Run pricing](https://cloud.google.com/run/pricing), wording **VERIFIED**, card requirement **INFERRED**) | setup code, Turso URL and token, voice values | Deploy the container, set the values, add a storage on the Storage page |
| **Vercel / Netlify** | host + Turso + S3 provider + voice provider = 3 to 4 (same sharing rule) | same | Deploy, set the same values. Vercel Hobby cron is once a day (**VERIFIED**, earlier report), which is why there is no cron (below) |

So the honest minimum is **1 account on Cloudflare (R2 + Cloudflare voice), 0 to 1 on an always-on host with local-disk storage, and 3 to 4 on other serverless hosts** (host, Turso, storage, voice; storage and voice can share one Cloudflare account). The extra accounts are the price of "no free SQLite or storage there"; they are not hidden. The owner accepted Turso as the database on such hosts.

### What is automated so the person does less

- **No manual migrations.** The app applies its own migrations at start (first request on serverless), through the `Database` contract, using the bundled SQL files and a `schema_migrations` table (code: `platform/db/migrator.ts`, started by `worker/bootstrap.ts`). The same code path runs on every host. That DDL works through D1's binding is **VERIFIED on local D1 only** (`wrangler dev --local`, 2026-12-11) and **UNKNOWN** on hosted D1 until a real deploy; the fallback is the documented command `wrangler d1 migrations apply euno-db` in the deploy script, used instead of the app's own migrations and only on a database the app has not touched (the app adopts wrangler's record, but wrangler does not know the app's `schema_migrations`). A database built with `drizzle-kit push` or `migrate` is not adopted: its first migration fails and the app answers 503 until fixed by hand.
- **No generated-secret chores.** `SESSION_SECRET` and `IP_HASH_SALT` are optional. If unset, Euno generates strong values once and stores them in the database. Tradeoff, stated plainly: anyone who can read the database can then forge sessions, but such a person already holds the password hashes and sessions; the database is already the trust boundary. Setting the environment variable overrides this. Code: `platform/db/generatedSecrets.ts`; values live in `app_settings` under keys `secret.*`, which the settings routes never list.
- **No cron anywhere.** Expired uploads and stale leases are swept lazily: after a successful admin or studio request the app starts a sweep if the admin's interval has passed (ADR 0003, decision 6). Auto-DJ already needs no cron (ADR 0004). Removes Cloud Scheduler, Vercel's daily cap and Cloudflare cron config from every setup.
- **A setup script per host** prints the exact manual steps left, so nothing is found by failure. Built for Cloudflare only (`scripts/setup-cloudflare.mjs`); others are not built yet (see the roadmap).
- **Off by default:** Turnstile, extra storage buckets, extra voice providers. Rate limits are the main abuse defence (ADR 0004).

---

## 4. Voice

**Contract (ADR 0003, decision 7).** `VoiceTransport` is provider-neutral (`platform/contracts/voiceTransport.ts`):

- `capabilities`: audio only, maximum participants (or unknown), and the metric the free allowance is measured in.
- `openRoom(channelId, sessionId)` returns the provider's own room reference. The caller stores it in the polled studio state; adapters keep no state.
- `createJoin(roomRef, participantId, role, ttl)` returns a **join descriptor**: provider id, client kind (which browser library to load), endpoint, token, expiry, room reference. Roles and permissions stay in Euno; an adapter only maps a role to its own concept (for Cloudflare, a preset name).
- `closeRoom(roomRef)`, safe to call twice.
- Usage: the router sends measured usage to a `VoiceUsageSink` with the provider's neutral metric. A `VoiceBudgetView` (implemented over the shared limits evaluator in `platform/adapters/voice/usageBinding.ts`) tells the router if a provider is `ok`, `prepare`, `switch` or `exhausted`. It answers `exhausted` at the hard limit, `switch` at the soft limit while automatic protection is on, `prepare` once usage reaches the admin's prepare percent of the hard limit (`voice.prepareAtPercent`, needs a hard limit), and `ok` otherwise (limits off, limit off or none set).
- Errors carry a kind and a generic message; provider detail goes to logs only (ADR 0004).
- The **router** (`platform/adapters/voice/`) picks the provider by priority and remaining budget (the order is the admin's stored `voice` priority; the transport order is the fallback). `planVoice` is a pure function of priority, budget states, the active provider, the providers already used in this show and the auto-switch flag (the stored `voice` setting). The composition root builds the router with every configured provider (Cloudflare, Daily, LiveKit) and the shared limits and usage counting. `VoiceShowService` (`worker/voiceShows.ts`) runs one show per channel on top of it, and the voice routes call that service.

**Providers.**

| Order | Provider | Free allowance | Label |
|---|---|---|---|
| 1 | **Cloudflare** | SFU: first 1,000 GB egress per month free, shared with TURN ([SFU pricing](https://developers.cloudflare.com/realtime/sfu/pricing/)); RealtimeKit: 10,000 audio participant-minutes per month ([pricing](https://developers.cloudflare.com/realtime/realtimekit/platform/pricing/)) | VERIFIED |
| 2 | **Daily** (first backup; adapter written, not yet tried on a real account) | 10,000 free minutes per month ([Daily pricing](https://www.daily.co/pricing/webrtc-infrastructure)); audio-only is billed at the lower rate unless a video track is sent (Daily docs, read 2026-12-11); card requirement UNKNOWN | VERIFIED / UNKNOWN |
| 3 | **LiveKit Cloud** (second backup; adapter written, not yet tried on a real account) | Build plan: 100 concurrent participants, 5,000 WebRTC participant-minutes and 50 GB downstream per month, requests fail once used ([limits](https://docs.livekit.io/deploy/admin/quotas-and-limits/), read 2026-12-11); whether a card is needed is not stated | VERIFIED (page read 2026-12-11) / UNKNOWN |

**Voice starting values (decided 2026-12-04).** These are seed defaults only. They ship as dated preset data with the source and the date checked, like the D1 and Workers presets, and the admin can change every one. None is a constant in code.

| Setting | Cloudflare (`cloudflare`) | Daily | LiveKit Cloud |
|---|---|---|---|
| Metric | `voice.minutes`, counted per provider, per month | same | `voice.minutes` per month, and `voice.peak_participants` per day (see below) |
| Hard limit | 10,000 (RealtimeKit free tier, audio-only participant-minutes) | 10,000 (free minutes per month) | 5,000 minutes a month (Build plan); none for people at once, the admin sets it |
| Source label | VERIFIED 2026-12-02 ([pricing](https://developers.cloudflare.com/realtime/realtimekit/platform/pricing/)) | VERIFIED ([pricing](https://www.daily.co/pricing/webrtc-infrastructure)); whether a card is needed is UNKNOWN | VERIFIED 2026-12-11 ([limits](https://docs.livekit.io/deploy/admin/quotas-and-limits/)): 5,000 participant-minutes a month and 100 concurrent participants |

- **Switch (soft limit):** 80% of the hard limit, the same as the D1 and Workers presets.
- **Prepare threshold:** 70% of the hard limit. This is a choice made for Euno, not a provider figure.
- **Auto-switch:** on by default. Provider order: Cloudflare, Daily, LiveKit.
- **At 100%:** listeners keep music and see "live voice paused". The DJ's voice is never cut.
- **LiveKit** counts two things (minutes decided by the owner 2026-12-11; the people metric 2026-12-04). Minutes: `voice.minutes` per month, seed 5,000 (Build plan, VERIFIED 2026-12-11), switch at 80%, like the other providers. People at once: `voice.peak_participants` per UTC day, a **high-water mark**: each join reports how many people are in the room now plus the joiner (from LiveKit's `ListParticipants`), and only the rise over the highest count already seen is added, so the counter reads as the day's peak. No seed ships for people at once; the admin sets one (LiveKit's free plan allows 100 at once, VERIFIED 2026-12-11). The budget view answers the worst state of the two. Two joins that both see a new peak at the same moment (in two instances, or in one instance across a network wait) each add their rise, so the counter can read higher than the real peak; that errs toward switching early.
- **Cloudflare SFU egress is not used:** the adapter uses RealtimeKit, so the 1,000 GB SFU figure does not apply to it.
- **Stored voice settings (VERIFIED in code and tests):** the `voice` setting group holds auto-switch, the pause rule (`pauseListenersWhenExhausted`, default on), provider priority, the prepare percent, the provider call timeout, the longest join token life, which HTTP statuses count as "unavailable", how long one issued join stays valid (`joinTtlSeconds`, seed 600, UNVALIDATED) and how long a show with no DJ join lasts before it counts as over (`sessionIdleSeconds`, seed 6 hours, UNVALIDATED), how often a join retries when another request changed the same show (`saveAttempts`, seed 3, UNVALIDATED), and the minutes counted for a listener (`listenerJoinMinutes` seed 1, `listenerHeartbeatMinutes` seed 1, both UNVALIDATED). Request shapes in the Daily and LiveKit adapters are INFERRED from the providers' docs (not checked by a real call); the `ListParticipants` answer shape (`participants` list) is INFERRED too. The router and the adapters read them on every call, so a saved change applies at once.
- **Shows and routes (built, tested with fake providers only).** A show is one channel's live voice session.
  - Its state (`VoiceSessionState`: active provider, providers used, each provider's room) is a row in `voice_sessions`, saved with a compare-and-set on a version counter, so any number of app instances can serve one show and two requests cannot open two rooms.
  - `POST /api/studio/voice/join` (needs studio access to the channel) starts or joins the show and answers with a join, and with a second join on the next provider when the active one has reached the prepare threshold (the pre-warm); `POST /api/studio/voice/state` answers which provider the show is on (no join, nothing counted); `POST /api/studio/voice/end` closes the rooms;
  - `POST /api/voice/listen` (public, rate limited) answers `joined`, `paused` ("live voice paused") or `off` (no show); `POST /api/voice/heartbeat` (public, rate limited) is the listener's "still here" signal and answers `counted` or `off`.
  - Every failure is the same generic 503. Listeners never open a room except to follow a switch. The DJ is never paused. A DJ's client must call `join` again before the join expires (every `joinTtlSeconds`) and a listener's client likewise; both browser sides are built (`app/features/voice-listener`, `app/features/studio/model/voice.ts`).
- **Usage is estimated.** A DJ join counts its whole life in minutes, rounded up (a person who leaves early is still counted, so the counter errs toward switching early).
  - A listener join counts only `listenerJoinMinutes` (seed 1); after that the listener's browser sends `POST /api/voice/heartbeat` about once a minute while connected, and each accepted signal counts `listenerHeartbeatMinutes` (seed 1) on the show's current provider. The signal is rate limited per visitor (seed 5 per 300 s), and joins are too (seed 5 per 120 s), so one visitor can count about 3.5 minutes per minute on average (the limiter uses fixed windows, so short bursts at a window edge can be about double); many addresses are not stopped by this, and the DJ is never cut when the allowance runs out.
  - The server cannot see who is really connected, so a browser that never sends the signal is undercounted and the real-account run compares the estimate with the provider's own numbers (UNKNOWN until then).
  - Every listener join also costs one database read and one provider call each `joinTtlSeconds`, so a large audience uses Worker, D1 and provider request allowances; no load test has been run (UNKNOWN). A show's idle clock moves only on a DJ join; a listener's follow-the-switch save keeps the old time.


**Cloudflare adapter: RealtimeKit (decided 2026-12-02).** The raw SFU API lists sessions and tracks only, with no rooms or participant tokens (VERIFIED, [API spec](https://developers.cloudflare.com/realtime/static/realtime-api-2024-05-21.yaml)). RealtimeKit has them: create a meeting (`POST /accounts/{account_id}/realtime/kit/{app_id}/meetings`) and add a participant (`POST .../meetings/{meeting_id}/participants`, body `custom_participant_id`, `preset_name`, optional token window), which returns `data.token` (VERIFIED, [add a participant](https://developers.cloudflare.com/api/resources/realtime_kit/subresources/meetings/methods/add_participant)). Auth is a Cloudflare API token.

- Pricing page (VERIFIED, fetched 2026-12-02): 10,000 audio-only participant-minutes included each month for all accounts, including Free ([pricing](https://developers.cloudflare.com/realtime/realtimekit/platform/pricing/)). Whether a participant counts as audio-only is set by the preset's meeting type.
- Setup: the admin creates four audio-only presets in the RealtimeKit app and gives Euno their names. Decided 2026-12-10: Euno always uses the names the admin gives and never creates presets itself. Whether Cloudflare also ships ready-made audio-only presets is UNKNOWN (listed in the roadmap after Phase 5); if it does, the setup script may print their names as a hint.
- The API reference lists no call that ends a meeting; a session ends shortly after the last participant leaves ([concepts](https://developers.cloudflare.com/realtime/realtimekit/concepts/)), so `closeRoom` does nothing.
- Listeners who receive voice are participants and use minutes (INFERRED). Whether a cheaper listen-only or livestream path exists is UNKNOWN.
- Tests check the documented request and response shapes with the examples from the reference. Not yet tried on a real account (UNKNOWN; listed in the roadmap after Phase 5). The unit differs between providers (minutes versus egress data), which each adapter's usage metric handles.

**Switching (as seamless as possible, decided by the owner).** Euno does not move a call; it changes what clients are told to join. The design aims for the shortest possible audio gap:

1. **Prepare early.** At a "prepare" threshold, lower than the switch threshold (both admin settings), the router names the next provider with budget and issues a backup join descriptor in the polled studio state (ADR 0001) with a new generation number.
2. **Pre-warm.** The DJ's client joins the backup room and publishes there while still publishing to the active one. Listeners' clients join the backup and keep it silent. This overlap is short and costs both providers' budgets briefly; it is limited to the minutes around the switch.
3. **Flip.** When the backup track is live and heard by the client, the client fades the old voice out and the new one in (a short crossfade), then leaves the old room.
4. **Fallback.** If pre-warming is not possible (client library not yet loaded, device limits, or the backup's budget cannot cover the overlap), the client does a plain leave-and-join on the next poll.
5. **What stays honest:** with pre-warm the gap should be a crossfade, without it about one poll interval plus join time. Both are **INFERRED**; the real gap is to be measured on the real providers before any wording like "seamless" is used in the product or docs (ADR 0003). Music is unaffected because it comes from storage, not the voice service. A DJ whose browser cannot publish to two providers at once falls back to step 4.
6. **No flapping:** after a switch Euno does not switch back during the same show; it re-evaluates at the next show.
7. Euno never hard-cuts a call at its own threshold. The provider's own limit is the hard stop; the thresholds exist to switch before it.
8. **If the limits store cannot be read,** the router treats every provider as having budget (and logs it), so a broken store never cuts the DJ; listeners may then overspend until it recovers. **If the DJ's provider fails to join,** the router tries unused providers first, then already-used ones: the DJ is never cut, even if that means going back within a show.
9. **No backup configured, or all near limits (decided by the owner):** listeners keep hearing music and see "live voice paused"; the DJ's voice is never cut; a configured backup is always tried first. Admin can turn auto-switching and shedding off (section 5).

Listener count drives voice usage (ADR 0001). When the budget runs out, see the last point above.

---

## 5. Usage and limits: one model on every host

**Metrics have neutral names**, registered by the adapter that causes them, never by vendor product. Counted today: `db.rows_read`, `db.rows_written`, `storage.writes`, `storage.reads`, `http.requests`, `voice.minutes`, `voice.egress_bytes`, `voice.peak_participants`, `storage.bytes`. Each metric carries a **provider id** (which database, bucket or voice provider) and a **window**: day or month (UTC), or `current`.

- **`storage.bytes`** is not counted up. It is what each storage target holds now, read from the app's database (stored files plus uploads in progress), one source per target. It falls when files are removed, and no window resets it. A limit on it applies beside the target's own soft cap: a target that would reach the limit takes no new file (the next one does). Uploads can wait, so the soft limit stops them too while protection is on.
- **`voice.egress_bytes`** is an estimate, not a measurement: the participant-minutes counted for `voice.minutes` times the admin setting `voice.participantMinuteKb`, counted at the same moments, for Cloudflare, Daily and LiveKit. A limit on it moves and pauses voice as a minutes limit does. The seed, 450 KB, is **UNVALIDATED**: 40 kbit/s of Opus (the top of the range [RFC 7587 section 3.1.1](https://www.rfc-editor.org/rfc/rfc7587.txt) gives for full-band speech, read 2026-12-23) plus about 20 kbit/s of packet headers (INFERRED: 50 packets a second of about 50 bytes), for one stream received. What each provider really sends is UNKNOWN until a real call is measured. No preset ships for either metric.

**Where it is stored.**
- Counters (additive increments) are a `UsageStore`: the Durable Object on Cloudflare (`usage_counters`), the in-memory store for tests. On other hosts `SqlCoordinator` keeps the same counters in the `usage_counters` table (the Node host does). Code counts with `recordUsage(metric, provider, amount)`, which only adds to memory.
- Limits live in the app database in `usage_limits(scope, provider, metric, soft_limit, hard_limit, enabled)`; master switches and timings in `app_settings` under the key `usage`. The window (day or month) belongs to the source, declared by the adapter, because providers differ (D1 counts per day, Turso per month). Settings and counters are cached in memory for 30 seconds by default (an admin setting). A saved change applies at once in the instance that handled it; other instances pick it up when their cache expires. One change request is at most 100 statements so it stays one atomic batch (the `Database` contract rejects a batch over its `maxBatchSize` instead of splitting it). If the store fails, the last good data is served and the store is not retried for the cache time. `check` has no "essential" exemption: playback, login and health must simply never call it.
- Counting is **batched**: each instance accumulates in memory and flushes at most once per flush interval (admin setting, 10 seconds by default). There are no timers; the host entry flushes after the response (`waitUntil` on Cloudflare), so counting does not eat the write budget it protects.

**Behaviour.**
- A **source** is one metric for one provider (`cloudflare-d1` + `db.rows_written`). `check({metric, provider, amount, optional})` answers for that source only, so a full database budget never sheds voice. A limit counts as reached when used plus the amount about to be used is at or above it.
- Soft limit: warn in Admin, shed optional heavy paths (uploads, extra voice joins, optional features) and trigger voice switching (`shedOptional` in the answer).
- Hard limit: refuse that metric's action; essential paths (playback, login, health) are never refused.
- **Off switches** (ADR 0003): one master switch for limits (nothing is warned, shed or refused; counting continues), one for automatic protection (soft limits stop shedding and voice switching; hard limits still refuse), and one switch per limit. All are explicit admin choices.

**No hardcoded caps.** Limits ship empty. Provider **presets** are data in one file, [`platform/adapters/usage/plans.json`](../../platform/adapters/usage/plans.json), one entry per plan with the official source URL and the date checked, never applied silently. Entries exist for the Cloudflare Workers, D1 and RealtimeKit free plans, the Daily free plan and the LiveKit Build plan (minutes only). What to check, and where each number comes from: [provider-limits.md](../provider-limits.md). **Newer numbers without a rebuild:** a running station reads that file from the update repository's `main` branch (the `updates` settings: same switch and times as the update notice). A fetched entry replaces the built one only if it was checked on a later date and names things the build counts; anything else, or no answer, leaves the built one. When a plan's numbers differ from the ones the admin took, the Overview and the Limits page say so, and nothing changes until the admin picks "Use new limits" or "Keep my numbers" (what was taken is kept in `app_settings` under `usage.plans`). The setup checklist asks the admin one question: "Free plan, paid plan, or custom?" A free plan is a preset applied on the Limits page; on a paid plan, or for their own numbers, they type them under Usage or switch limits off. Presets are editable and are not documented as facts beyond their cited date.

**Honesty rule.** Euno counts its own calls; that is an estimate of what the provider bills. Admin shows it labelled "estimated by Euno". Reading provider analytics APIs is a later optional addition (ADR 0003 allows it). **Counted (VERIFIED by tests):** Worker requests and D1 rows read and written; on Node, requests answered and libSQL rows **returned** and changed (the client gives no figure for rows scanned, so a provider that bills scanned rows counts more); upload links made and reads the app itself does from storage (listeners fetch audio straight from storage, which Euno does not see; how much each storage holds is capped by its own setting); calls to the Cloudflare coordinator, and the rows its shared object writes (rows written by the per-channel objects for leases are not counted). **Shed or refused at a limit:** track, picture and recording uploads, the listening history, and voice joins. Playback, sign-in and health never ask. When the limits cannot be read, nothing is refused. Voice (built; counted only with fake providers so far): the voice routes report each issued join to the router, which counts it in the provider's own source (`voice.minutes` for Cloudflare and Daily, `voice.peak_participants` for LiveKit) through the usage sink; the budget view reads the same sources. These counts are estimates (section 4).

**Three limits the code leans on** (Cloudflare pages read 2026-12-22):
- **D1 batch size:** VERIFIED that the [D1 limits page](https://developers.cloudflare.com/d1/platform/limits/) sets no cap on statements in one `batch()`. Each statement keeps the single-query limits (100 bound parameters, 100 KB of SQL), and a batch counts as one query against the per-request limit (1,000 free, 10,000 paid; read 2026-12-26). Euno's own cap on a batch is a choice, not a D1 rule.
- **Durable Object rows written:** VERIFIED that the free plan allows 100,000 a day for SQLite-backed objects, and that deletes and each `setAlarm()` count ([pricing page](https://developers.cloudflare.com/durable-objects/platform/pricing/)). Euno counts the rows its shared coordinator object writes, not those of the per-channel objects.
- **`maxBytes` on an upload link:** VERIFIED in the code that the link signs `content-length` with that value, so it asks for exactly that length, not at most. Whether R2 or another provider refuses a different length is UNKNOWN until a real upload is tried.

---

## 6. What is left to do

The ordered task list lives in one place: [`../roadmap.md`](../roadmap.md).

---

## 7. Deferred, and the product questions

**Deferred (with reason):**
- D1 over REST from other hosts: UNKNOWN limits; test first, adopt only if it removes an account.
- Vercel Marketplace Postgres and Netlify Database: second dialect, small free limits.
- Provider analytics APIs: later, optional.
- Self-hosted SFU (LiveKit on a VM): heavy, needs open UDP ports; not a default.
- Turnstile by default: rate limits first.
- R2 card requirement, R2 public-access automation, deploy-button migration behaviour, Vercel Hobby terms, Cloud Run card: UNKNOWN, to be settled by a real deployment, never claimed before.

**Product decisions already made by the owner (2026-12-02), recorded in ADR 0003:**
1. Voice budget: when free voice runs out, listeners keep music and see "live voice paused"; the DJ's voice is never cut; a backup is tried first; the switch is as seamless as possible (section 4).
2. Accounts: Turso is accepted as the database on hosts without a free SQLite; storage is any S3-compatible provider; voice is Cloudflare or another provider (Daily, LiveKit). More accounts on those hosts are accepted.

**Open product questions:** none block this design. Product questions for the user, if any, are in [`../open-questions.md`](../open-questions.md).
