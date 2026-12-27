# 0003. Runtime Stack, Platform Adapters, Hosts, Usage & Voice

- **Status:** Accepted (rewritten in place 2026-12-02; this is the single current source for stack, hosts, `platform/` contracts, usage limits and voice)
- **Date:** 2026-11-29
- **Detail:** the full multi-host design, per-host setup, sources and VERIFIED / INFERRED / UNKNOWN labels are in [`../architecture/multi-host.md`](../architecture/multi-host.md). Read this ADR first; read that file only when working on hosts, storage, database, voice or usage.

## Context

`euno` must run at $0 on free tiers of Cloudflare **and other hosts**, must never require an always-on server, and must keep per-host code thin and setup short. Earlier versions of this ADR said "$0 on Cloudflare, portable elsewhere" and shipped free-tier figures with no sources; the project owner clarified the goal and independent audits of Phase 2 found the adapters Cloudflare-coupled and partly unverified. Nothing has been deployed or tested off Cloudflare yet.

## Decision

### 1. Application stack

- **Language:** strict TypeScript across `core/`, `platform/`, `modules/`, `app/`.
- **API:** **Hono** on Web-standard `Request`/`Response`/`fetch`, framework-neutral.
- **UI:** **React + Vite** client-routed SPA from static assets (no Worker CPU for static navigation); persistent player shell; Admin, `Prepare` and Studio views lazy-loaded so listeners never download studio code.
- **Database:** **SQLite dialect with Drizzle ORM**, one schema for every host.
- **Headless/embed:** public API served with the cross-origin policy in ADR 0004 (decision 5; built), embeddable `<iframe>` player and `@euno/client` SDK (`INTEGRATING.md`; `@euno/client/player` is the built-in player without its screens: it imports the headless `model/` code of the player and voice features, so there is one engine, not two); parameterized by `stationId` / `channelId`.

### 2. Serverless by design, many hosts

- Never *require* an always-on server, VPS or background process. Always-on hosts are valid extra targets.
- **No fixed allow-list of hosts.** Each host is labelled **Tested on** (a recorded run exists) or **Should work**. Nothing is "tested on" without a recorded run.
- **Day-one targets:** (1) Cloudflare Workers + D1 + R2 + Durable Object (primary, main test target; the repo is structured for the Cloudflare one-click deploy button, which creates D1 and the Durable Object); (2) Node in a container (recorded tests come after the whole site is built; their order is in the [roadmap](../roadmap.md), host-tests step) with a SQLite file (covers Fly.io, Oracle, a home server, any Docker host). Cloud Run, Vercel, Netlify and others are "should work". **Cloudflare is the main test target for the whole site; other hosts are tested only after the whole site is built** (decided 2026-12-04; this includes the Docker and Fly tests, which moved from Phase 2 step 8 to the host-tests step after Phase 5 in the roadmap). Render's free tier sleeps and has an ephemeral disk (VERIFIED in the hosting reports), so it is demo-grade and needs an external database.
- **Thin host entries:** one shared `createApp(services, config)`; each host has a small entry file that reads that host's settings, builds the `platform/` services and calls it (`hosts/cloudflare/worker.ts` and `hosts/node/server.ts` exist; the Node host has not run in a real container. Entries for other hosts are not built). Config is parsed once at start into one checked object; a missing service fails at start. No routes, rules or screens in an entry file. A host may keep answers of public cacheable reads: Cloudflare in its edge cache, the Node host in a bounded in-memory store that follows each answer's `max-age` (never canonical state).
- Provider-specific code stays behind `platform/` contracts, so adding a host means one entry file and at most one adapter.

### 3. `platform/` contracts

