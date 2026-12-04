# 0001. Core Broadcast & Studio Architecture

- **Status:** Accepted
- **Date:** 2026-11-29 (edited in place 2026-12-02; single current source for the broadcast engine, playback machine, studio protocol and transport)

## Context

`euno` must deliver an open-source, zero-VPS, \$0 free-tier-capable webradio ("Icecast" broadcast engine + "Azuracast" player, schedule, studio, and admin layer) that runs reliably across desktop engines, mobile browsers, in-app WebViews, and constrained/low-end hardware.

Auditing prior versions (`ftn-website` and `euno-radio`) surfaced critical blockers to avoid:
- GPL-3.0 / AGPL-3.0 license lock-in from ported BitChord and Orchard/Automix code.
- Listener devices burning RAM/CPU/battery on heavy ML/ONNX analysis, full-track PCM decoding, and high-frequency servo loops.
- Unauthenticated timeline commits, per-listener database heartbeats, and tight coupling between core audio, lyrics scraping proxies, and host-site specifics.

## Decision

1. **Clean-Room Core Under FSL (Functional Source License):**
   - Implement clock synchronization, playback state management, Automix transitions, and Studio mixing cleanly from scratch without copying GPL/AGPL BitChord or Orchard source files.
   - License under **FSL** (free self-hosting, embeds, and internal use; blocks competing commercial hosted SaaS until each release converts to MIT after 2 years, per the `LICENSE` file, FSL-1.1-MIT; a CLA is required for outside contributions (decided 2026-12-04): contributors keep their copyright and grant the project the right to distribute their contribution under the project's own license (FSL-1.1-MIT, including its automatic conversion to MIT); no transfer of copyright; no wider right to relicense under other terms unless the owner later decides to add it; contributors get no special access or rights over the project; it is accepted through a bot on a contributor's first pull request, with no paper signing; the CLA text and the bot do not exist yet and are a roadmap task, so no outside pull request is accepted before they do). Vet all external dependencies for permissive compatibility.

2. **Web UI Primary + Separated Multi-Track Architecture + Pluggable AutoDJ:**
   - Web UI playback is the primary listener interface.
   - Music assets and jingles stream directly from cacheable object storage/CDN; live broadcasts and show replays stay separated as authoritative timeline/deck control events plus live/recorded voice tracks (through a voice provider for live low-latency voice: Cloudflare first, other providers behind the same contract, see ADR 0003).
   - Live Studio uses browser-first workflows supporting both lightweight **Voice-over-AutoDJ** and full **Browser DJ Desk** modes (decks, crossfader, EQ, soundboard, headphone cueing). Tracks/clips played on air are uploaded to object storage before broadcast rather than streamed directly from an unlisted local disk path.
   - **Base `AutoDJ` + optional `Adaptive AutoDJ`:** Base `AutoDJ` is feature-complete (weighted general rotation, *Once per X Songs / Once per X Minutes* and sequential rules, **Jingle Mode** hiding station IDs/bumpers from Now Playing and play logs, repeat-window rules, harmonic/BPM/energy flow, scheduled overrides, fallbacks, beatmatched transitions) with a pluggable `TrackSelector` strategy so optional **`Adaptive AutoDJ`** (using aggregate listener reactions and coarse audience timezone peaks) layers on cleanly without altering core.
   - **Privacy & AFK / Session Guards:** Core playback uses **zero non-essential tracking cookies** and **never logs raw listener IP addresses** to DB analytics. Support an optional station-configurable **"Are you still listening?"** idle timeout on Web UI playback (protecting metered voice usage) and time-limited `.m3u8` session tokens.

3. **Admin-Only `Prepare` + Adaptive Gradual Device Tiering:**
   - Heavy audio analysis (BPM, beatgrid, absolute EBU R128 loudness, cue points) runs **strictly during Admin ingest/`Prepare`**—never via listener-side ML/ONNX fallbacks or listener full-track decoding just to plan mixes.
   - Listener playback uses **gradual runtime adaptation** with cooldown/hysteresis and a manual `Auto / Full / Lite` setting:
     1. *Full Quality:* Full beatmatched/tempo-aligned Automix transitions (decision 9) + live EQ/FX + full visual meters + synced lyrics.
     2. *Visual Trim:* Reduce high-frequency UI/meter animation while preserving full audio & Automix.
     3. *Lightweight Crossfade:* Skip tempo matching (decision 9) and full-track PCM RAM decoding; preserve cue-aligned volume crossfades on the same timeline.
     4. *Minimal Mode:* Gapless / simple fade playback with minimal timers and static progress updates to avoid dropping audio under extreme constraints.

