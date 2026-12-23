# Feature Specification (`euno`)

This document defines the concrete capabilities of `euno` across **Core**, **Base Azuracast App**, **Built-in Optional Modules**, and **Phase 6 (Post-V1)**, derived from [Architecture & System Invariants](architecture.md), [ADRs 0001–0005](decisions/README.md), and the [Build Roadmap](roadmap.md).

Anything not listed in V1 (or marked `[Needs Sign-Off]`) is **out of V1 scope** unless explicitly approved and added here first.

---

## 0. Hosting Scope

- **Serverless by design:** `euno` never requires an always-on server or VPS. Free tier on Cloudflare (primary, best supported) and other hosts; always-on hosts are valid extra targets. No fixed host list: each host is documented as **tested on** or **should work**, with thin per-host entry/config over one shared app. See [ADR 0003](decisions/0003-runtime-stack-platform-adapters-and-portability.md).

---

## 1. Core Broadcast & Audio Engine (`core/`)

- **Clock & Output Sync:**
  - Stateless server time pings with RTT-filtered monotonic offset (`performance.now()`) and `AudioContext` hardware output timestamp mapping.
  - Immediate clock/mapping resync on tab wake (`visibilitychange`) and network recovery (`online`).
- **Dual-Deck Playback & Automix:**
  - Gapless dual-deck playback and cue-aligned crossfades (tempo matching on listener devices is built in the playback machine but not yet checked on real devices: [ADR 0001](decisions/0001-core-broadcast-architecture.md), decision 9) using pre-computed Admin `Prepare` metadata (no listener-side ML or full-track decoding just to plan transitions).
  - Absolute EBU R128 loudness leveling against a configurable station target LUFS.
  - Browser-specific drift servo protections (WebKit premature-seek guards, Firefox coarse rate-nudging, user-gesture `AudioContext` unlock). `audioSession = 'playback'` (feature-detected, not available in every browser) and Media Session lock-screen controls belong to the player shell and are not built yet (Phase 4 step 3).
  - Progress/stall watchdogs and jittered exponential-backoff recovery on drops.
- **Gradual Adaptive Device Tiering:**
  - Runtime health ladder with cooldown/hysteresis (stepping down cleanly at safe boundaries; samples from a hidden or throttled tab are ignored) plus manual listener override (`Auto / Full / Lite`):
    1. *Full Quality* (beatmatched/tempo-aligned Automix + live EQ/FX + full meters).
    2. *Visual Trim* (reduced high-frequency meter/UI animations; full audio untouched).
    3. *Lightweight Crossfade* (drops tempo matching and PCM RAM decoding; preserves cue-aligned fades).
    4. *Minimal Mode* (clean gapless/simple fades, minimal timers).
- **Multi-Tab & Idle Efficiency:**
  - Single-owner tab playback coordination using the Web Locks API for ownership (`BroadcastChannel` only carries the crossfade handoff message), with a smooth crossfade handoff. Where Web Locks is unavailable, the tab plays on its own.
  - Zero-compute idle mode when 0 listeners are active (`virtualOnAir(channelId)`), plus idempotent server-computed `advance` when active lookahead runs low. Both are built ([architecture](architecture.md), section Auto-DJ).
- **Channel Scoping:**
  - All timelines, schedules, manifests, and live DJ leases key by `channelId` (V1 UI defaults to one primary channel).

---

## 2. Public Listener Experience, Embeds & Headless SDK (`app/` + `@euno/client`)

- **Persistent Player Shell:**
  - Stays mounted uninterrupted across all public route transitions.
  - Thumb-safe mobile mini-player bar + expandable Now Playing view; displays track title, artist, album, cover art (with fallback), live elapsed/remaining progress (`tabular-nums`), stream mode (`Live` / `Auto-DJ` / `Reconnecting` / `Offline`), volume/mute, quality tier override, and optional station-configured **"Are you still listening?"** idle pause prompt.
  - Explicit **loading, empty (unconfigured station), populated, and recoverable error** states.
