# 0001. Core Broadcast & Studio Architecture

- **Status:** Accepted
- **Date:** 2026-11-29
- **Amended by:** [0009](0009-multiple-voice-providers-and-auto-switching.md) (several voice providers; the "WebRTC SFU" wording does not mean Cloudflare only)

## Context

`euno` must deliver an open-source, zero-VPS, \$0 free-tier-capable webradio ("Icecast" broadcast engine + "Azuracast" player, schedule, studio, and admin layer) that runs reliably across desktop engines, mobile browsers, in-app WebViews, and constrained/low-end hardware.

Auditing prior versions (`ftn-website` and `euno-radio`) surfaced critical blockers to avoid:
- GPL-3.0 / AGPL-3.0 license lock-in from ported BitChord and Orchard/Automix code.
- Listener devices burning RAM/CPU/battery on heavy ML/ONNX analysis, full-track PCM decoding, and high-frequency servo loops.
- Unauthenticated timeline commits, per-listener database heartbeats, and tight coupling between core audio, lyrics scraping proxies, and host-site specifics.

## Decision

1. **Clean-Room Core Under FSL (Functional Source License):**
   - Implement clock synchronization, playback state management, Automix transitions, and Studio mixing cleanly from scratch without copying GPL/AGPL BitChord or Orchard source files.
   - License under **FSL** (free self-hosting, embeds, and internal use; blocks competing commercial hosted SaaS until each release converts to MIT/Apache-2.0 after 2 years; CLA-ready for outside PRs). Vet all external dependencies for permissive compatibility.

2. **Web UI Primary + Separated Multi-Track Architecture + Pluggable AutoDJ:**
   - Web UI playback is the primary listener interface.
   - Music assets and jingles stream directly from cacheable object storage/CDN; live broadcasts and show replays stay separated as authoritative timeline/deck control events plus live/recorded voice tracks (via WebRTC SFU for live low-latency voice).
   - Live Studio uses browser-first workflows supporting both lightweight **Voice-over-AutoDJ** and full **Browser DJ Desk** modes (decks, crossfader, EQ, soundboard, headphone cueing). Tracks/clips played on air are uploaded to object storage before broadcast rather than streamed directly from an unlisted local disk path.
   - **Base `AutoDJ` + optional `Adaptive AutoDJ`:** Base `AutoDJ` is feature-complete (weighted general rotation, *Once per X Songs / Once per X Minutes* and sequential rules, **Jingle Mode** hiding station IDs/bumpers from Now Playing and play logs, repeat-window rules, harmonic/BPM/energy flow, scheduled overrides, fallbacks, beatmatched transitions) with a pluggable `TrackSelector` strategy so optional **`Adaptive AutoDJ`** (using aggregate listener reactions and coarse audience timezone peaks) layers on cleanly without altering core.
   - **Privacy & AFK / Session Guards:** Core playback uses **zero non-essential tracking cookies** and **never logs raw listener IP addresses** to DB analytics. Support an optional station-configurable **"Are you still listening?"** idle timeout on Web UI playback (protecting metered SFU voice egress) and time-limited `.m3u8` session tokens.

3. **Admin-Only `Prepare` + Adaptive Gradual Device Tiering:**
   - Heavy audio analysis (BPM, beatgrid, absolute EBU R128 loudness, cue points) runs **strictly during Admin ingest/`Prepare`**—never via listener-side ML/ONNX fallbacks or listener full-track decoding just to plan mixes.
   - Listener playback uses **gradual runtime adaptation** with cooldown/hysteresis and a manual `Auto / Full / Lite` setting:
     1. *Full Quality:* Full beatmatched/tempo-aligned Automix transitions + live EQ/FX + full visual meters + synced lyrics.
     2. *Visual Trim:* Reduce high-frequency UI/meter animation while preserving full audio & Automix.
     3. *Lightweight Crossfade:* Skip AudioWorklet time-stretching and full-track PCM RAM decoding; preserve cue-aligned volume crossfades on the same timeline.
     4. *Minimal Mode:* Gapless / simple fade playback with minimal timers and static progress updates to avoid dropping audio under extreme constraints.

4. **Pluggable Optional Modules & Deferred External Stream Targets:**
   - **Lyrics (`modules/lyrics`):** Optional module using station-uploaded LRC/TTML files, clean public APIs (e.g., LRCLIB), and a `LyricsProvider` interface so station admins can optionally plug in custom/third-party providers without `euno` shipping JS-bundle scrapers or an open proxy.
   - **External `.m3u8` Stream (Deferred Goal):** Target **Option 2 `.m3u8`** (Auto-DJ + Live mixed chunks) as a planned later module, keeping core timeline/studio contracts compatible without blocking V1. Playlists build on demand when listeners connect (CDN-cached, zero work when idle), support optional session timeouts to stop 48h AFK request/egress drain, and expose a **station-configurable Auto-DJ transition policy** (*Sync-Locked Segment Cuts* vs. *Play-to-Natural-End with Periodic Catch-Up*, accepting no Auto-DJ crossfades as inherent to flat `.m3u8`).
   - **External DJ Bridges (Deferred Modules):** Direct OBS WHIP or external Icecast/Mixxx/BUTT bridges are isolated as optional modules; V1 relies on browser Studio (with OS virtual audio cables for external local routing).

## Alternatives & Tradeoffs

- **Flat single-stream server/DJ audio mixing (rejected as default):** Mixing music + voice into one flat stream forces high-bitrate music through metered WebRTC SFU or a VPS transcoder, bloats replay storage, and loses track-by-track replay/clip separation.
- **Crowdsourced listener audio analysis (rejected):** Drains visitor devices and creates an untrusted data-poisoning vector.
- **Upfront binary low-power cutoff (rejected in favor of gradual ladder):** Avoids prematurely stripping beatmatching on capable hardware while still protecting constrained devices when real runtime pressure appears.

## Consequences & Verification

- **Deferred to subsequent ADRs:** Media upload formats/browser transcoding, runtime/UI tech stack and competitor portability adapters, AuthN/AuthZ and rate limiting, and the Design System.
- **Required verification once implemented:**
  - Zero listener-side ML execution or per-listener DB writes on playback hot paths.
  - Gradual tier step-down transitions verified without audible dropouts or timeline desync.
  - Cross-engine playback/wake/gesture verification across desktop, iOS WebKit, Android, and WebViews.
  - Removing `modules/lyrics` (and future optional modules) leaves `core/` and the base app building and running cleanly.
