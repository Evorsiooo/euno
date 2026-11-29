# Architecture & System Invariants

`euno` splits responsibilities into two clear product halves and four strict architectural layers so the audio broadcast core stays rock-solid, self-hostable on \$0 free tiers, and cleanly extensible.

## Product Scope

1. **The "Icecast" Core:** Deterministic Auto-DJ scheduling/sync, browser-mixed live studio primitives, playback state machine, and cross-browser resilient stream transport.
2. **The "Azuracast" Layer:** Public listener player, station homepage, schedule, live DJ studio UI, admin management, and pluggable optional modules.

## Layer Boundaries

Dependencies may only flow inward toward `core/` and `platform/` interfaces:

- **`core/`** — Audio engine, clock-offset/sync math, playback state machine, and studio mixer primitives.
  - *Forbidden inside `core/`:* UI frameworks, cloud vendor SDKs, database clients, and optional module imports.
- **`platform/`** — Provider-agnostic interfaces and thin adapters for database, multi-bucket object storage (with overflow routing), coordinator/locks, quota accounting, realtime voice transport, auth, and optional bot protection/cleanup.
  - Application and service code depend on `platform/` interfaces—never raw provider SDKs—so Cloudflare remains the primary \$0 target without locking out comparable hosts.
- **`modules/`** — Optional product features (e.g., reactions, lyrics, reports, importers) registered via versioned `ModuleManifest` contracts (schemas, routes, named UI slots).
  - *Core vs. Module Litmus Test:* If disabling it breaks Auto-DJ playback, scheduling, media ingest/`Prepare`, Live Studio, auth/roles, or quota safety—or if it swaps/pools infra providers like storage buckets or DBs—it belongs in `core/`, `platform/`, or base `app/`, not `modules/`. Removing or disabling any module must leave `core/` and the base application building and operating cleanly.
- **`app/`** — Public player/schedule, live studio, and admin console composing `core/`, `platform/`, and registered `modules/`.
  - Organized into replaceable slices (`shared/ui/` primitives, `entities/`, `features/<name>/{model,ui}/`, `widgets/`, and `shells/`) with a closed central navigation/UI-slot registry and mechanical dependency boundaries.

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
- **Hostile Runtime Assumption:** Assume restricted in-app WebViews, mobile OS background timer throttling, varying codec support, mid-session audio route changes, and sleep/wake network drops.