Application code talks only to these (never vendor SDKs; lint enforces it, except for the browser voice clients, which need the provider's library): `Database`, `ObjectStorage`, `Coordinator`, `VoiceTransport`, `Auth`, plus optional `BotGuard` (for example Turnstile). Cleanup is not a contract (see 6).

- **`Database`:** parameterized queries, one atomic `batch()` (all statements apply or none). A batch over the adapter's `maxBatchSize` is rejected, not split, so callers split bulk work themselves; the cap is set in config, not hardcoded. There is no interactive transaction in the contract, because D1 cannot give one. Adapters for Cloudflare **D1**, a **local SQLite file** (`node:sqlite`, one process only), and **libSQL/Turso** over HTTP. Turso is the default on hosts with no free SQLite (Cloud Run, Vercel, Netlify, Render). Postgres (Vercel/Netlify marketplace) and D1-over-REST from other hosts are not used for now (second dialect; REST limits UNKNOWN).
- **`ObjectStorage`:** **any S3-compatible provider**, configured per target by generic endpoint, region, bucket and credentials. Operations: presigned PUTs, `HEAD`, byte-range reads (a ranged read must return `206`), write-once conditional creates, deletes; requests are signed with WebCrypto SigV4, no vendor SDK. Targets are added on the Storage page, not set on the host (decided 2026-12-26); on the Node host the server's own disk is one without any setup, and keys an older install kept on the host are copied into the list once. Their secret keys are stored sealed (AES-GCM, key derived from the session secret), so a copy of the database alone does not reveal them when the owner set `SESSION_SECRET`; when the app made that secret it is in the same database, and changing the secret means typing the keys again. Targets can be pooled: each stored asset records its `storageTargetId`, new uploads go to the next target once a target reaches its admin-set soft cap, and existing assets keep serving from their original target. Storage bytes are counted exactly from the database (`SUM(bytes)`). No vendor name in the contract or config. Cloudflare R2 is one option. On the Node host with one instance, a **local-disk backend** (`platform/adapters/disk/`) is there without any setup: the same contract, with signed upload links, ranged reads and streaming, served by the app under `/media`; file addresses are paths unless `PUBLIC_URL` is set. Elsewhere bulk audio never passes through app compute; it is served from cacheable storage/CDN. With local disk it passes through the Node process, which is the price of needing no second account.
- **`Coordinator`** (leases, rate limits, usage counters): **lives in the app's own database**, no separate service. A `SqlCoordinator` implements each operation as one conditional SQL statement. Cloudflare keeps its Durable Object (own write budget, no setup). Both pass one shared contract test suite. A multi-process Node deployment must use libSQL/Turso, not a SQLite file, and S3 storage, not its disk: with `INSTANCE_COUNT` above 1 the Node host refuses to start otherwise. Never use KV for locks or counters.
- **`VoiceTransport`:** live room/session creation, participant tokens and track lifecycle behind the provider-neutral contract in section 7.
- **`Auth`:** see ADR 0004.
- **Keep each request lean** so it fits the host's free-tier CPU limit; never use per-listener database writes on hot paths.

### 4. Setup burden: as few accounts, secrets and steps as possible

- Accounts: Cloudflare host 1 (R2 + Cloudflare voice share it); always-on host with local disk 0 to 1; other serverless hosts 3 to 4 (host, Turso, an S3 provider, a voice provider; the last two can be one Cloudflare account). Accepted by the owner and stated openly.
- The app **migrates its own schema** at start through `Database` (fallback: documented `wrangler d1 migrations apply`, only on a database the app has not touched; a database set up that way is adopted, not migrated twice).
- `SESSION_SECRET` and `IP_HASH_SALT` are optional; if unset they are generated once and stored in the database (ADR 0004).
- One required value: a **setup code** used once to create the first admin. A single Node server prints one if none is set (ADR 0004, decision 4).
- **No cron on any host:** expired uploads and stale leases are swept lazily.
- A per-host setup script prints the manual steps left. Only Cloudflare's is built (`scripts/setup-cloudflare.mjs`); others are not built yet (see the roadmap). Turnstile, extra buckets and extra voice providers are off by default.

### 5. Usage tracking and admin-configurable limits (no hardcoded caps)

- Euno tracks its own usage of storage, database, requests and voice on every host, shown in Admin as "estimated by Euno".
- A **metric registry** that adapters declare into (one entry per metric and provider, with its window), and a cached **evaluator** that answers "is this metric of this provider over its limit?". Code: `platform/adapters/usage/`; contract: `platform/contracts/usage.ts`.
- **Neutral metric names** (for example `db.rows_written`, `storage.writes`, `http.requests`, `voice.minutes`, `storage.bytes`), each with a provider id and a window (a UTC day or month, or the current total for stored bytes, which is read from the database); no vendor product names in the generic contract.
- Counters live behind `Coordinator` and are **batched** so counting does not eat the budget it protects. Limits live in the app database as admin settings, cached briefly.
- **Nothing is hardcoded** (decided 2026-12-04, applies to the whole app, not only usage): limits, warning and switch thresholds, intervals, timeouts, rate limits, caps and sizes are admin-configurable settings. Shipped numbers are replaceable seed defaults. Only true protocol invariants are excepted (listed in the roadmap, Phase 2 step 11). Built: one settings store with a group per area (voice, request limits, studio lease, playback, drift servo, device tiers, transitions, loudness, voice bed, track selection, clocks, timeouts and caches, studio limits, password hashing), edited at `/api/admin/settings/<group>`; the playback and sound groups are also read by the browser. How it works: [multi-host.md](../architecture/multi-host.md), "Admin settings".
- **Limits ship empty.** Provider **presets** are dated data files with the official source URL, never applied silently; first-run setup asks "free plan, paid plan or custom".
- Soft limit: warn and shed optional heavy paths (and trigger voice switching). Hard limit: refuse that action; playback, login and health are never refused.
- **Admin can switch limits and automatic protection off** (master switches). Counters are written at real call sites; a metric that is not counted is described as "not wired".

### 6. Cleanup and scheduled work

Lazy sweeps on admin and coordinator requests replace cron. Auto-DJ needs no cron (ADR 0004).

- **How it works:** the shared app calls a `CleanupTrigger` after each successful admin or studio request. The trigger starts a sweep only if the admin's interval has passed since the last sweep anywhere. The time of the last sweep is kept in the app's database and claimed with one conditional write, so many isolates or processes racing still start one sweep per interval. Memory only limits how often one instance looks (at most once a minute), so a saved setting, including switching cleanup off, can take up to a minute to reach other instances. A database failure backs off the same way. An upload whose object cannot be deleted is postponed by one interval so it cannot block the rows behind it. A failed sweep is logged and retried at the next interval.
- **Admin settings** (stored in the database, with defaults until saved): on/off, interval, chunk size, chunks per run, grace time after an upload reservation expires. Nothing is hardcoded as a limit.
- **Hosts:** the trigger and sweeper work on any host that has a database and object storage. A host that cannot supply storage yet passes no cleanup service and nothing runs.

### 7. Voice: several providers behind one contract

- **Contract:** provider-neutral `VoiceTransport` (`platform/contracts/voiceTransport.ts`): capabilities, `openRoom`, `createJoin` returning a **join descriptor** (provider, client kind, endpoint, token, expiry, room reference) and `closeRoom`. Adapters keep no state; each provider's room reference is kept in the show's state, stored in the app database (`voice_sessions`). Usage goes through a `VoiceUsageSink` and budgets come in through a read-only `VoiceBudgetView`, which the shared limits evaluator implements.
  - The **router** (`platform/adapters/voice/`) picks a provider by admin priority and remaining budget; its decision logic is one pure function (`planVoice`).
  - Roles stay in Euno. The show state is stored in the app database (`voice_sessions`, compare-and-set) and the voice routes use it; detail in [multi-host.md](../architecture/multi-host.md), section 4.
- **Providers, in order:** Cloudflare first, then Daily, then LiveKit Cloud (backups after the first; decided 2026-12-04; the Daily and LiveKit adapters are built, `DailyVoiceTransport` and `LiveKitVoiceTransport`, and not yet tried on a real account (UNKNOWN); LiveKit counts minutes and people at once, `voice.peak_participants`).
  - **Cloudflare uses RealtimeKit** (rooms are meetings, joins are participants with a token), because the raw SFU has no rooms or participant tokens (VERIFIED against the [API reference](https://developers.cloudflare.com/api/resources/realtime_kit/subresources/meetings/)). The adapter is `RealtimeKitVoiceTransport`. The admin creates four audio-only presets (host, cohost, guest, listener) in the RealtimeKit app; their names are configuration.
  - Its tests check the documented request and response shapes; no adapter has been tried on a real account (UNKNOWN; listed in the roadmap after Phase 5).
- **Switching is as seamless as possible.** Between joins the DJ's browser asks which provider the show is on (`POST /api/studio/voice/state`, no join issued, no use counted) at the voice client's re-check interval. At a "prepare" threshold its join carries a backup join and it sends the microphone to both rooms; at the switch point it joins again at once, which moves the show (a listener's join moves it only once the provider is used up, so listeners never arrive before the DJ).
  - A listener's "still here" signal answers where the show is now, or that voice is paused, so they follow within one signal; after a switch it keeps sending to the old room until a listener's join there has run out.
  - A listener connects the new room before leaving the old one. A plain reconnect is only the fallback. The real gap is measured before anything is called seamless. No switching back within a show.
- **When free voice runs out:** listeners keep music and see "live voice paused"; the DJ's voice is never cut; a configured backup is always tried first. Thresholds and auto-switching are admin settings and can be turned off.
- **Preset values (decided 2026-12-04).** No limit applies until the admin applies a preset or types one. Auto-switch is on, but only acts once a limit exists. The presets: Cloudflare and Daily 10,000 `voice.minutes` per month as hard limit, switch at 80%; LiveKit 5,000 `voice.minutes` per month (decided 2026-12-11), also switching at 80%; its people-at-once metric ships no limit. Preparing the backup starts at 70% (a setting). They are replaceable seed data, all admin-editable; the table and labels are in [multi-host.md](../architecture/multi-host.md), section 4.
- **No per-listener voice cap for now (decided 2026-12-04):** real voice usage is measured first (the `voice.minutes` counter and the Admin usage view). A cap is a future feature, listed in the roadmap.
- Live voice reaches listeners through the voice service, so listener count drives voice usage. Providers measure free limits differently (participant-minutes versus data volume), which the per-provider metrics must handle.

## Alternatives & Tradeoffs

- **Cloudflare only (rejected):** conflicts with the owner's goal.
- **Turso as a separate coordinator, or D1 as the Cloudflare coordinator (rejected):** an extra account, or the free daily rows-written budget of D1 spent on rate-limit writes (limit and source in `multi-host.md`, section 2).
- **Postgres off Cloudflare (rejected):** second SQL dialect; Netlify's free database would be exhausted by polling (INFERRED).
- **Next.js / SSR frameworks, Svelte, Postgres-only (rejected):** adapter complexity and CPU per page render; React's accessible primitives; Drizzle SQLite maps to D1 and Turso.
- **Required `SESSION_SECRET` (rejected):** one more manual step; tradeoff stated in ADR 0004.
- **One voice provider (rejected):** its free allowance becomes a hard stop.

## Consequences & Verification

- Free-tier figures appear only with a source and a VERIFIED / INFERRED / UNKNOWN label (see `multi-host.md`); the earlier unsourced figures were removed.
- Unknowns that block claims until tested: non-R2 S3 providers' ranged reads and conditional writes, R2 card requirement and public-access automation, D1 DDL at runtime and `RETURNING` on D1/libSQL, deploy-button behaviour, Vercel Hobby and Cloud Run terms, pre-warm overlap cost and real switch gap.
- Required tests: shared coordinator contract suite on all stores; migrations from empty on all databases; first run with no secrets set; voice adapters against official API contracts; threshold crossing, switching disabled and mid-broadcast switch; limits honored, limits off, counters written by real call sites.
- Lint rejects vendor SDK imports outside `platform/adapters/`; a browser test covers that Admin and Studio code loads on demand, and `npm run check:bundles` fails the build if a listener bundle holds any of it.

## History

Rewritten in place on 2026-12-02 from the Phase 0 text. Absorbs former ADRs 0007 (serverless and hosts), 0008 (usage limits), 0009 (voice providers), the platform parts of 0013 (quota, voice contract, composition root) and 0014 (multi-host design). Those files remain as one-line pointers.
