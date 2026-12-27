# Feature Specification (`euno`)

This document lists what `euno` does, in four groups: **Core**, **Base app**, **Built-in optional modules** and **Later (Phase 7)**. Related: [architecture](architecture.md), [ADRs](decisions/README.md), [roadmap](roadmap.md).

A line marked **not built yet** is still a promise. See the [roadmap](roadmap.md) for when.

Anything not listed here for V1 is **out of V1 scope** until it is approved and added here.

---

## 0. Hosting Scope

- **Serverless by design:** `euno` never needs an always-on server or VPS.
- Cloudflare free tier is the main, best supported host. Other hosts and always-on hosts are valid too.
- There is no fixed host list. Each host is labelled **tested on** or **should work**. So far none is "tested on".
- One shared app, with a thin entry file per host. See [ADR 0003](decisions/0003-runtime-stack-platform-adapters-and-portability.md).

---

## 1. Core Broadcast & Audio Engine (`core/`)

- **Clock & Output Sync:**
  - Stateless server time pings. The player takes the quickest (lowest round-trip) of its recent readings and counts with `performance.now()`. A reading older than `clocks.outputStaleAfterMs` drops out and is read again at the next schedule read. One slower than `clocks.outputMaxRttMs` never replaces a clock already held; a player with no clock yet starts on it.
  - Scheduled fades are moved ahead by the output delay the browser reports ([`getOutputTimestamp`](https://webaudio.github.io/web-audio-api/#dom-audiocontext-getoutputtimestamp)), so they are heard on time. The deck positions follow the same way: at the next start or seek, and through drift correction. A browser that gives no usable timestamp is played as if it had no delay, or with the last good reading. `clocks.outputMaxLatencyMs` caps it; 0 switches it off. The DJ's desk, pads and replays are not corrected. How accurate any browser's reading is, on speakers, is UNKNOWN until measured on real devices.
  - Clock resync at once when the tab wakes (`visibilitychange`) or the network returns (`online`); readings from before are dropped when the first good new one arrives.
- **Dual-Deck Playback & Automix:**
  - Gapless dual-deck playback and crossfades at cue points. All planning data comes from the Admin's `Prepare` step: listeners run no ML and decode no full tracks to plan a fade.
  - A track with no lead-in starts exactly: its first seconds are fetched and decoded while it preloads and played on the audio clock, then the audio element takes over. Full and visual-trim tiers only; otherwise it starts by timer. Not yet tried on real devices ([ADR 0001](decisions/0001-core-broadcast-architecture.md), decision 6).
  - Tempo matching is built but not yet checked on real devices ([ADR 0001](decisions/0001-core-broadcast-architecture.md), decision 9).
  - Absolute EBU R128 loudness leveling against a configurable station target LUFS.
  - Drift correction with browser-specific guards (WebKit premature seeks, coarse rate nudging on Firefox).
  - Audio is unlocked by a user gesture. `audioSession = 'playback'` (where the browser has it) and lock-screen controls (Media Session) are built; neither is tried on real phones.
  - Progress/stall watchdogs and jittered exponential-backoff recovery on drops.
- **Gradual Adaptive Device Tiering:**
  - Runtime health ladder with cooldown/hysteresis (stepping down cleanly at safe boundaries; samples from a hidden or throttled tab are ignored) plus manual listener override (`Auto / Full / Lite`):
    1. *Full Quality*: beatmatched, tempo-aligned Automix. Now playing shows a level meter. Listeners' own EQ or effects are **not built**: Phase 7.
    2. *Visual Trim* (reduced high-frequency meter/UI animations; full audio untouched).
    3. *Lightweight Crossfade* (drops tempo matching and PCM RAM decoding; preserves cue-aligned fades).
    4. *Minimal Mode* (clean gapless/simple fades, minimal timers).
- **Multi-Tab & Idle Efficiency:**
  - Single-owner tab playback coordination using the Web Locks API for ownership (`BroadcastChannel` only carries the crossfade handoff message), with a smooth crossfade handoff. Where Web Locks is unavailable, the tab plays on its own.
  - With no listeners, nothing runs: the schedule alone says what should be on air. When the lined-up music runs low, a listener triggers the server to compute more (`advance`), which is safe to call twice. See [architecture](architecture.md), section Auto-DJ.
- **Channel Scoping:**
  - All timelines, schedules, manifests, and live DJ leases key by `channelId` (V1 UI defaults to one primary channel).

---

## 2. Public Listener Experience, Embeds & Headless SDK (`app/` + `@euno/client`)

- **Persistent Player Shell:**
  - Keeps playing while you move between public pages.
  - A small player bar, reachable by thumb on a phone, that opens into Now Playing.
  - Shows title, artist, album, cover (with a fallback), elapsed and remaining time, and the mode (`Live` / `Auto-DJ` / `Reconnecting` / `Offline`).
  - Volume and mute, quality level, and an optional **"Are you still listening?"** pause set by the station.
  - Has loading, empty (station not set up), filled and recoverable-error states.
- **Customizable Public Station Pages:**
  - **Station Home:** Customizable station branding (name, logo, tagline, light and dark theme colours set in Admin), toggleable/ordered content blocks (Now Playing hero, Up Next lookahead, Recent Play History excluding Jingle Mode items, Live Show banner, custom links/info).
  - **Schedule View:** Upcoming shows and recurring blocks rendered in the visitor's local timezone with live/on-air highlight and show/host descriptions.
  - **Show Replays View:** published replays of live shows: the recorded voice plays in time over the music. Listeners can jump between tracks unless the station or that replay has jumping switched off.
- **Embeds & External-Site Integration:**
  - **Drop-in `<iframe>` player** that any website can embed, with a ready-to-paste snippet and public cached now-playing and schedule routes ([INTEGRATING.md](../INTEGRATING.md)).
  - **`@euno/client`**, a headless TypeScript SDK for custom player pages on other sites (see [its README](../packages/client/README.md) and [INTEGRATING.md](../INTEGRATING.md)).
  - Another site's browser is blocked until the admin lists its address (`allowedOrigins` in the `http` setting; empty to start with) for signed-in calls; public reads answer any site.
  - **Sign-in from another site:** a signed token (JWT/SSO) lets an external site pass a verified user and role to `euno`.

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
  - DJs and Music managers go on air only in their own show: from 15 minutes before it until 15 minutes after, never into somebody else's (both numbers are admin settings). No show, no broadcast. Admins at any time.
  - Overlap/conflict detection across scheduled blocks on a channel; shows support assigned hosts/DJs, titles, descriptions, and artwork.

---

## 4. Live Broadcast Studio (`core/` + `app/`)

Which studio features comparable radio tools put first, and which Euno skips, is ranked with sources in [design-guide section 10](design-guide.md#10-what-comparable-tools-teach-us). The decisions taken from that research are recorded there (section 10.3).

- **Voice Providers & Automatic Switching ([ADR 0003](decisions/0003-runtime-stack-platform-adapters-and-portability.md)):**
  - Several voice providers behind one contract, with usage tracked per provider. Cloudflare first, then Daily, then LiveKit.
  - Near the active provider's limit, `euno` switches to the next one, even mid-broadcast. The backup is prepared early and clients crossfade; a short reconnect is the fallback. The real gap is not measured yet, so it is not called seamless.
  - When free voice runs out, listeners keep music and see "live voice paused". The DJ's voice is never cut.
  - Admins set the thresholds and can turn switching off. Daily and LiveKit are not tried on real accounts, and no provider is yet.
- **Persistent Broadcast Controller:**
  - Lives above route-level UI views so navigating inside Admin/Public keeps the DJ live (with a persistent **"ON-AIR — Return to Studio"** bar).
  - Ends only on explicit **End Broadcast** confirmation, Admin force-takeover, or lease TTL expiry after a configurable disconnect grace window (seamlessly handing back to Auto-DJ).
- **Dead-air protection (decided 2026-12-12):** when the live voice stays silent longer than an admin-set time, the station returns to Auto-DJ music. The silence time and level are admin settings (can be switched off); nothing is hardcoded.
- **Pre-Flight Audio Setup:**
  - Input device selector, live input meter, WebAudio `VoiceLeveller` + compressor, speech vs. music/line-in processing toggle (disables echo cancellation/AGC for music feeds), user-gesture `AudioContext` unlock.
- **Simple Mode (Voice-over-AutoDJ):**
  - Mic mute/unmute, automatic voice ducking (`TalkDetector`), view/manage Auto-DJ queue (queue library tracks, skip, pause/resume), and co-host speaker voice room management through a voice provider (several supported, see [ADR 0003](decisions/0003-runtime-stack-platform-adapters-and-portability.md)) under one atomic `Coordinator` show lease (co-hosts are DJ accounts: those on the show that is on, and those its host invites by username; there are no guest invitations, and listener call-ins live in optional `modules/call-ins`).
- **DJ Desk Mode (Full Browser Mixer):**
  - Dual decks playing uploaded library tracks/clips, crossfader, per-deck gain/EQ, headphone PFL cue bus, and Soundboard/Jingle trigger pads.
  - Studio control commands travel by polling ([ADR 0001](decisions/0001-core-broadcast-architecture.md)); voice goes through the active voice provider. Listeners mix locally from object storage (preserving separated tracks and low SFU bandwidth).
- **Separated Replay Recording:**
  - Records host/co-host voice tracks + exact timeline/deck command log during live broadcasts; DJ/Admin can publish, edit title/description, unpublish, or delete replays.

---

## 5. Admin Console, Media Library & Quota Safety (`app/` + `platform/`)

- **Guided Onboarding & Settings:**
  - First-run Admin bootstrap + interactive setup checklist (create Admin -> choose limits -> configure storage -> set station branding -> upload/prepare tracks -> set fallback playlist -> test broadcast).
  - Station appearance & homepage layout customizer (`station.tokens.css`, typography presets, block order/visibility).
  - Built-in `CUSTOMIZING.md`, `modules/_template/`, and `app/custom/` for safe AI-assisted fork customization.
- **Bulk Upload & Parallel `Prepare` Pipeline:**
  - Multi-file/folder drag-and-drop plus **`.m3u` / `.pls` playlist import** preserving existing playlist groupings.
  - Parallel Web Worker pool running in the Admin browser: container/codec probing, client transcode (`.wav`/`.flac`/`.ogg`/`.opus`/`.webm` -> `.m4a`; `.mp3` pass-through), SHA-256 resumable dedup, integer ms duration, absolute EBU R128 `integratedLufs`, BPM/beatgrid/cue detection, cover art extraction/compression, and tag cleanup + public catalog metadata enrichment.
  - Write-once two-phase presigned upload directly to storage, single atomic `finalize` magic-byte/size/bounds gate, batched DB commits, and automatic sweep of expired `pending` uploads.
- **Library Management:**
  - Cursor-paginated search/filter, inline tag/cue/jingle/`allowLoopMix` editing, batch playlist assignment, and a song trash: a removed track can be put back until it is deleted for good (after a set time, when storage is full, or by hand); its audio goes only when no track uses it.
  - Backups to a separate S3 storage set on the site: on a schedule or by hand, with or without song audio, a chosen number kept, restored from the site with a list of anything that could not be found. Modules cannot reach them.
- **Usage Tracking & Admin-Configurable Limits ([ADR 0003](decisions/0003-runtime-stack-platform-adapters-and-portability.md)):**
  - Host-independent tracking of storage, database, request and voice usage shown in Admin. Limits are never hardcoded caps; admins set them and can turn limits and automatic protection off (for example to spend money deliberately). Works on any supported host.
- **Multi-Bucket Storage & Quota Circuit-Breakers:**
  - Admin storage pool config supporting **multi-bucket overflow** (any S3-compatible provider; Cloudflare R2 is one option) via `storageTargetId` soft caps.
  - Limits and usage screen: exact stored bytes and counted requests, rows and voice, marked "estimated by Euno". Admins set the limits (none are fixed in code, and they can be switched off). Optional work is shed before a free-tier limit is hit.
- **Update Notice (Admin only):**
  - Admin console shows an **"Update available"** notice with release notes when a newer non-prerelease `euno` GitHub release exists than the built-in deployed version. Cached for a few hours, via unauthenticated public GitHub requests with no new secrets and no station-identifying data; failures silently show no notice, and a setting disables the check entirely.
  - The deploy button creates the station's own copy of the repo, so the notice links to a **"sync your repo"** guide (sync upstream, review `app/custom/`, apply migrations if the host needs it, redeploy) and never updates the site itself. Release notes are sanitized Markdown (no raw HTML). See [ADR 0004](decisions/0004-control-plane-concurrency-and-auth.md).
- **Users, Roles, Privacy & Audit:**
  - Built-in local auth (username + password; **no email, no email reset or verification**, [ADR 0004](decisions/0004-control-plane-concurrency-and-auth.md)) with roles (`admin` / `manager`, shown as Music manager: studio, Library, playlists and schedule / `dj`: studio only / `listener`) + `AuthProvider` hooks, role/account management, and redacted `audit_log` viewing.
  - **Privacy-by-design defaults (Core):** Zero raw listener IP addresses stored in DB analytics or play logs, and zero non-essential tracking cookies in core playback.

---

## 6. Built-in Optional Modules (`modules/` — Phase 5)

All are built and off by default. An admin switches them on under Settings, Modules. None is needed for Sections 1-5. More: [modules/README.md](../modules/README.md).
- **`modules/lyrics`:** Station-uploaded LRC/TTML + LRCLIB + `LyricsProvider` interface for optional custom/third-party providers.
- **`modules/reactions`:** Listener like/dislike votes on tracks and replays, with request limits.
- **`modules/requests`:** Public searchable requestable track list, per-playlist request toggle, global/per-user cooldowns, and rotation/repeat checks.
- **`modules/reports`:** Listener issue reports (audio/mix/metadata problem) + Admin triage/status + abusive sender muting.
- **`modules/analytics`:** Privacy-safe listener metrics (estimated live count, peak concurrency, listening hours, coarse timezone/region breakdown with zero raw IP storage), feeding `adaptive-autodj` and `compliance` ATH exports when enabled.
- **`modules/adaptive-autodj`:** Auto-DJ picks liked songs more often, more strongly in the station's busy hours. Needs `reactions` and `analytics`.
- **`modules/call-ins`:** Optional live listener call-in queue promoting approved listeners briefly onto Studio voice via SFU, gated by `Coordinator` rate limits and host mute/drop controls.
- **`modules/chat`:** Optional public live listener text chat delivered by polling ([ADR 0001](decisions/0001-core-broadcast-architecture.md)), with moderation, user muting, and `Coordinator` rate limits.
- **`modules/webhooks`:** Outbound event notifications (`track.changed`, `show.started`, `show.ended`, `listener.milestone`, `track.added`) with Discord preset and jittered bounded retries.
- **`modules/mcp`:** Stateless Streamable HTTP (`POST /mcp`) + OAuth 2.1 (`PKCE S256`, DCR + CIMD), a connection may do what the account's role allows (no permission choice of its own; sign-in, security and backup changes stay on screen, [ADR 0004](decisions/0004-control-plane-concurrency-and-auth.md) decision 4), a tool for every feature an AI app can carry out (held by a test), strict Zod argument validation, `Coordinator` rate limits, `via: "ai"` redacted audit logs, `check_radio` diagnostics, and `ask_for_image` web upload handoff.
- **`modules/compliance`** (needs `analytics`):
  - Limits on how often one artist or album may play in a row.
  - Play reports as CSV, TSV, JSON, listening-hours total (CSV) and a SoundExchange layout. Own layouts for PRO/PPL/SACEM are **not built yet** (see roadmap).
  - Country blocking, a cookie question (only if something needs consent), take songs off the air, and copyright complaints with counter-notices.
- **`modules/importers`:** Upload API for external tools, and a move from AzuraCast through its API (read only): playlists, rotation rules, schedules, metadata, cues, LRC lyrics, DJ accounts, with a report of what did not come over. Never tried against a real AzuraCast. Reading an AzuraCast backup file is Phase 7 (section 7).

---

## 7. Explicitly Out of V1 / Phase 7 Scope

- Zero-VPS local PC Companion CLI/app (`yt-dlp` YouTube video/playlist import + Mixxx/BUTT DJ audio bridge).
- Moving from an AzuraCast backup file.
- Option 2 `.m3u8` external HLS stream module (Auto-DJ + Live, CDN caching, session timeout, station-configurable sync mode).
- Direct OBS WHIP bridge module.
- Public Module Registry directory & install UI.
- Voice tracking (pre-recorded voice links placed between songs; decided out of V1 on 2026-12-12).
- Multi-station / multi-channel switcher UI (backend schemas already key by `stationId`/`channelId`) and hosted SaaS billing/orchestration control plane.