4. **Pluggable Optional Modules & Deferred External Stream Targets:**
   - **Lyrics (`modules/lyrics`):** Optional module using station-uploaded LRC/TTML files, clean public APIs (e.g., LRCLIB), and a `LyricsProvider` interface so station admins can optionally plug in custom/third-party providers without `euno` shipping JS-bundle scrapers or an open proxy.
   - **External `.m3u8` Stream (Deferred Goal):** Target **Option 2 `.m3u8`** (Auto-DJ + Live mixed chunks) as a planned later module, keeping core timeline/studio contracts compatible without blocking V1. Playlists build on demand when listeners connect (CDN-cached, zero work when idle), support optional session timeouts to stop 48h AFK request/egress drain, and expose a **station-configurable Auto-DJ transition policy** (*Sync-Locked Segment Cuts* vs. *Play-to-Natural-End with Periodic Catch-Up*, accepting no Auto-DJ crossfades as inherent to flat `.m3u8`).
   - **External DJ Bridges (Deferred Modules):** Direct OBS WHIP or external Icecast/Mixxx/BUTT bridges are isolated as optional modules; V1 relies on browser Studio (with OS virtual audio cables for external local routing).

5. **Chat and studio control use polling.** Public chat (`modules/chat`) and studio command traffic (deck, crossfader) move over client-initiated plain HTTP requests, which work on every host. No WebSockets or Server-Sent Events (host-dependent). Live voice audio is separate and stays on the voice providers. Polling costs more requests and some latency; the interval is chosen at implementation and its requests count in usage tracking (ADR 0003). Poll endpoints go through `defineRoute`, are rate-limited and are backoff-safe on the client.

6. **The playback machine in `core/playback/` was rewritten, not patched** (Phase 2 audits found timing bugs rooted in its polling design). How it works:
   - **Pure and host-driven.** `reducePlayback(state, event, config)` returns commands for the host and `nextWakeMono`, the next time the machine needs to run. The host owns the audio and reports timestamped events; the machine reads no clock and touches no media element.
   - **Decides from state, not from ticks.** After every event the machine compares where things are with the schedule and the current time and does what is due. A late or sparse wake gives the same result as a prompt one, only later. Anything that must be exact, such as a fade start, goes in a command as a UTC time (`schedule_transition`) for the host to run on the audio clock, never on a JS timer.
   - **State that cannot be inconsistent.** Separate parts: listener intent (wants sound, paused by the idle guard), audio permission, source (auto-DJ or live), and a transport that is one of idle, loading, playing, fading, recovering or failed, each carrying only its own fields. "Should sound be playing?" is answered in one function.
   - **Observations, not copies.** Per deck the machine stores what it asked for and the host's last timestamped report. A position report is moved forward by its age before the drift check. Any position change counts as progress.
   - **Generation ids.** Every load carries a generation the host echoes on every deck event; events from an older load are ignored.
   - **Branded times.** `MonoMs`, `UtcMs` and `MediaMs` are different types, validated once where they enter `core/`.
   - **Timeline contract.** An item starts at `startUtcMs` at media position `cueInMs` and runs `durationMs`, including any overlap with the next item. The overlap is the crossfade. The server must keep the item that is on air in every timeline it sends, with unique item ids; a timeline without it stops playback. One shared rule (`resolveTransitionExecution`, also used by the server-side planner) turns the overlap into a fade: jingles are always a hard cut, and the minimal tier caps the fade at 250 ms. If the next deck is not ready at the boundary, the switch is a clean cut at the current position, never a fade into silence.
   - **Loudness.** Each deck gets its leveling gain from the item's `Prepare` loudness and the station target (default -14 LUFS, a tuning default, not a broadcast standard).
   - **Preload.** The next item starts loading 90 s before it starts (tunable). This is long on purpose: a background tab may wake its timers only once a minute, so the load must begin on the first wake inside the window.
   - **Failures.** A failing standby deck never touches the audible one and is tried at most twice. A failing or stalled active deck goes to `recovering` with jittered backoff, then `failed` after the retry limit. A deck paused by the system (call, headphones) is treated as a listener pause (status `idle`), and pressing play resyncs to live. A failing or stalled outgoing deck during a fade is handled too: before the fade starts it is an ordinary failure with backoff, afterwards the incoming deck takes over. A suspended page is detected by a long gap between runs: stall timers are forgiven and the clock and timeline are refreshed, each at most once per cooldown. The reference host in the e2e tests runs `schedule_transition` on a JS timer; running it on the audio clock is not demonstrated yet.
   - **Idle guard.** The guard decides when to prompt and pause; the machine obeys `afk_pause` and `afk_resume` and records the result as `intent.afkPaused`. `afkGuard.ts` still keeps its own play and pause flags; merging them into one owner is open work.
   - **Not done yet:** executing the planner's beatmatch tempo ratio on air (the machine fades and aligns cues only; design in decision 9), and real-WebKit checks of the seek guard.