- **Customizable Public Station Pages:**
  - **Station Home:** Customizable station branding (name, logo, tagline, Light/Dark + station accent via `station.tokens.css`), toggleable/ordered content blocks (Now Playing hero, Up Next lookahead, Recent Play History excluding Jingle Mode items, Live Show banner, custom links/info).
  - **Schedule View:** Upcoming shows and recurring blocks rendered in the visitor's local timezone with live/on-air highlight and show/host descriptions.
  - **Show Replays View:** Published separated multi-track replays (recorded voice tracks synced over Auto-DJ/deck timeline), allowing tracklist jumping unless restricted by station compliance settings.
- **Embeds & External-Site Integration:**
  - **Drop-in `<iframe>` player widget** configurable with station origin/theme. Any website can embed the station. Built first (Phase 4 step 3), together with a public, cheap, cached now-playing and schedule/up-next route and a ready-to-paste embed snippet documented in `INTEGRATING.md`.
  - **`@euno/client` headless TypeScript SDK** (the full player toolkit, built after the widget) + dedicated **`INTEGRATING.md` AI guide** for external sites (Cloudflare, Vercel, or traditional hosts) building custom player UIs over cross-origin endpoints (CORS is built: allowed sites are the admin `http` setting `allowedOrigins`, seed none, so a browser on another origin is blocked until the admin lists it; see the roadmap, Phase 2 step 5).
  - **Cross-origin Auth/Role Sync:** Standard signed JWT/SSO handoff allowing external sites to pass verified user identity/roles into `euno`.

---

## 3. Auto-DJ, Playlists & Scheduling (`core/` + `app/`)

- **Playlist Rotation Modes:**
  - *General Rotation* (weighted shuffle).
  - *Once per X Songs* and *Once per X Minutes* (for station IDs, promos, bumpers).
  - *Sequential* (ordered playlist).
  - *Time-Based Scheduled Overrides* (hour windows, days of week, optional date ranges).
  - *Fallback Pool* (guaranteed playback so empty schedules never cause dead air).
- **Rotation Guardrails & Jingle Mode:**
  - Configurable repeat-avoidance windows (track/artist/album separation) + harmonic/BPM/energy matching via `TrackSelector` strategy. When a small library has broken every window, the same track still does not play twice in a row while its playlist has another.
  - **Jingle Mode:** Per-track or per-playlist flag excluding IDs/bumpers from Now Playing updates, public history, webhooks, and royalty play logs.
- **DST-Safe Schedule & Conflict Detection:**
  - IANA timezone-anchored weekly, biweekly, and one-off shows with skip/exception dates (DST-safe).
  - Overlap/conflict detection across scheduled blocks on a channel; shows support assigned hosts/DJs, titles, descriptions, and artwork.

---

## 4. Live Broadcast Studio (`core/` + `app/`)

