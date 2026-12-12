# Architecture & System Invariants

`euno` splits responsibilities into two clear product halves and four strict architectural layers so the audio broadcast core stays rock-solid, self-hostable on \$0 free tiers (on Cloudflare and other hosts), and cleanly extensible.

## Product Scope

1. **The "Icecast" Core:** Deterministic Auto-DJ scheduling/sync, browser-mixed live studio primitives, playback state machine, and cross-browser resilient stream transport.
2. **The "Azuracast" Layer:** Public listener player, station homepage, schedule, live DJ studio UI, admin management, and pluggable optional modules.

## Layer Boundaries

Dependencies may only flow inward toward `core/` and `platform/` interfaces:

- **`core/`** — Audio engine, clock-offset/sync math, playback state machine, and studio mixer primitives.
  - *Forbidden inside `core/`:* UI frameworks, cloud vendor SDKs, database clients, and optional module imports.
- **`platform/`** — Provider-agnostic interfaces and thin adapters for database, multi-bucket object storage (with overflow routing), coordinator/locks, quota accounting, realtime voice transport, auth, and optional bot protection.
  - Application and service code depend on `platform/` interfaces—never raw provider SDKs—so Cloudflare remains the primary \$0 target without locking out other hosts ([ADR 0003](decisions/0003-runtime-stack-platform-adapters-and-portability.md)).
- **`modules/`** — Optional product features (e.g., reactions, lyrics, reports, importers) registered via versioned `ModuleManifest` contracts (schemas, routes, named UI slots).
  - *Core vs. Module Litmus Test:* If disabling it breaks Auto-DJ playback, scheduling, media ingest/`Prepare`, Live Studio, auth/roles, or quota safety—or if it swaps/pools infra providers like storage buckets or DBs—it belongs in `core/`, `platform/`, or base `app/`, not `modules/`. Removing or disabling any module must leave `core/` and the base application building and operating cleanly.
- **`app/`** — *(Phase 3, in progress: tokens, shared blocks, empty page frames and the test-only showcase built; geometry and keyboard tests not yet.)* Public player/schedule, live studio, and admin console composing `core/`, `platform/`, and registered `modules/`.
  - Organized into replaceable slices (`shared/ui/` primitives, `entities/`, `features/<name>/{model,ui}/`, `widgets/`, and `shells/`) with a closed central navigation/UI-slot registry and mechanical dependency boundaries.

## Hosting, Usage & Transport (summary)

The full text is in [ADR 0003](decisions/0003-runtime-stack-platform-adapters-and-portability.md) and [`architecture/multi-host.md`](architecture/multi-host.md). In short:

- **Serverless by design, many hosts:** never require an always-on server. Cloudflare first, then a Node container; others "should work" until tested. Per-host code is a thin entry over one shared app.
- **Coordinator lives in the app's own database** (Cloudflare keeps its Durable Object). Database: D1, local SQLite file or Turso. Storage: any S3-compatible provider.
- **Usage tracking:** host-independent, admin-configurable limits, never hardcoded, can be switched off. Neutral metric names, a registry the adapters declare into, batched counters and a per-source limits check are in `platform/adapters/usage/`. Counters are wired for Worker requests and D1 rows only; no feature consumes the limits yet (ADR 0003, decision 5).
- **Admin settings:** every tuning number lives in `platform/settings/` as a seed default with safety bounds, is stored in the app database, and is edited at `/api/admin/settings/<group>`. The browser reads the playback and sound groups from `GET /api/station-settings`. Details: [`architecture/multi-host.md`](architecture/multi-host.md), "Admin settings".
- **Voice:** Cloudflare first, Daily and LiveKit as backups, one contract, usage-based switching designed to be as seamless as possible.
- **Transport:** chat and studio control use polling ([ADR 0001](decisions/0001-core-broadcast-architecture.md)).
- **No email** and **vague user-facing messages** ([ADR 0004](decisions/0004-control-plane-concurrency-and-auth.md)).

## Control Plane vs. Data Plane

A serverless webradio only stays within free-tier compute, database, and egress limits if high-volume bytes and low-volume state are strictly separated:

- **Data Plane (High Volume, Cacheable):** Content-addressed audio assets, stream segments, and artwork flow through cacheable object storage and CDN edge reads. Hot-path listener audio delivery must never trigger per-listener database queries or metered compute proxies.
- **Control Plane (Low Volume, Consistent):** Channel-scoped (`channelId`) schedule definitions, authoritative timeline progression, and atomic live DJ leases write infrequently on state changes through a secure-by-default typed route builder, serving listeners from one shared manifest. No edge-cache or Cache API code exists (VERIFIED); cacheable reads set cache headers. A host-specific caching layer is not decided.
- **Zero-VPS Ingest:** Media preparation, structural validation, and metadata work that cannot fit within serverless request limits must happen client-side in the studio/admin browser or via direct object storage workflows—never by requiring a dedicated background VPS.

## Cross-Cutting System Invariants

