# Architecture & System Invariants

`euno` splits responsibilities into two clear product halves and four strict architectural layers so the audio broadcast core stays rock-solid, self-hostable on \$0 free tiers (on Cloudflare and other hosts), and cleanly extensible.

## Product Scope

1. **The "Icecast" Core:** Deterministic Auto-DJ scheduling/sync, browser-mixed live studio primitives, playback state machine, and cross-browser resilient stream transport.
2. **The "Azuracast" Layer:** Public listener player, station homepage, schedule, live DJ studio UI, admin management, and pluggable optional modules.

## Layer Boundaries

Dependencies may only flow inward toward `core/` and `platform/` interfaces:

- **`core/`** — Audio engine, clock-offset/sync math, playback state machine, and studio mixer primitives.
  - *Forbidden inside `core/`:* UI frameworks, cloud vendor SDKs, database clients, and optional module imports.
- **`platform/`** — Provider-agnostic interfaces and thin adapters for database, multi-bucket object storage (with overflow routing), coordinator/locks, quota accounting, realtime voice transport, auth, and optional bot protection/cleanup.
  - Application and service code depend on `platform/` interfaces—never raw provider SDKs—so Cloudflare remains the primary \$0 target without locking out other hosts ([ADR 0007](decisions/0007-serverless-by-design-and-host-portability.md)).
- **`modules/`** — Optional product features (e.g., reactions, lyrics, reports, importers) registered via versioned `ModuleManifest` contracts (schemas, routes, named UI slots).
  - *Core vs. Module Litmus Test:* If disabling it breaks Auto-DJ playback, scheduling, media ingest/`Prepare`, Live Studio, auth/roles, or quota safety—or if it swaps/pools infra providers like storage buckets or DBs—it belongs in `core/`, `platform/`, or base `app/`, not `modules/`. Removing or disabling any module must leave `core/` and the base application building and operating cleanly.
- **`app/`** — Public player/schedule, live studio, and admin console composing `core/`, `platform/`, and registered `modules/`.
  - Organized into replaceable slices (`shared/ui/` primitives, `entities/`, `features/<name>/{model,ui}/`, `widgets/`, and `shells/`) with a closed central navigation/UI-slot registry and mechanical dependency boundaries.

## Hosting, Usage & Transport Decisions (2026-12-02)

- **Serverless by design, many hosts:** `euno` never requires an always-on server. Cloudflare is primary; any host that can run the standard build is a valid target, labeled *tested on* or *should work*. Per-host code is a thin entry/config over one shared app ([ADR 0007](decisions/0007-serverless-by-design-and-host-portability.md)). The coordinator store off Cloudflare is an [open question](open-questions.md).
- **Usage tracking:** host-independent, neutral metric names, admin-configurable limits, never hardcoded caps; admins can turn limits and auto-protection off ([ADR 0008](decisions/0008-usage-tracking-and-admin-configurable-limits.md)). Current Phase 2 code still uses Cloudflare-named metrics and built-in Cloudflare numbers, and counters are not yet wired; ADR 0008 amends that design.
- **Voice:** Cloudflare's voice service first, other providers as backups, behind one contract, usage-based automatic switching including mid-broadcast (brief reconnect, not seamless). The existing Cloudflare adapter is unverified against Cloudflare's docs and must be fixed ([ADR 0009](decisions/0009-multiple-voice-providers-and-auto-switching.md)).
- **Transport:** chat and studio control use polling, not WebSockets or SSE ([ADR 0010](decisions/0010-polling-transport-for-chat-and-studio-control.md)).
- **No email:** no reset, verification or notification email ([ADR 0011](decisions/0011-no-email-feature.md)).

## Control Plane vs. Data Plane

A serverless webradio only stays within free-tier compute, database, and egress limits if high-volume bytes and low-volume state are strictly separated:

- **Data Plane (High Volume, Cacheable):** Content-addressed audio assets, stream segments, and artwork flow through cacheable object storage and CDN edge reads. Hot-path listener audio delivery must never trigger per-listener database queries or metered compute proxies.
- **Control Plane (Low Volume, Consistent):** Channel-scoped (`channelId`) schedule definitions, authoritative timeline progression, and atomic live DJ leases write infrequently on state changes through a secure-by-default typed route builder, serving listeners via edge-cached/coalesced metadata with stampede protection.
- **Zero-VPS Ingest:** Media preparation, structural validation, and metadata work that cannot fit within serverless request limits must happen client-side in the studio/admin browser or via direct object storage workflows—never by requiring a dedicated background VPS.