Which studio features comparable radio tools put first, and which Euno skips, is ranked with sources in [design-guide section 10](design-guide.md#10-what-comparable-tools-teach-us). The decisions taken from that research are recorded there (section 10.3).

- **Voice Providers & Automatic Switching ([ADR 0003](decisions/0003-runtime-stack-platform-adapters-and-portability.md)):**
  - Several voice providers behind one contract, with per-provider usage tracking. When the active provider nears its limit, `euno` switches to another, including mid-broadcast. The switch is designed to be as seamless as possible (the backup is prepared early and clients crossfade; a short reconnect is the fallback, and the real gap is measured before anything is called seamless). When free voice runs out, listeners keep music and see "live voice paused", and the DJ's voice is never cut. Admins configure thresholds and can turn automatic switching off. Cloudflare's voice service is the first provider, then Daily, then LiveKit.
- **Persistent Broadcast Controller:**
  - Lives above route-level UI views so navigating inside Admin/Public keeps the DJ live (with a persistent **"ON-AIR — Return to Studio"** bar).
  - Ends only on explicit **End Broadcast** confirmation, Admin force-takeover, or lease TTL expiry after a configurable disconnect grace window (seamlessly handing back to Auto-DJ).
- **Dead-air protection (decided 2026-12-12):** when the live voice stays silent longer than an admin-set time, the station returns to Auto-DJ music. The silence time and level are admin settings (can be switched off); nothing is hardcoded. Built with the Live Studio in Phase 4 step 4.
- **Pre-Flight Audio Setup:**
  - Input device selector, live input meter, WebAudio `VoiceLeveller` + compressor, speech vs. music/line-in processing toggle (disables echo cancellation/AGC for music feeds), user-gesture `AudioContext` unlock.
- **Simple Mode (Voice-over-AutoDJ):**
  - Mic mute/unmute, automatic voice ducking (`TalkDetector`), view/manage Auto-DJ queue (queue library tracks, skip, pause/resume), and co-host speaker voice room management through a voice provider (several supported, see [ADR 0003](decisions/0003-runtime-stack-platform-adapters-and-portability.md)) under one atomic `Coordinator` show lease (co-hosts are DJ accounts; there are no guest invitations, and listener call-ins live in optional `modules/call-ins`).
- **DJ Desk Mode (Full Browser Mixer):**
  - Dual decks playing uploaded library tracks/clips, crossfader, per-deck gain/EQ, headphone PFL cue bus, and Soundboard/Jingle trigger pads.
  - Studio control commands travel by polling ([ADR 0001](decisions/0001-core-broadcast-architecture.md)); voice goes through the active voice provider. Listeners mix locally from object storage (preserving separated tracks and low SFU bandwidth).
- **Separated Replay Recording:**
  - Records host/co-host voice tracks + exact timeline/deck command log during live broadcasts; DJ/Admin can publish, edit title/description, unpublish, or delete replays.

---

## 5. Admin Console, Media Library & Quota Safety (`app/` + `platform/`)

- **Guided Onboarding & Settings:**
  - First-run Admin bootstrap + interactive setup checklist (create Admin -> configure storage -> set station branding -> upload/prepare tracks -> set fallback playlist -> test broadcast).
  - Station appearance & homepage layout customizer (`station.tokens.css`, typography presets, block order/visibility).
  - Built-in `CUSTOMIZING.md`, `modules/_template/`, and `app/custom/` for safe AI-assisted fork customization.
- **Bulk Upload & Parallel `Prepare` Pipeline:**
  - Multi-file/folder drag-and-drop plus **`.m3u` / `.pls` playlist import** preserving existing playlist groupings.
  - Parallel Web Worker pool running in the Admin browser: container/codec probing, client transcode (`.wav`/`.flac`/`.ogg`/`.opus`/`.webm` -> `.m4a`; `.mp3` pass-through), SHA-256 resumable dedup, integer ms duration, absolute EBU R128 `integratedLufs`, BPM/beatgrid/cue detection, cover art extraction/compression, and tag cleanup + public catalog metadata enrichment.
  - Write-once two-phase presigned upload directly to storage, single atomic `finalize` magic-byte/size/bounds gate, batched DB commits, and automatic sweep of expired `pending` uploads.
- **Library Management:**
  - Cursor-paginated search/filter, inline tag/cue/jingle/`allowLoopMix` editing, batch playlist assignment, and reference-counted deletion (`(storageTargetId, hash)` check before deleting objects).
- **Usage Tracking & Admin-Configurable Limits ([ADR 0003](decisions/0003-runtime-stack-platform-adapters-and-portability.md)):**
  - Host-independent tracking of storage, database, request and voice usage shown in Admin. Limits are never hardcoded caps; admins set them and can turn limits and automatic protection off (for example to spend money deliberately). Works on any supported host.
- **Multi-Bucket Storage & Quota Circuit-Breakers:**
  - Admin storage pool config supporting **multi-bucket overflow** (any S3-compatible provider; Cloudflare R2 is one option) via `storageTargetId` soft caps.
  - Usage dashboard (`SUM(bytes)` exact storage + counted requests, rows and voice, shown as "estimated by Euno"; the API exists, the screen is Phase 4) with admin-configurable caps (never hardcoded; can be switched off) and graceful feature shedding before breaching host free-tier limits.
- **Update Notice (Admin only):**
  - Admin console shows an **"Update available"** notice with release notes when a newer non-prerelease `euno` GitHub release exists than the built-in deployed version. Cached for a few hours, via an unauthenticated public GitHub request with no new secrets and no station-identifying data; failures silently show no notice, and a setting disables the check entirely.
  - The deploy button creates the station's own copy of the repo, so the notice links to a **"sync your repo"** guide (sync upstream, review `app/custom/`, apply migrations if the host needs it, redeploy) and never updates the site itself. Release notes are sanitized Markdown (no raw HTML). See [ADR 0004](decisions/0004-control-plane-concurrency-and-auth.md).
- **Users, Roles, Privacy & Audit:**
  - Built-in local auth (username + password; **no email, no email reset or verification**, [ADR 0004](decisions/0004-control-plane-concurrency-and-auth.md)) with roles (`admin` / `dj` / `listener`) + `AuthProvider` hooks, role/account management, and redacted `audit_log` viewing.
  - **Privacy-by-design defaults (Core):** Zero raw listener IP addresses stored in DB analytics or play logs, and zero non-essential tracking cookies in core playback.

---

## 6. Built-in Optional Modules (`modules/` — Phase 5)

Every item below can be enabled or removed without breaking Sections 1–5:
- **`modules/lyrics`:** Station-uploaded LRC/TTML + LRCLIB + `LyricsProvider` interface for optional custom/third-party providers.
- **`modules/reactions`:** Listener like/dislike voting per track/replay (rate-limited in `Coordinator`).
- **`modules/requests`:** Public searchable requestable track list, per-playlist request toggle, global/per-user cooldowns, and rotation/repeat checks.
- **`modules/reports`:** Listener issue reports (audio/mix/metadata problem) + Admin triage/status + abusive sender muting.
- **`modules/analytics`:** Privacy-safe listener metrics (estimated live count, peak concurrency, listening hours, coarse timezone/region breakdown with zero raw IP storage), feeding `adaptive-autodj` and `compliance` ATH exports when enabled.
- **`modules/adaptive-autodj`:** Optional `TrackSelector` strategy weighting Auto-DJ rotation by aggregate listener reactions and coarse audience timezone peaks.
- **`modules/call-ins`:** Optional live listener call-in queue promoting approved listeners briefly onto Studio voice via SFU, gated by `Coordinator` rate limits and host mute/drop controls.
- **`modules/chat`:** Optional public live listener text chat delivered by polling ([ADR 0001](decisions/0001-core-broadcast-architecture.md)), with moderation, user muting, and `Coordinator` rate limits.
- **`modules/webhooks`:** Outbound event notifications (`track.changed`, `show.started`, `show.ended`, `listener.milestone`, `track.added`) with Discord preset and jittered bounded retries.
- **`modules/mcp`:** Stateless Streamable HTTP (`POST /mcp`) + OAuth 2.1 (`PKCE S256`, DCR + CIMD), partitioned scopes (`radio:read`, `library:write`, `schedule:write`, `studio:control`, `admin:danger`), strict Zod argument validation, `Coordinator` rate limits, `via: "ai"` redacted audit logs, `check_radio` diagnostics, and `ask_for_image` web upload handoff.
- **`modules/compliance`:** Configurable artist/album consecutive separation caps, SoundExchange/PRO/PPL/SACEM play-log & Aggregate Tuning Hours (ATH) CSV/TSV/JSON exports, optional edge country geo-blocking, cookie-consent banner hook (when third-party tracking/analytics are added), and DMCA agent/takedown disable & counter-notice workflow.
- **`modules/importers`:** Bulk Ingest API contract + AzuraCast backup/read-only API migration adapter (playlists, rotation rules, schedules, metadata, cues, LRC lyrics, DJ accounts, with unsupported-item warning report).

---

## 7. Explicitly Out of V1 / Phase 6 Scope

- Zero-VPS local PC Companion CLI/app (`yt-dlp` YouTube video/playlist import + Mixxx/BUTT DJ audio bridge).
- Option 2 `.m3u8` external HLS stream module (Auto-DJ + Live, CDN caching, session timeout, station-configurable sync mode).
- Direct OBS WHIP bridge module.
- Public Module Registry directory & install UI.
- Voice tracking (pre-recorded voice links placed between songs; decided out of V1 on 2026-12-12).
- Multi-station / multi-channel switcher UI (backend schemas already key by `stationId`/`channelId`) and hosted SaaS billing/orchestration control plane.