- **Three Clock Roles:** Client and sync code must never mix wall-clock time (`Date.now()`-style local clocks) with elapsed timers or shared schedule math. Keep *server-offset time* (sync/schedule), *monotonic elapsed timers* (watchdogs/timeouts/drift), and *local display time* strictly separate.
- **UTC & Integer Base Units:** Store and transmit timestamps in UTC; apply IANA timezones only for calendar recurrence rules (handling DST transitions) and human presentation. Accumulate durations, offsets, and byte ranges in exact integer units (milliseconds, samples, bytes).
- **Atomic State & Cross-System Consistency:** Multi-step metadata updates run as one atomic `Database.batch()`. Concurrent state handoffs (such as going live or editing schedules) require atomic conditional updates or TTL leases. Operations spanning object storage and database records require defined ordering, idempotency, and orphan cleanup.
- **Persistent Playback Shell:** Public listener audio lives in a top-level shell that stays mounted across route navigation so browsing the schedule or station pages never interrupts playback.
- **Outbound Calls from the server:** server-initiated third-party requests are exceptions that need a recorded decision (ADR 0004). The only one so far is the Admin-only, cached, unauthenticated GitHub Releases check for the update notice ([ADR 0004](decisions/0004-control-plane-concurrency-and-auth.md)): it sits behind a `platform/` seam, never runs on listener-facing or hot paths, sends no station-identifying data, fails silently, and can be disabled.
- **Hostile Runtime Assumption:** Assume restricted in-app WebViews, mobile OS background timer throttling, varying codec support, mid-session audio route changes, and sleep/wake network drops.

## Phase 2 Implementation Map

*Phase 2 is complete (see the roadmap and [phase-2-final](reviews/phase-2-final.md)). This map describes what exists. Several parts have no caller yet because the screens are Phase 3 and 4, and nothing has been run on a real host other than the tests.*

- **`core/`** (pure TypeScript, no vendor/UI imports): `clock/` (`ServerClockTracker`, `AudioOutputClockAnchor`), `playback/` (dual-deck state machine that returns commands plus its next wake time, stall watchdog, jittered reconnect backoff, Safari/WebKit and Firefox drift servo; multi-tab single owner through Web Locks), `automix/` (`TrackSelector`, cue/beatmatch `transitionPlanner`, EBU R128 loudness), `tiering/` (device tier ladder with hysteresis and safe-boundary deferral), `studio/` (command protocol with bounded replay log and state snapshots, `TalkDetector`, voice leveller, EQ, crossfader, PFL cue routing).
- **`platform/contracts/`**: `Database`, `ObjectStorage`, `Coordinator`, `VoiceTransport`, `Auth`, `Usage` (registry types, counters, limits, evaluator). **`platform/adapters/`**: `cloudflare/` (D1, multi-bucket S3/R2 storage with WebCrypto SigV4, `ChannelCoordinator` Durable Object, RealtimeKit voice adapter, Turnstile), `cleanup/` (`CleanupTrigger`: lazy sweep of expired uploads and stale leases, no cron; `ExpiredDataSweeper`; admin settings), `voice/` (`planVoice`, `VoiceRouter`: provider choice by priority and budget, backup, switch; `usageBinding`: budget view and usage sink over the limits evaluator), `local/` (`node:sqlite` and filesystem equivalents), `auth/` (`WebCryptoAuthProvider`), `usage/` (metric registry, batched recorder, limits check, settings stores, presets).
- **Composition root**: `worker/config.ts` (`parseAppConfig`: one checked config object), `worker/app.ts` (`createApp(services, config)`: the shared app, session and rate-limit wiring), `worker/services.ts` (usage and voice builders). `hosts/cloudflare/worker.ts` and `hosts/node/server.ts` are the host entries: each reads its host's settings, builds the services and calls `createApp`. The settings are listed in [multi-host.md](architecture/multi-host.md).
- **Control-plane routes (`worker/routes/`)**: `GET /api/clock` (stateless, `no-store`, zero DB/coordinator calls; no per-visitor limit; this is a known open item in the roadmap, step 12), `POST /api/auth/{sign-in,sign-out,setup,reset}` and `POST /api/admin/accounts/reset-code` (accounts, `worker/routes/accounts.ts`; logic in `platform/adapters/auth/AccountService.ts`), `POST /api/studio/lease/{acquire,renew,release}` (lease `holderId` is always the authenticated principal; `force` release is admin-only), `GET` and `PUT /api/admin/usage` and `POST /api/admin/usage/preset` (site-wide admin only). Every route is declared through `defineRoute`.
- **Schema**: Drizzle tables `channels`, `users` (username and password only, no email; role and channel scope, ADR 0004), `password_reset_codes` (hashed one-time recovery codes), `stored_objects`, `pending_uploads`, `channel_leases`, `app_settings`, `usage_limits`, `rate_limits`, `usage_counters`, `voice_sessions`; migrations live in `drizzle/migrations/` (the app applies them itself on its first request, ADR 0003).
- **Secrets**: `SESSION_SECRET` (min 32 chars; weak values fail at start; optional: when unset, the app generates and stores one, ADR 0004), optional `CROSS_ORIGIN_SSO_SECRET` (min 32 chars) and `IP_HASH_SALT`. Other settings: see multi-host.md, "Settings read at start".
- **Deploy scope**: the one-click deploy currently serves a blank page plus the API routes in the list above (no screens). All UI starts in Phase 3; the remaining workflows arrive in Phase 4.