7. **Tab ownership uses the Web Locks API** (decided; the old timer-based code in `core/playback/tabOwnership.ts` is still in place until its own task replaces it), with `BroadcastChannel` only for the fade handoff message; the timer-based election is removed. The fallback where Web Locks is unavailable (some in-app WebViews; support not verified) is an open question.

8. **The studio protocol carries state snapshots and a target time:** a snapshot plus a delta stream so a listener joining mid-show starts from current state, and commands that say when to apply them. Decided before Phase 4 builds on it. The unused mixer descriptor is dropped; small pure DSP helpers stay, and the real audio graph is built in the app layer against actual WebAudio behaviour.

9. **Tempo matching is a media-element `playbackRate` change on the incoming deck, with pitch preserved.** Decided 2026-12-04 (design only; nothing below is built). It is built in full, core and audio, as Phase 2 step 10 of the roadmap, followed by real-device verification. Tiers that may do it are in decision 3; this decision says how.
   - **In plain words.** The song that comes in plays a little faster or slower, so its beats line up with the song going out. After the fade it eases back to normal speed. The browser changes speed without changing pitch, so it does not sound like a chipmunk. The server computes the speed change once for everyone; each listener's device decides whether it applies it.
   - **Mechanism.** The host sets `playbackRate` on the incoming deck's `<audio>` element and `preservesPitch = true` (the default). The element's output keeps feeding the existing Web Audio graph, so loudness, fades and EQ are unchanged. No AudioWorklet and no PCM decoding. The planner already limits the ratio to 0.92 to 1.08 (`MIN_`/`MAX_BEATMATCH_TEMPO_RATIO`), which is inside the range browsers play with sound (Firefox mutes outside 0.25 to 4, VERIFIED on [MDN `playbackRate`](https://developer.mozilla.org/en-US/docs/Web/API/HTMLMediaElement/playbackRate)). Without pitch preservation 8% is 1.33 semitones (arithmetic), clearly audible, so a host where `preservesPitch` is missing does not tempo-match: it ignores `tempoRatio` and plays the plain cue-aligned fade at rate 1. The timeline is shared by all listeners, so the beat-phase shift the server applied to the incoming cue stays (at most one beat length, INFERRED to be harmless).
   - **Which deck, and for how long.** Only the incoming deck changes tempo; the outgoing deck stays as it is. The incoming deck plays at the ratio from its start through the end of the overlap, so the beats stay aligned for the whole fade. Then the rate eases linearly back to 1 over `tempoReturnMs` (tuning default 20 s, set by the server planner and sent in the timeline). A new transition is not beatmatched if the outgoing deck has not finished returning to 1 by its fade start, so a track shorter than the return time plus its own intro overlap blocks beatmatching of the next one.
   - **Timeline contract change.** A timeline item gets optional `tempoRatio` and `tempoReturnMs` (absent means rate 1). `core/playback/timeline.ts` gets one pure function giving the planned rate at any UTC time and the media position as the integral of that rate. The item's `durationMs` stays wall-clock time on air, computed by the server planner from the same function.
   - **Drift servo.** Today `expectedPosition` assumes rate 1 and the servo nudges back toward 1, so a deck at 1.05 would be fought and then hard-seeked. Both change: the expected position comes from the planned-rate function, and nudges are applied on top of the planned rate, not on top of 1. During the overlap the servo makes no nudge and no seek on the incoming deck (a seek during a fade is audible and breaks beat phase); it resumes after the overlap. The existing nudge limits stay but apply around the planned rate (planned rate plus or minus the current margin), not around 1; otherwise a clamp at 1.03 would pull a deck planned at 1.05 back down. "Nudge" here means the small speed correction that keeps a deck on schedule.
   - **Commands.** `set_deck_rate` sets the constant rate when the standby deck is loaded. A new `ramp_deck_rate` command (deck, from, to, start UTC, duration) lets the host run the return; the machine does not step the rate on wakes, because a background tab can wake as rarely as once a minute. If the host misses steps, the planned-rate function still gives the right expected position and the servo corrects.
   - **Tiers.** `full` and `visual_trim` may tempo-match. `lightweight_crossfade` and `minimal` use ratio 1 (the planner already does this from `allowBeatmatchTimeStretch`; the flag name mentions time-stretching and should be renamed when this is built). A step-down during a ramp lets that ramp finish and takes effect from the next transition.
   - **Why not an AudioWorklet stretcher.** It would need decoded audio (against the PCM rule of tier 3 and the memory rule for listener devices), stretching code written clean-room or from a permissive library (the well-known libraries SoundTouch and Rubber Band are LGPL and GPL, INFERRED, not checked here, and FSL needs permissive dependencies), and more CPU than the browser's own element stretcher on weak phones. `AudioBufferSourceNode.playbackRate` is rejected too: it changes pitch.
   - **UNKNOWN until tested on real devices (Chrome Android, iOS Safari and WebViews, Firefox, low-end hardware):** whether two elements play at once on iOS with one stretched; whether the stretch is audibly clean on percussive music at the ends of the 0.92 to 1.08 range; how closely the reported position follows the planned rate; whether rate steps glitch; CPU and battery cost on low-end devices (this sets whether `full` stays the right tier for it); `preservesPitch` behaviour in each in-app WebView; how ramps run in a throttled background tab. The first implementation task must record these results in `docs/reviews/`, and no doc may call tempo matching verified before then.

## Alternatives & Tradeoffs

- **Flat single-stream server/DJ audio mixing (rejected as default):** Mixing music + voice into one flat stream forces high-bitrate music through metered WebRTC SFU or a VPS transcoder, bloats replay storage, and loses track-by-track replay/clip separation.
- **Crowdsourced listener audio analysis (rejected):** Drains visitor devices and creates an untrusted data-poisoning vector.
- **WebSockets or SSE for chat and studio control (rejected):** host-dependent; not every free host allows long-lived connections.
- **AudioWorklet time-stretching for tempo matching (rejected):** see decision 9.
- **Patching the old playback machine (rejected):** the timing bugs trace to its design.
- **Upfront binary low-power cutoff (rejected in favor of gradual ladder):** Avoids prematurely stripping beatmatching on capable hardware while still protecting constrained devices when real runtime pressure appears.

## Consequences & Verification

- **Deferred to subsequent ADRs:** Media upload formats/browser transcoding, runtime/UI tech stack and competitor portability adapters, AuthN/AuthZ and rate limiting, and the Design System.
- **Required verification once implemented:**
  - Zero listener-side ML execution or per-listener DB writes on playback hot paths.
  - Gradual tier step-down transitions verified without audible dropouts or timeline desync.
  - Cross-engine playback/wake/gesture verification across desktop, iOS WebKit, Android, and WebViews.
  - Chat and studio control work with no WebSocket or SSE available.
  - Playback timing tested in real browsers (stale load results ignored, wake from background, join mid-show from a snapshot).
  - Removing `modules/lyrics` (and future optional modules) leaves `core/` and the base app building and running cleanly.

## History

Edited in place on 2026-12-02. Absorbs former ADR 0010 (polling) and the core parts of 0013 (playback rewrite, Web Locks, studio snapshots). Those files remain as one-line pointers.

Edited in place on 2026-12-04: decision 9 (tempo matching design); decision 3 and decision 6 reworded to point to it.
