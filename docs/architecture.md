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
- **`app/`** — *(Phase 3 complete: tokens, shared blocks, empty page frames, the test-only showcase and the geometry and keyboard tests. Phase 4 fills the frames.)* Public player/schedule, live studio, and admin console composing `core/`, `platform/`, and registered `modules/`.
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

## Schedule (Phase 4 step 3, part A)

**Rules** (`core/schedule/`, pure code). A show is set in the station's time zone (the `station.timeZone` setting): first local date, wall-clock start `HH:MM`, length in minutes, repeat (`none`, `weekly`, `biweekly`), an optional last date, and dates to skip. Decided 2026-12-16: a time that does not exist on the day clocks jump forward is moved later by the length of the jump (02:30 becomes 03:30); a time that happens twice starts at the first one; a show's length is real elapsed time. A show that overlaps another is refused when it is saved (decided 2026-12-12); the check compares real occurrences day by day for `schedule.conflictCheckDays` days from the latest of both shows' first days and today, so a clash that only appears around a clock change is found. Back-to-back shows are allowed. Two admins saving at once cannot both pass the check (each save is guarded by a revision number in `schedule_state`).

**Public route, cached, no query string:** `GET /api/schedule`

```
{ "ok": true,
  "serverTimeUtcMs": 1790000000000,      // when this answer was built; the cache may make it stale, use /api/clock to sync
  "timeZone": "Europe/Paris",
  "fromUtcMs": 1789938000000,            // start of the station's local day when built
  "toUtcMs": 1790542800000,              // fromUtcMs + schedule.publicWindowDays local days
  "shows": [                             // every airing that is on air at some moment in the window, by start time
    { "showId": "…", "title": "…", "description": "…", "hosts": ["djname"],
      "startUtcMs": 1790000000000, "endUtcMs": 1790003600000 } ] }
```

"On now" is a show with `startUtcMs <= now < endUtcMs`, using the synced clock; "up next" is the first show after that. The answer holds at most `schedule.publicMaxShows` airings. No account ids, no hidden fields. Cache time is the `server` group's public cache setting.

**Admin routes** (`schedule:write`, admin only, never cached): `GET /api/admin/schedule` (the rules and the time zone: `{ ok, timeZone, shows: [{ id, title, description, djs: [{id, username}], startDate, startTime, durationMinutes, repeat, untilDate, skipDates }] }`), `POST /api/admin/schedule/save` (create without `id`, change with `id`; answers `409` with `error.code` `SCHEDULE_CONFLICT` and `conflict: { showId, title, startUtcMs }` for an overlap), `POST /api/admin/schedule/delete` (`{ id, scope: "all" | "one" | "later", date }`; for a repeating show `one` skips that date and `later` ends the show the day before; a one-off show is removed whatever the scope). All limits (lengths, counts, horizon) are the admin `schedule` settings group. A show can name the playlist that plays during it (`playlistId`). Not built yet: show artwork (needs uploads).

## Auto-DJ (Phase 4 step 3)

**Advance** (`core/automix/advance.ts`, pure; `worker/autoDj.ts`). Each channel has one timeline, stored as one row (`auto_dj_state`). Listeners never pick tracks. When `GET /api/timeline` or `GET /api/now-playing` is asked and the last item starts less than `autoDj.refillSeconds` from now, the server picks more tracks up to `autoDj.lookaheadSeconds`; a revision number lets only one of two simultaneous requests win. Nobody asking means no work and no writes. After a quiet stretch in which the whole timeline has ended, the next track is joined partway, where it would be if the station had played on ("virtual on air", ADR 0004); nothing is written while idle. While the timeline is low but still playing, only one request every `autoDj.refillGapSeconds` computes the refill.

**What it picks:** the enabled playlists by their modes, with the rotation windows and tempo matching; the library (without jingles) when no general, sequential or fallback playlist has tracks; while a show that names a playlist is on, that playlist (in its order if it is sequential) plus the "every X" playlists, so station IDs keep playing (a technical choice made while building, 2026-12-21; open to change). A failed refill answers with the timeline already stored. The same song does not play twice in a row while there is another: play limits give way first, and where a removed song closes a gap the repeat leaves the list too. A refill reads a few tracks of each playlist at a random or remembered place, found by index, so its cost follows the number of playlists, not their size. Known cost: `now-playing` reads the stored timeline on uncached requests. A change on the Playlists or Schedule screens (a playlist saved, deleted or its tracks changed; a show saved or deleted) picks the lined-up tracks again at once (decided 2026-12-23): the track on air and any starting within the studio's queue delay stay, and so do those a DJ or a listener request queued or moved; an ordered playlist keeps its place. Other changes (settings, tracks added in bulk by an import or an upload) apply to tracks picked afterwards.

**Public answer:** `GET /api/timeline?channelId=` (cached): `{ ok, serverTimeUtcMs, items: ScheduledTimelineItem[], tracks: { [trackId]: { title, artist, album } } }`. Tracks hidden by Jingle Mode are not named. The advance also writes the `now_playing` row (never over a live show's). Channels other than `default` advance only if they exist in the database. Not built: the live studio taking over. A deleted track is taken off what is still to come.

## Pictures (show artwork, station logo)
- One upload for every picture: the browser shrinks and recompresses it (public settings group `images`: size limit, longest side, quality, link time), asks `POST /api/admin/images/start`, sends the bytes straight to storage, then `attach` checks the size and first bytes (png, jpeg, webp; no SVG) and points the owner at it. `remove` takes it away. Who may do it follows the owner: a show needs `schedule:write`, the logo a site admin.
- `image_refs` (migration 0014) says which stored file each owner shows. Files are stored once per content hash under `images/`; a file nothing points at is deleted after a replace, a removal or a show's deletion.
- Read back as `artworkUrl` (both schedule reads), `logoUrl` (`GET /api/station-settings`) and each track's `coverUrl` (`GET /api/timeline`).
- A track's cover is read from its mp3 or m4a tags on upload and sent after the track is added; deleting the track removes it. It also stays inside the audio file (stripping it is not built).
- As with audio, the content hash is what the admin's browser says it is. Not checked: a same-picture upload landing at the very moment the last use of it is removed.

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
- **Deploy scope**: the one-click deploy currently serves the empty page frames (no real screens) plus the API routes in the list above. The real screens arrive in Phase 4.