## Cross-Cutting System Invariants

- **Three Clock Roles:** Client and sync code must never mix wall-clock time (`Date.now()`-style local clocks) with elapsed timers or shared schedule math. Keep *server-offset time* (sync/schedule), *monotonic elapsed timers* (watchdogs/timeouts/drift), and *local display time* strictly separate.
- **UTC & Integer Base Units:** Store and transmit timestamps in UTC; apply IANA timezones only for calendar recurrence rules (handling DST transitions) and human presentation. Accumulate durations, offsets, and byte ranges in exact integer units (milliseconds, samples, bytes).
- **Atomic State & Cross-System Consistency:** Multi-step metadata updates require atomic transactions. Concurrent state handoffs (such as going live or editing schedules) require atomic conditional updates or TTL leases. Operations spanning object storage and database records require defined ordering, idempotency, and orphan cleanup.
- **Persistent Playback Shell:** Public listener audio lives in a top-level shell that stays mounted across route navigation so browsing the schedule or station pages never interrupts playback.
- **Outbound Calls from the Worker:** Worker-initiated third-party requests are exceptions that need an ADR. The only one so far is the Admin-only, cached, unauthenticated GitHub Releases check for the update notice ([ADR 0006](decisions/0006-admin-update-notice-and-outbound-calls.md)): it sits behind a `platform/` seam, never runs on listener-facing or hot paths, sends no station-identifying data, fails silently, and can be disabled.
- **Hostile Runtime Assumption:** Assume restricted in-app WebViews, mobile OS background timer throttling, varying codec support, mid-session audio route changes, and sleep/wake network drops.

## Phase 2 Implementation Map

*Phase 2 is in remediation ([ADR 0012](decisions/0012-verification-ci-and-honest-completion.md), [ADR 0013](decisions/0013-rewrite-playback-machine-and-redesign-platform-pieces.md)). This map describes what exists, not that it is verified or wired: several adapters have no caller yet, and the playback machine, quota model, voice contract, composition root and auth model are being replaced.*

- **`core/`** (pure TypeScript, no vendor/UI imports): `clock/` (`ServerClockTracker`, `AudioOutputClockAnchor`), `playback/` (dual-deck state machine, stall/zombie watchdog, jittered reconnect backoff, Safari/WebKit and Firefox drift servo, multi-tab ownership), `automix/` (`TrackSelector`, cue/beatmatch `transitionPlanner`, EBU R128 loudness), `tiering/` (device tier ladder with hysteresis and safe-boundary deferral), `studio/` (command protocol with bounded replay log, `TalkDetector`, voice leveller, EQ, crossfader, PFL cue routing).
- **`platform/contracts/`**: `Database`, `ObjectStorage`, `Coordinator`, `VoiceTransport`, `Auth`, `Quota`. **`platform/adapters/`**: `cloudflare/` (D1, multi-bucket S3/R2 storage with WebCrypto SigV4, `ChannelCoordinator` Durable Object, Realtime voice, Turnstile, scheduled cleanup), `local/` (`node:sqlite` and filesystem equivalents), `auth/` (`WebCryptoAuthProvider`), `quota/` (`QuotaCircuitBreaker`).
- **Control-plane routes (`worker/routes/`)**: `GET /api/clock` (stateless, `no-store`, zero DB/coordinator calls), `POST /api/studio/lease/{acquire,renew,release}` (lease `holderId` is always the authenticated principal; `force` release is admin-only), `GET /api/admin/quota`. Every route is declared through `defineRoute`.
- **Schema**: Drizzle tables `users` (its `email` column is unused and not part of the product, ADR 0011), `stored_objects`, `pending_uploads`, `channel_leases`; D1 migrations live in `drizzle/migrations/` and are applied with `wrangler d1 migrations apply`.
- **Secrets**: `SESSION_SECRET` (min 32 chars; weak values fail fast. A missing value is non-fatal: protected routes return `401`, public routes work, one error is logged; ADR 0004), optional `CROSS_ORIGIN_SSO_SECRET` (min 32 chars) and `IP_HASH_SALT`.
- **Deploy scope**: the one-click deploy currently serves the Phase 1 placeholder shell plus `/api/health` and `/api/clock`. Product UI and the remaining workflows arrive in Phases 3 and 4.

How Euno runs on several hosts (host entries, coordinator, database, voice, setup): see [`architecture/multi-host.md`](architecture/multi-host.md) and [ADR 0014](decisions/0014-multi-host-design.md).
