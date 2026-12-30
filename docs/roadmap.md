# Build Roadmap

What is built and what is open. History is in git, the pull requests and [reviews](reviews/); undecided product questions are in [open-questions.md](open-questions.md).

## Status (2026-12-27)

**Built:** the playback engine, the server and its Cloudflare and Node hosts, the public, Studio and Admin screens (Phases 0 to 4), 12 optional modules (Phase 5) and, in Phase 6, the owner's testing notes (load times still open) and the two redesigns.

**Open** (every unticked box below):
- Phases 0 to 5 are complete in code (2026-12-23). What needs real testing or the owner is in [its own list](#waiting-for-real-testing-or-the-owner).
- Phase 6 is not finished: the load-time box is open (target: a first visit under 1.5 s with songs loaded); updates from Admin have not been run against a real release, nor module installs from Admin against a real GitHub repository; the DJ Desk has not been tried on real devices or by a DJ.
- A Cloudflare site is deployed: pages and the database work. Other real tries are noted in the boxes of Phase 6 and [Host Tests](#host-tests--deploy-buttons).
- Later: Phase 7 and the Future list.

## Weekly plan (decided 2026-12-30)

Work runs each Wednesday at 14:10 without waiting for the owner, who does not need to approve anything. Each week has its own items; what is not finished carries over. Every item keeps its box below.

| Week | Work |
| --- | --- |
| 1 | Fixes, faster loading (note 5: a first visit under 1.5 s with songs loaded) and checks on the live site |
| 2 | [Devices and outside services](#waiting-for-real-testing-or-the-owner), and [the other hosts](#host-tests--deploy-buttons) |
| 3 | [Phase 7](#phase-7-deferred-companion--post-v1): the stream link, moving from an AzuraCast backup, Mixxx, BUTT and OBS |
| 4 | Phase 7: the download helper and self-hosted importer, the module registry, listeners' sound effects |
| 5 | Phase 7: the hosted service |

## Rules ([ADR 0005](decisions/0005-ui-architecture-ux-process-and-modules.md), decision 6)

- **Real CI is part of every exit gate.** The checks in `AGENTS.md` run in CI and pass.
- **Independent adversarial reviews are stored**, one file per PR in [`docs/reviews/`](reviews/).
- **"Phase N complete" is claimed only after verification:** checks run after the final edit, plus a stored review. Docs state no unverified numbers; code that exists but is not wired is called "not wired".
- **A step or phase is complete only when every box under it has been verified in code by the independent reviewer.** Tick a box only then. A new promise (a doc, a review warning, a handoff note, a request in chat) gets a box in the same change. A box is moved or dropped only when the owner says so. Phases 0 to 3 passed their gates before this rule: an unticked box under them is open work. Ticked boxes were verified by reading code ([pr-91](reviews/pr-91-roadmap-checklist.md)); a tick does not cover real accounts or phones.
- **Source tags:** F = [features.md](features.md) section; UX = [ux-spec.md](ux-spec.md) section; ADR1.6 = ADR 0001 decision 6; DG = [design-guide.md](design-guide.md) section; R = a file in [reviews](reviews/); H = a handoff note in the project's shared files; RM = an earlier roadmap step (P2 = Phase 2).

The decisions behind the plan are in ADRs [0001](decisions/0001-core-broadcast-architecture.md) to [0005](decisions/0005-ui-architecture-ux-process-and-modules.md), with host detail in [multi-host.md](architecture/multi-host.md). The contributor agreement is in ADR 0001, decision 1.

## Phase 0: Rigid Base & ADRs (complete)

`AGENTS.md`, `README.md`, `CONTRIBUTING.md`, `docs/architecture.md` and ADRs 0001 to 0005. No checklist of its own.

## Phase 1: Repo Scaffold & Guardrails (complete)

Workspace layout, strict TypeScript, lint locks, `defineRoute`, test harnesses. `build:no-modules` stays: it backs the Phase 5 gate and runs in CI (decided 2026-12-10).

**Exit gate:** the empty scaffold passes typecheck, lint, boundary and style checks, `defineRoute` enforcement and an adversarial review.

## Phase 2: Core Broadcast Engine & `platform/` (complete, 2026-12-12)

The playback engine, `core/`, the `platform/` adapters, auth, voice and the Node host. Reviews: [phase-2-final](reviews/phase-2-final.md), [exit gate](reviews/pr-41-exit-gate.md).

Steps, as other docs refer to them: 1 playback machine, 2 usage and limits, 3 voice, 4 composition root, 5 CORS, body cap and anonymous limit, 6 auth, self-migration and secrets, 7 coordinator and cleanup, 8 Node host, libSQL, S3 and R2, 9 tabs and studio snapshots, 10 tempo matching, 11 admin settings, 12 audit fixes, 13 voice minutes and public cache.

**Fixed on purpose, not admin settings** (true invariants, step 11): the safety bounds on the settings themselves, the database bound-parameter limit (`MAX_SQL_IN_PARAMS`), the S3 signed-link expiry rule, the minimum secret length, password hash salt and hash size, the studio protocol version, provider and metric id rules, the settle loop guard, the crossfader math and EQ range, and the one-year session lifetime cap.

**Exit gate:** property tests, mutation score (scope: `stryker.config.mjs`), race, lease, stall, wake and tier step-down tests, Chromium audio and network chaos tests, and an adversarial review, before any UI feature pages.

## Phase 3: UX Spec, Design Tokens & Empty Shells (complete, 2026-12-12)

The screen plan ([ux-spec](ux-spec.md)), tokens, shared blocks, the three page frames, the showcase and the geometry and keyboard specs (`e2e/phase3-*.spec.ts`). All UI work starts here (decided 2026-12-04). Review: [phase-3-final](reviews/phase-3-final.md).

**Exit gate:** the showcase and empty shells pass Chromium and WebKit geometry checks (no sideways scroll, alignment, no overlap at 320, 375, 768 and 1280 px with 3 to 60 character text), keyboard navigation and an adversarial review.

## Checklist: Phases 0 to 3

**Scaffold and guardrails**
- [x] One deployable layout with `core/`, `platform/`, `modules/`, `app/`, `@euno/client`, `modules/_template/`, one-click Cloudflare deploy config (RM P1)
- [x] Lint firewall: `core/` imports nothing outward, vendor SDKs only in adapters, no feature-to-feature imports, no raw API or DB calls in `features/*/ui`, no concrete module imports (ADR5.5)
- [x] `defineRoute` is the only way to add a route; auth, authorization, rate limit and input schema are required by type; raw Hono calls fail lint (ADR5.5)
- [x] File length and complexity caps; strict TypeScript; no `any` or `@ts-ignore` (ADR5.5)
- [x] CI runs typecheck, lint, styles, tests, mutation, build, no-modules build, deploy dry-run, e2e Chromium and WebKit; mutation runs weekly, on demand and on pushes to `main`, not on pull requests (ADR5.6)
- [x] The mutation run decides pass or fail from the exit status, not by reading the log text (`scripts/run-mutation.mjs`)

**Engine (`core/`)**
- [x] Server clock with RTT-filtered monotonic offset; resync on tab wake and network recovery (F1)
- [x] Gapless dual-deck playback with cue-aligned fades from `Prepare` data; no listener-side analysis or full decoding to plan mixes (F1, ADR1.3)
- [x] Loudness leveling to a station target (F1, ADR1.6)
- [x] Drift servo with WebKit seek guard and Firefox coarse nudging; audio unlock only inside a user gesture (F1)
- [x] Stall watchdog, jittered backoff, `failed` after the retry limit; system pause treated as listener pause; suspend detection (ADR1.6)
- [x] Preload lead, generation ids, late fade becomes a clean cut, jingles hard cut, minimal tier caps the fade (ADR1.6)
- [x] Tempo matching: `preservesPitch`, `ramp_deck_rate`, tempo hold, servo quiet during the plan, off where pitch cannot be kept (ADR1.9) Built as the engine and the browser player; not verified on real devices (ADR 0001, decision 9).
- [x] Device tier ladder with cooldown and hysteresis, hidden-tab samples ignored, step-down only at safe boundaries (F1, ADR1.3)
- [x] One playing tab through Web Locks with a handoff crossfade; plays on its own without it (ADR1.7) Built: the old tab fades out while the new one fades in.
- [x] Studio command log with snapshots, target apply time and limits; talk detector, voice leveller, EQ, crossfader, headphone cue routing (ADR1.8, architecture)
- [x] Track selector with repeat windows and harmonic, BPM and energy flow; pluggable strategy (F3, ADR1.2)
- [x] All timelines, schedules and leases keyed by channel (F1, ADR4.1)

**Platform, server and security**
- [x] `Database` contract with one atomic batch and a configured cap; D1, local file and libSQL adapters (ADR3.3)
- [x] `ObjectStorage` over any S3-compatible provider: presigned write-once PUT, HEAD, ranged read, delete; overflow pooling by soft cap (ADR3.3)
- [x] `Coordinator` on the app database plus the Durable Object, one shared contract suite (ADR3.3) Coordinator leases and limits use each instance's clock, so skew between instances is possible.
- [x] Migrations applied by the app; secrets generated if unset; weak secret fails at start; no cron; lazy cleanup with admin settings (ADR3.4, 3.6)
- [x] One thin entry per host; config checked once at start (ADR3.2)
- [x] Roles and permission scopes checked with one helper; sessions re-checked on every signed-in route (ADR4.4)
- [x] Sign-in, sign-out, first admin by setup code, one-time reset codes, last-admin guard; no email anywhere (ADR4.4)
- [x] Cross-site signed token sign-in with `sso:` principals (ADR4.4, F2)
- [x] CORS allow-list, body cap, anonymous rate limit by daily-rotating salted hash, no raw address stored (ADR4.5) There is no per-route body limit; the `http` setting is the only one.
- [x] Every error answer is generic; unknown user and wrong password look the same (ADR4.6)
- [x] Usage metrics, batched counters, limits with soft and hard levels, master off switches, dated presets never applied silently, limits ship empty (ADR3.5)
- [x] Every tuning number is an admin setting (ADR3.5) Built: the browser timings are the `screenTiming` group; only one-second countdown redraws stay fixed ([PR 170](reviews/pr-170-timings-and-test-gaps.md)).
- [x] Voice contract and router with Cloudflare, Daily and LiveKit adapters; prepare, switch, never switch back in a show; DJ never cut; "live voice paused" (ADR3.7)
- [x] Clock route does no database work; public reads cached by declared parameters only (ADR4 notes)
- [x] `/api/health` cannot be made to miss the stored answer by varying the channel id (ADR4)

**UI base (Phase 3)**
- [x] Token files with palette, blur and breakpoints emptied; lint bans raw colours, arbitrary sizes, `transition: all`, layout animation (ADR5.2)
- [x] Closed navigation and slot registry with caps; tests fail on orphan routes (ADR5.5)
- [x] Three frames with persistent slots, embed frame, test-only showcase, geometry and keyboard specs at 320, 375, 768, 1280 px (ADR5.3, 5.5)

## Phase 4: Base Azuracast Workflows

The real screens: accounts and setup, library and playlists, schedule, Auto-DJ and public player, live studio and replays, update notice.

**Exit gate:** the 401/403 matrix, the 1,000-track batch check, a live broadcast surviving navigation, end-to-end and chaos tests on Chromium and WebKit, voice switching tests, update-notice tests and an adversarial review.

### Phase 4 checklist

A box marked **(no phase named)** had no phase in the documents, or was promised for a finished phase and not built; it is here until the owner says otherwise.

#### Step 1: accounts, settings, setup, audit
- [x] Sign-in, reset-code and first-admin screens with the listed texts, lands on the role's home (UX3.6)
- [x] Change password dialog and account menu; footer asks who is signed in only when a sign-in is remembered (UX3.6)
- [x] DJs and users screen: create, filter by role, paged, change role, reset code shown once with Copy, delete with confirm, own account protected (UX5.5)
- [x] Audit log screen with date and person filters, "by AI" mark, retention setting (UX6.10)
- [x] Station page: name, tagline, time zone, request time limit (the limit is under Advanced) (UX6.1)
- [x] Station logo upload, shown in the top bar (UX6.1, F2, H library-rest)
- [x] Appearance page: theme colours for light and dark, default light or dark, contrast check, refused if unreadable (UX6.2)
- [x] Appearance: preview of the whole Public Home (UX6.2) Built: the Home shown with the unsaved look under the Appearance form.
- [x] Typography presets in Appearance (F5, ADR5.4) (no phase named) Built: Standard, Plain and Device lettering.
- [x] Homepage page: block switch and order, custom links (at most 12, http or https) (UX6.3)
- [x] Homepage: drag blocks as well as the buttons (RM step 1) Built.
- [x] Settings pages: Save disabled until changed, unsaved changes protected on leave (including side menu and Back), "Reset to defaults", hint with the allowed range, check on leaving a field, sticky Save (UX6, DG3) Built; every page but Limits can be reset.
- [x] After Back and "Leave without saving", the next Back does not return to the screen just left (R pr-97) Built: history entries are numbered, so a refused Back is undone without adding entries.
- [x] No flash of the wrong colour, theme or station name before the public read answers (RM step 1, R pr-60, R pr-61) Built: the page waits for the read (at most 1.5 s on a first visit). Accepted by the owner (2026-12-23): on a first visit the blank wait uses the device theme, so a station set to the other theme changes once, and after 1.5 s "Your station" and the default colour show until the answer arrives.
- [x] Cross-site signed-in person: passes by role, no local password menu (UX3.6)
- [x] Custom sign-in providers: an external OAuth or OIDC provider can be plugged in behind `AuthProvider` and chosen by configuration (ADR4.4, F5) (no phase named) Tried with a stand-in provider only, not a real one.
- [x] Screens of Euno itself accept a cross-site token sign-in (today the token works on the API only) (F2, ADR4.4) (no phase named)
- [x] Bot check (`BotGuard`, Turnstile) can be switched on for public write routes; off by default (ADR3.3, ADR4.5) (no phase named)
- [x] Forms: errors linked to their field (`aria-invalid`), empty forms send nothing, skip link on the plain layout, station name in the display font (R pr-55)
- [x] A shared "session ended" prompt on admin screens (R pr-57)
- [x] Focus goes somewhere sensible after a row or account is removed (R pr-57)
- [x] Account dialog opened from the phone drawer returns focus correctly (R pr-56)
- [x] Screen, open record and filters are in the address on every screen, so Back and links work (UX1) Built: each filter, view and open record is in the address; a user or replay on a later page of its list is fetched until found (`e2e/phase4-address.spec.ts`).
- [x] Settings pages: a value outside its range is refused with the range named; "Saved" is announced politely (UX6) Built. The usage limit rows and check timings on Limits have no range to show.
- [x] A field error added late is announced to screen readers (R pr-50) Built: the text field keeps a polite live region. Not tried with a screen reader.
- [x] Focus is never hidden behind sticky bars; text works at 200% size (DG5) Built: browser tests at 200% on 24 screens (`e2e/phase4-zoom*.spec.ts`); narrow lists then drop pictures and the length column. Not every dialog was checked; not tried on real devices.
- [x] Every request a screen makes has a time limit and an abort path, including playlists, library and users (CONTRIBUTING) Built: requests go through `timedFetch` (`app/entities/session/timedFetch.ts`) with the station's request time limit, and uploads with their own.

#### Admin Overview and setup checklist
- [x] Checklist item: create admin (UX5.1)
- [x] Checklist item: choose limits, "free plan, paid plan or custom", completable on screen (UX5.1, ADR3.5)
- [x] Checklist item: set up storage (UX5.1, F5) Built.
- [x] Checklist item: name your station (UX5.1) Open choice: a station that keeps "Your station" on purpose never ticks this item.
- [x] Checklist item: upload and prepare tracks (UX5.1, H library-rest)
- [x] Checklist item: set a fallback playlist (UX5.1, H library-rest)
- [x] Checklist item: test broadcast, a real short public broadcast (UX5.1, UX4.3) Built: ticked once a show has gone live, whether or not shows are recorded.
- [x] One next step highlighted; a failed check shows on its own line; "Setup is complete." announced; "Show setup checklist" in the page menu (UX5.1, R pr-59) Built.
- [x] Overview: on air now (mode, DJ, track) (UX5.1) (no phase named) Built.
- [x] Overview: warnings (limit near cap, voice paused, storage nearly full) (UX5.1) (no phase named) Built; "nearly full" is the Storage page setting (starting value 90 percent).
- [x] Overview: quick links (Upload tracks, Go to Studio) (UX5.1) (no phase named) Built. "Upload tracks" removed again in Phase 6 (note 6).

#### Admin pages with no step until now
- [x] Limits and usage page: storage, database, requests, voice against limits, "estimated by Euno", edit and switch off, plan presets with source and date (UX6.7, ADR3.5)
- [x] Counters written at real call sites for storage, Durable Object, Turso and others; features are actually shed or refused at limits, never playback, login or health (ADR3.5, multi-host 5, R pr-16) Built: see [multi-host.md](architecture/multi-host.md) section 5 for what is counted and what is left out. Turso rows read and written are not counted: its client gives no rows-read figure.
- [x] Storage page: targets, used, soft cap, "Test connection", empty state (UX6.4) (no phase named)
- [x] Several storage targets can be configured and pooled from settings (F5, ADR3.3) (no phase named) Built: added, changed and removed on the Storage page; keys are stored sealed. A real second provider is unchecked (see the real-account list).
- [x] Added storage: looking up a file address does not read the database and open every key each time (10 ms free-plan limit); redirects and private network addresses are not followed or accepted; the number allowed can be changed with no main storage (from the PR 125 review) Built. Only what an address says is checked: a public name that points at a private machine is accepted, and storages saved earlier are not checked again.
- [x] Studio defaults page: disconnect grace time, dead-air (on, time, level), pad count (UX6.6) (no phase named) The studio uses the reconnect time (studio lease lifetime) and dead air; the pad count is used by the pads.
- [x] Advanced page: every remaining settings group, including idle prompt, give-up time, embed theme, replay jumping (UX6.9) (no phase named) Built: every group without its own page. Replay jumping is in the Replays group.
- [x] History screen: time, title, artist, source; "Show jingles"; date range; "Show more" (UX5.6) (no phase named) Desk tracks of a live show are listed under the DJ's name.
- [x] Play history is recorded, jingles left out, no listener addresses (UX5.6, F2, F6) (no phase named) Auto-DJ and desk plays; Auto-DJ songs covered by the desk are left out.
- [x] Settings "Modules" page (UX7)

#### Step 2: library, prepare, playlists
- [x] Library table: title, artist, album, length, jingle, playlists column; search, jingle filter, paging, newest first (UX5.2)
- [x] Search, filter and open record are in the address (UX1)
- [x] Add tracks by button, file drop and folder drop (UX5.2, F5)
- [x] Progress panel: per-file state, Retry, plain reasons, time estimate, Cancel, "Leave anyway?" also for moves inside the app (UX5.2, R pr-78) UNKNOWN: a long round on a slow connection may find an upload link expired (Retry asks for a new one).
- [x] Skip files already stored, by content hash, so a re-dropped folder resumes (ADR2.3)
- [x] Convert wav, flac, ogg, opus, webm to m4a in the browser; mp3 passes through; bitrate is a setting (ADR2.1, F5, H library-rest) (no phase named)
- [x] Container and codec probing before upload (ADR2.2)
- [x] Prepare in a worker pool: duration, loudness, BPM, cue points (ADR2.2) The decode runs on the main thread (INFERRED that workers cannot). Real time per track is not measured; the starting values are guesses.
- [x] Prepare measures the beatgrid (F5, ADR1.3) (no phase named)
- [x] Prepare measures energy and Camelot key, so harmonic and energy flow work (ADR1.2, ADR2) (no phase named)
- [x] Cover art is extracted, resized and compressed (size is a setting), stripped from the audio, stored and shown with a fallback (ADR2.1, F5, UX3.1, DG7) (no phase named) Built: read from mp3 and m4a tags on upload, shrunk, stored, shown in the player with a fallback. The picture is taken out of the stored audio.
- [x] Tag cleanup and public catalog metadata lookup (ADR2.2, F5) (no phase named) The lookup is off until an admin turns it on (ADR 0002).
- [x] Write-once upload links; `finalize` checks size, first bytes and bounds; batched commit; expired uploads swept (ADR2.3) The usage cost per upload is a guess; the real bucket upload has not been run.
- [x] Upload asks the usage limits first; "Storage is full" text (UX5.2)
- [x] Edit a track: tags, four cue points, jingle, loop mix (UX5.2)
- [x] "Preview" plays a track in the Library (UX5.2, H library-rest)
- [x] Bulk "Add to playlist" and "Delete" with count; "in use by a scheduled show" note (UX5.2, F5)
- [x] Deleting removes stored audio and artwork only when nothing else uses it; stored objects with no track are swept; delete cannot race a same-hash add (ADR2.3, R pr-63)
- [x] `.m3u`, `.m3u8`, `.pls` import with a report; web addresses never fetched (UX5.2, F5, ADR2.4) Entries match only files of the same batch; files already in the Library are listed as skipped.
- [x] Playlists: table, editor, general (weighted), once per X songs, once per X minutes, sequential, one fallback that cannot be off (UX5.3, F3)
- [x] Jingle Mode per track or playlist: hidden from Now playing, history, webhooks, play logs (F3) Built, for Auto-DJ and desk plays; found in code by two checks (2026-12-23).
- [x] "When it plays": hour windows, days, date range (UX5.3, F3, H library-rest)
- [x] Unsaved playlist details protected on every way out (UX5.3, R pr-66)
- [x] Rotation page: repeat windows for track, artist, album (UX6.8)
- [x] Voice page: providers, usage, allowance, switch point, prepare point, auto switch, pause behaviour, reorder (UX6.5)
- [x] Voice page: period word follows the limit's window; empty state says what to do (R pr-69)

Review findings for step 2:
- [x] Search finds non-ASCII letters regardless of case (R pr-63)
- [x] File type judged on more than the first bytes; a wrong content hash is caught or ruled harmless (R pr-64)
- [x] Two finishes of one hash are tested (R pr-64)
- [x] Prepare: length cap before decode where possible, cancelled decode frees memory, worker message errors end at once, more than two channels handled, true peak accuracy (R pr-70)
- [x] Library screen: reload keeps pages and selection, failed reload is shown, edit dialog not stale, client checks tag length and bulk limit, half-selected state (R pr-73)
- [x] Library and playlist tests for abort, stale answers, "Show more" with selection, double press, rate limit (R pr-73, R pr-66)
- [x] ID3 extended header and unsynchronised tags are read; tags are not cut inside a character (R pr-78)
- [x] Single-row upload failures are announced to screen readers (R pr-78)
- [x] Import: retried files are added, Clear does not hide the report, playlist requests have a time limit, batch waiting is unit tested (R pr-81)
- [x] Import: names in other Unicode forms match; unusual playlist dialects (R pr-playlist-import)
- [x] Rotation page error names the allowed range (R pr-rotation-page, UX6)
- [x] The bucket CORS rule also allows the browser's upload `PUT`, and the setup steps say so (R pr-78, RM step 2) The Cloudflare setup steps say so (`npm run setup:cloudflare`); not tried on a real bucket.

#### Step 3: schedule, Auto-DJ, public player, embed
- [x] Weekly, biweekly, one-off shows with skip dates and last date, correct across clock changes (F3)
- [x] Overlaps refused with the clashing show named (UX5.4)
- [x] Show form: title, description, artwork, DJs, start, length, repeat, playlist when nobody is live (UX5.4, F3)
- [x] Admin Day, Week, Month views with an hour grid; pick an empty slot; current time marked (UX5.4)
- [x] "Not filled with music" warning (UX5.4, DG10)
- [x] Delete "only this one" or "this and all later" (UX5.4)
- [x] Public Schedule in the visitor's time zone, grid on desktop, day list with week strip on phones, "On now", time zone shown (UX3.3)
- [x] Time-based playlist overrides apply in Auto-DJ (F3) Built with the playlist "When it plays" windows.
- [x] Server-side idempotent advance; listeners never pick tracks; repeat windows, modes, show playlist, fallback so there is no dead air (F3, ADR4.2)
- [x] Zero-listener "virtual on air" position with no writes (F1, ADR4.2) Built. The separate virtual-position cursor in `core/automix` is not used; after a quiet stretch a new track starts.
- [x] Auto-DJ never replaces a live show's now-playing row (conditional write) (R pr-auto-dj-advance)
- [x] A deleted track leaves the timeline (architecture, Auto-DJ) Built.
- [x] Changing the station time zone re-checks saved shows (R pr-schedule-engine) Built: the Overview says when shows in the coming days would overlap.
- [x] Public now-playing and schedule or up-next route, cached, readable by any site (F2)
- [x] Player bar never unmounts across public screens: cover with fallback, title, artist, mode (Live, Auto-DJ, Reconnecting, Offline), 48 px Play or Pause, never autoplays with sound (UX3.1, F2)
- [x] Now playing: album, elapsed and remaining, volume, one polite announcement per track change; Back closes it (UX3.1) Not tried: the 44 px size of the volume control on real phones.
- [x] Audio quality choice Auto, Full, Lite, and automatic step-down really applied to playback (F1, F2, ADR1.3) Built: the choice is in Now playing and kept on the device; Auto lightens the mix when the device struggles.
- [x] Lighter levels really look lighter: below full quality nothing moves, "minimal" shows the track length instead of running times, and sound breaking off on a device that keeps up (the network) no longer steps Auto down (ADR 0001 decision 3). Not tried on a real weak device or bad network.
- [x] "Are you still listening?" prompt, off by default, admin times (F2, ADR1.2)
- [x] States: connecting, "not on air yet", "Press Play to listen", reconnecting with "Try again" after the give-up time, offline; "Finish setup" link for admins (UX3.1)
- [x] Listener error states for every player failure, safe area padding, volume slider only in Now playing (UX3.1)
- [x] Player reads server clock and timeline; resyncs on wake and network return; stops requests when paused (ADR1.6)
- [x] Track audio from another address plays through the audio graph; the bucket CORS rule is in the setup steps (R pr-89)
- [x] Browser applies the admin playback, drift, tier, transition, clock and tab settings (RM P2 step 11)
- [x] Tempo matching wired: timeline carries `tempoRatio`, `tempoHoldMs`, `tempoReturnMs` and the station range (ADR1.9, RM P2 step 10)
- [x] Tab ownership wired in the player, with `fade_done` (ADR1.7)
- [x] Media Session metadata, artwork and controls; `audioSession` where present (F1, DG7)
- [x] Headphone unplug and interruptions handled (DG7, AGENTS) Built: a pause from the system stays a pause, and audio that returns by itself picks up again. Real phones are unchecked (see the real-device list).
- [x] Home blocks: Live show banner, Now playing hero, Up next, Recent plays, custom links shown as plain text with checked addresses; each block fails alone; branding in the top bar (UX3.2, UX6.3, F2) (no step named)
- [x] Embed: one row with cover, title, artist, mode, Play, "Open station", station accent, theme setting, four states (UX3.5, F2)
- [x] `INTEGRATING.md` has the snippet, the now-playing data and the schedule and up-next data (F2)
- [x] Listener voice: join, renew, switch with crossfade, heartbeat about once a minute, only while playing and while the station is live (ADR3.7, RM P2 step 13) Built (`listenerVoice` settings). RealtimeKit to RealtimeKit only fades in; where the page cannot set the volume (iPhone) it switches at once. Not tried on real provider accounts.
- [x] A voice provider switch or pause reaches the DJ and connected listeners within about a minute each, not only when a join runs out (ADR3.7). Not tried on a real voice provider.
- [x] "Live voice paused. Music continues." and "Turn on voice" (UX3.1, ADR3.7)
- [x] `CUSTOMIZING.md` and the `app/custom/` zone work without editing `core/` or `platform/` (F5, ADR5.4) Built: own pages at `/p/<name>` and own styles (`app/customPages.ts`).

Review findings for step 3:
- [x] Idle pause does not override a manual pause in the status; retry count resets only after a healthy run (R pr-11 F7, F8; that review left both unfixed on purpose)
- [x] A late preload that starts a ramp in the past is tested (R pr-35; `tests/core/playbackTempo.test.ts`)
- [x] Voice: a renewal uses the new token, heartbeat failures are handled, renewal is never after expiry, stop then start is safe, tab switching does not spam (R pr-67) Built: a connection that drops joins again with the newest token. What a provider does when a token runs out mid-connection is not tried (UNKNOWN).
- [x] Voice drivers: two RealtimeKit rooms at once, a room lost during join, Daily error events, "Turn on voice" redraws and clears, and has a test (R pr-76, R pr-83, R pr-85) Built: a RealtimeKit room is left before the next is joined; Daily `error` events end the call ([docs](https://docs.daily.co/reference/daily-js/events/error-events), read 2026-12-22).
- [x] Daily stays usable although its library sends fatal call errors, with browser details, to Daily from a listener's browser (VERIFIED in the package code; what its remotely loaded call code sends is UNKNOWN). Decided by the owner 2026-12-22: keep Daily and warn the admin on the Voice settings page (R pr-85, ADR1.2).
- [x] Schedule screens: save and delete time limits, unsaved show protected, failed re-read not shown as saved, "Add date" only for real airing dates, phone month view can add on empty days, "On now" does not wrap, a list cut by the public limit is said (R pr-schedule-screens) Built.
- [x] Finished one-off shows do not count toward the show limit, or this is shown; audit entry names a new show (R pr-schedule-engine) Built: finished shows do not count; a new show is named in the audit log by its title.
- [x] Auto-DJ refill cost: concurrent refills and rows read bounded (R pr-auto-dj-advance) Built: one refill per `autoDj.refillGapSeconds` and indexed reads (`tests/worker/autoDjSampling.test.ts`). Cost on Workers is not measured (UNKNOWN).
- [x] Embed theme does not flash; embed poll count and framing by other sites checked (R pr-embed-widget) Built; only `/embed` may be framed. Known limit: a host page that declares a dark colour scheme can show a light backdrop for a first moment.
- [x] The tempo end-to-end test and the tempo property test are not flaky (R pr-embed-widget, R phase-2-final). Fixed (R pr-84, PR 113; that this caused the one failure is INFERRED); repeat runs passed (2026-12-22).
- [x] Voice runs only while the station is live, so idle listeners make no voice requests (RM step 3, R pr-85) Built: a playing page asks about the show at the server's pace (once a minute off air) and asks for voice only while a DJ is live.
- [x] Off-air re-checks keep open pages inside the free plan: about 35 idle tabs at 30 s would use 100,000 requests a day (RM step 3, R pr-89) Built: a page and the embed look less and less often off air, also after Play was pressed. The Worker cost of the public reads is not measured (UNKNOWN).
- [x] Public Schedule shows each show's title, hosts and description (F2, UX3.3) (checked in code 2026-12-22)
- [x] Admin schedule form says times are in the station time zone (UX5.4) (checked in code 2026-12-22)
- [x] Home says "Nothing has played yet." on a first run; the Live show banner shows only while a DJ is live (UX3.2)
- [x] Player mute as well as volume (F2)
- [x] Seeking in Replays from the player (RM step 3) Built: position slider and a button per track.
- [x] The timeline read sends cover pictures (RM step 3)
- [x] Up next in the embed, from the schedule route (H embed-now-playing, RM step 3)
- [x] Node host pages: security headers decided (`/embed` stays frameable) and an ETag or equal outside `assets/` (RM step 3, R pr-90) Built on both hosts: only `/embed` may be framed by other sites, and pages carry an ETag.

#### Step 4: live studio and replays
- [x] Simple Mode: state strip, mic button, End broadcast far from the mic, phone order (UX4.3, F4) (R pr-155)
- [x] Go live and End broadcast dialogs; one show per channel; admin "Take over" (UX4.3, ADR4.3)
- [x] Persistent studio controller: navigation, closing a tab or moving to Admin does not end the show; lease ends it after the grace time (F4, ADR4.3)
- [x] On air bar on every shell with time, mic state, Return to Studio, connection-lost countdown (UX4.1)
- [x] Queue: now playing with time left and intro or outro marker, skip, pause, resume, add track, play next, up and down as well as drag (UX4.3) UNKNOWN until tried on real devices: how the delayed skip sounds.
- [x] Jingle pads chosen by the DJ, admin pad count, "Playing" with progress; settle whether a pad ducks the music (UX4.3, F4) The voice mix is checked in Chromium only (Safari and phones UNKNOWN); pads need the storage CORS rule.
- [x] Automatic ducking under the voice (F4) The starting values are UNVALIDATED; on real phones and providers it is UNKNOWN.
- [x] Co-host room management: DJ accounts only (F4, RM P2 step 3). Built: a DJ joins from the Live page, both hear each other, the host removes them, and co-host voices go into the host's replay recording. No guest invitations (decided 2026-12-22): a guest gets an account, or calls in through `call-ins`. Removing one also puts them out of the voice service's room (not one who had already left and stayed connected with a changed page). [Exit review](reviews/pr-231.md).
- [x] DJ voice client: join, renew, pre-warm and crossfade on a switch, "Reconnecting voice", "Live voice is paused" (ADR3.7, UX4.3) (not tried on real provider accounts)
- [x] Voice ends when the studio lease ends (R pr-studio-server)
- [x] Shortcuts off by default, listed, remappable (UX4.3, DG5) The starting keys are a first draft no working DJ has checked.
- [x] Audio check: permission, input choice, level meter with number and words, Speech or Music toggle, leveller and compressor (UX4.2, F4) Built; the starting values of the compressor are not tuned on a real voice.
- [x] DJ Desk Mode: two decks, crossfader with button alternative, three-band EQ, headphone cue, pads; phone note (UX4.4, F4); first to cut. Not tried on real devices (R pr-159). DJ Desk is the first part to cut if the phase runs long (decided 2026-12-12).
- [x] Dead-air protection with admin time, level and switch (F4, UX4.3)
- [x] Studio commands sent and applied by browsers; listeners mix locally; listeners who are playing ask at the server's pace, often while a show is live and rarely otherwise (ADR1.8, R pr-153) Each live listener costs one request every 5 seconds, about 138 listener-hours a day on Workers Free (arithmetic).
- [x] A loaded track is checked to exist (RM step 4)
- [x] Separated replay recording: voice tracks plus command log, stored (F4) Built: each live show is noted with its tracks and times, and the DJ's browser records pads and the voice (co-hosts included) while listeners can hear it, straight to storage. Except in a browser that cannot mix: see the testing list. [Exit review](reviews/pr-231.md).
- [x] Studio Replays: edit, publish, unpublish, delete; DJ sees own, admin all (UX4.5)
- [x] Public Replays: list, replay page, play through the Player bar, "Back to live", track jumps and the switch to turn them off (UX3.4, F2) Built. Not tried on a real phone or in Safari (an iPhone may refuse to start the next track by itself: unknown) (R pr-152).
- [x] Shared blocks still missing: menus, level meter, pad, time display, toast or equal (UX2, DG11) Menus are `SelectField` and the account menu; `Notice` stands in for a toast. All but the account menu are on the showcase page.
- [x] "Getting ready" shown while a show starts; empty queue and no-jingles texts with their next step; "Music resumed after silence. Unmute to go back on air." (UX4.3) Built: the three texts. [Exit review](reviews/pr-231.md).
- [x] Meters and clocks stop animating under reduced motion (DG7) The microphone meters redraw once a second then (R pr-151).
- [x] Public studio sync has a limit against made-up channel ids (R pr-studio-server) A channel's first show can take up to one idle poll to be seen by another server.
- [x] Decide in the studio route whether `applyAtUtcMs` may go backwards (R pr-30)
- [x] A tab re-claimed during a fade cancels the fade (R pr-30)

#### Step 5: update notice
- [x] Admin only notice from the public GitHub Releases API, cached, no token or station data, off switch (zero calls), fails silently (ADR4.7, F5)
- [x] Sanitized release notes, https links only, length cap (ADR4.7)
- [x] Behind a `platform/` seam, never on listener or hot paths (ADR4.7)
- [x] Updates page and a "sync your repo" guide (UX6.11)
- [x] The release check works on the Workers runtime, tested with the real fetch options (R pr-update-notice, PR 92) The deployed version (`core/updates/version.ts`) must be raised with each release; UNKNOWN until a release exists: the check against a real one.
- [x] No release yet counts as no newer release, not a failed check (R pr-update-notice, PR 92)
- [x] The sync guide merges the release tag, not `main` (R pr-update-notice, PR 92)
- [x] Overview shows the "Update available" notice (UX5.1)

#### Whole phase and carried items
- [x] Every data screen has loading, empty (first run and no match), filled and error states with the listed timings (UX1, DG3) Built; checked screen by screen by reading the code ([PR 177](reviews/pr-177-screen-states.md)).
- [x] Studio, upload, Admin code is loaded only when needed, so listeners never download it (ADR3.1) (no phase named) Built: those screens are fetched when opened. An account known to be a listener's does not fetch the Studio's On air bar either (it may once, right after signing in) (R pr-155).
- [x] A test scans UI strings for forbidden words, not only server messages (ADR4.6) Built for the screens a visitor, listener or signed-out person sees.
- [x] A request id in server logs that a signed-out person can quote; one logger (ADR4.6, DG4, RM P2 step 12) (no phase named) The sign-in, setup and reset screens show it when the server fails.
- [x] Digits of equal width for timers, BPM and meters (UX2, DG6)
- [x] `light-dark()` works or has a fallback on the oldest supported browsers (DG11) Built: the production build rewrites it for browsers from Chrome 111, Safari 16.4 and Firefox 128, checked in CI (R pr-175). Not tried on a real old browser.
- [x] Font licence text ships with the build (DG11) (no phase named)
- [x] Focus ring contrast, 8 px spacing and dark overlays covered by tests; lint catches raw values in inline `style` (R phase-3-final) Built; spacing is checked for separate buttons on three pages, list rows and tab strips sit edge to edge ([PR 182](reviews/pr-182-spacing.md)).
- [x] Every new screen has screenshots at 320, 375, 768 and 1280 px and a keyboard-only run (DG8) Built (2026-12-23), confirmed in [review](reviews/pr-179-remaining-boxes.md); the review's own Tab walk and the pictures are not in the repository.
- [x] Player clock uses several round-trip-filtered samples and a monotonic offset, not one reading (F1, RM P2) (no phase named)
- [x] The player passes the browser engine profile, so the WebKit seek guard and Firefox coarse nudging run (F1) (no phase named)
- [x] Shows and the schedule are keyed by channel (F1, ADR4.1) (no phase named)
- [x] Remaining hardcoded tuning numbers become admin settings, such as the reseek threshold and calendar tick (ADR3.5) (no phase named) Built: the screen timings are the `screenTiming` group (the drift and calendar values named here included).
- [x] `/api/clock` does no database work, including the cross-site policy read (ADR4 notes) (no phase named) Public reads no longer read the `http` setting at all.
- [x] Long text and reduced motion on new blocks: added to the showcase (DG11) Built ([review](reviews/pr-179-remaining-boxes.md)). Shows under 30 minutes stay under 44 px high in the timetable.
- [x] Node host: serves the built pages, compresses text or says the proxy must, Dockerfile mentions `CLIENT_ADDRESS_HEADER` (RM P2 step 8, R pr-90, R phase-2-final)
- [x] `/api/clock` request volume limited or reduced (RM P2 step 12) Reduced by two admin settings (about 3 requests per 5 minutes per playing listener). No per-visitor limit: counting it would be a database write per call ([review](reviews/pr-179-remaining-boxes.md)).
- [x] Coordinator contract separates leases and rate limits; cacheable routes and key derivation failures handled; duplicate helpers removed; adapter batch cap below 100 works (RM P2 step 12) Built. The batch cap must be at least 11 (the largest migration); a smaller cap is refused ([review](reviews/pr-179-remaining-boxes.md)).
- [x] Unverified limits settled or labelled: presigned `maxBytes`, Durable Object rows written, D1 batch size (RM P2 step 12) Built: labelled in [multi-host.md](architecture/multi-host.md), section 5. Checked in review ([review](reviews/pr-179-remaining-boxes.md)).
- [x] A workerd test project; chaos spec without self-sent wake events; a diagnostics event and a last slow retry after the fifth failure (RM P2 step 12) Built: `tests/workerd/`, `playback.lastRetryDelayMs`, the `report_failure` command.
- [x] Webhook retry, geo-blocking header and transcoding choices recorded when their work starts (RM P2 step 12) Recorded in [INTEGRATING.md](../INTEGRATING.md), ADR 0002 and the `webhooks` and `compliance` boxes below (2026-12-23).
- [x] `@euno/client` full headless toolkit (F2, ADR3.1) (no phase named) Built ([INTEGRATING.md](../INTEGRATING.md)). Replays are listed and read, not played. Not published to a package registry; not tried from a real second website, phone or voice provider.
- [x] `INTEGRATING.md` guide for building a custom player over the API (F2) (no phase named) The voice needs the provider's library and is left to the iframe player until the toolkit above exists.
- [x] A setup script or page per host that prints the manual steps left: Cloudflare part (ADR3.4) (other hosts are under Host Tests) Built: `npm run setup:cloudflare`. Checked in review ([review](reviews/pr-179-remaining-boxes.md)).
- [x] CLA text and bot before the first outside pull request (ADR1.1) (no phase named) Built: the text, [CLA.md](../CLA.md), not reviewed by a lawyer, and the bot (`.github/workflows/cla.yml`). It ran on GitHub and marked PR 180 (the owner's); asking an outside contributor is tested only against a stand-in.
- [x] README, AGENTS.md and CONTRIBUTING.md status matches the code (AGENTS)

#### Gaps found on 2026-12-23
- [x] Audio output clock mapping (F1): the output-timestamp classes in `core/clock/outputClock.ts` are used by nothing. Wire them or drop the promise.
- [x] Five `clocks` admin settings do nothing: `outputStaleAfterMs`, `outputMaxRttMs`, `outputHistorySize`, `clientTimeoutMs`, `clientMinTimeoutMs` (ADR3.5). Make them work or remove them.
- [x] A Node host run as several instances refuses a SQLite file. Nothing checks this today: there is no instance-count setting.
- [x] Browser tests check visual stability with animations disabled (ADR 0005, lock 5). Built: `e2e/phase5-stability.spec.ts` takes two pictures of every screen, at phone and desktop width in both themes, and they must match. No reference pictures are stored. [Exit review](reviews/pr-231.md).
- [x] Usage metrics `storage.bytes` and `voice.egress_bytes` (multi-host, ADR3.5) are not counted: count them or take them out of the docs. Built: both are counted; voice data is an estimate from minutes (`voice.participantMinuteKb`), not tried against a real bill.
- [x] Overview rows each link somewhere, or the design guide says one link per list (DG page shapes). Built: every row opens the screen that handles it.
- [x] Exact start for a track with no lead-in: it is still started by a timer; needs decoded audio buffers (RM P2 step 9). Built (`player.exactStart*` settings) for devices that may decode full audio, at normal speed; otherwise it still starts by timer. Not tried on real devices or a real storage service. A player built with `@euno/client` does not set a device level, so it decodes on any device.
- [x] Full meters at full quality (features, ADR1.3). Built: a level meter in Now playing on the full quality level, and listeners hear the DJ Desk's EQ. [Exit review](reviews/pr-231.md).
- [x] Add tracks: a drag overlay, and reading each file once instead of twice to save memory (R pr-78). Built: mp3 and m4a are read once. WAV, FLAC, Ogg and WebM are still read a second time to convert them, with only one copy in memory at a time.

#### Phase 4 exit gate
- [x] 401 and 403 matrix over every non-public route (ADR5.5) `tests/worker/authzEveryRoute.test.ts` asks every route.
- [x] 1,000-track batch within quota, resumable, no per-item write explosion (ADR2) `tests/worker/libraryUploadBatch.test.ts`: about 7 database statements per new track at five files a request, about 1 read per round of known ones. Not run against a real D1 daily limit.
- [x] A live broadcast survives navigation (ADR4) `e2e/phase4-live-navigation.spec.ts` and `phase4-live.spec.ts`.
- [x] End-to-end and chaos tests on Chromium and WebKit (ADR5.5) CI runs the whole suite in both, including the clock, wake and offline specs. No run on a real phone or Safari.
- [x] Voice tests: threshold crossing, switching off, switch mid-broadcast (ADR3) `tests/platform/voiceRouter.test.ts`, `voiceUsageBinding.test.ts`, `voiceFlow.test.ts`, `tests/worker/voiceShows.test.ts`.
- [x] Update notice tests: stale, current, newer, prerelease and draft, cache, errors, opt-out, hostile notes (ADR4) `tests/platform/updates.test.ts`, `tests/app/updates.test.ts`.
- [x] No WebSocket or SSE needed anywhere (ADR1.5) A test scans Euno's own code. The voice providers' libraries use their own connections.
- [x] Removing every optional module still builds (ADR5.5) CI runs `build:no-modules`.
- [x] Independent review that verified each box above in code Done 2026-12-23: the [exit review](reviews/pr-231.md), including the boxes closed by PR 229. It holds for what code can show; what needs a real account, device or person is in [the testing list](#waiting-for-real-testing-or-the-owner).

### Screens still to match the reference panel

Checked screen by screen on 2026-12-22 against the [layout rules](design-guide.md#layout-and-interaction-rules-read-first). The reference's song ratings and reports pages have no Euno screen: they belong to modules.

- [x] **Studio, Live** (counterpart: the live studio): desk of three columns, state and actions in the page bar, library beside the queue, cover art, DJ card with level bars.
- [x] **Studio, Live, off air** (the live studio before going on air): names the scheduled shows and lists past shows.
- [x] **Studio, Audio check** (no counterpart; the off-air studio's shape): one centred box with a wide live level meter.
- [x] **Studio, Replays** (the replay list in the live studio): one titled list of rows with a count; editing in the side panel.
- [x] **Overview** (the "today" page): has the short titled lists of what needs attention, what is on air, what is next and what played.
- [x] **Library** (the song library): table and edit column match, with cover art in the rows and the edit column.
- [x] **Playlists** (list with detail): the list beside the open playlist, tracks searched in place, with cover art.
- [x] **Schedule** (the schedule calendar): the grid matches, blocks name their DJs, and the line under the page bar opens the Studio when a hosted show is on or next.
- [x] **DJs and users** (the people table): initials in the rows; the row opens the account.
- [x] **History** (a table page): filters in the page bar (on their own row under it on narrow screens). No cover art: the history answer carries none.
- [x] **Settings pages** (settings with a save bar): one bar with Discard and Save appears once something has changed (docked at the foot of the window since Phase 6, note 4).
- [x] **Audit log** (a table page): filters in the page bar (on their own row under it on narrow screens).

## Phase 5: Built-in Optional Modules

Versioned modules with their own switch, all off at first: lyrics, reactions, requests, reports, analytics, adaptive-autodj, call-ins, chat, webhooks, mcp, compliance, importers. How to use them: [modules](../modules/README.md).

**Exit gate:** disabling or removing all optional modules leaves `core/` and Phases 1 to 4 building and passing, plus an adversarial review.

### Phase 5 checklist
- [x] `ModuleManifest` (id, version, permissions, schema, routes, UI slots) and one registry (ADR5.4) Built: `modules/` (how to write one: [modules/_template](../modules/_template/README.md)), each module with its own switch (all start off), tables, admin settings and routes
- [x] `lyrics`: uploaded LRC and TTML, LRCLIB, `LyricsProvider`; shown in the full tier (F6, ADR1.4) Built. LRCLIB is asked once per song without a file (can be switched off). Shown at full quality only; a DJ's own decks have no line marking. A jingle's or taken-down song's words are never handed out. Not tried against the real lrclib.net or a real host ([review](reviews/phase-5-other-modules.md)).
- [x] `reactions`: like and dislike per track and replay, rate limited (F6) Built: `modules/reactions/`; one vote per browser, a daily cap of votes per address on one track, counts in the Library. Not tried on a real host. Verified by [the review](reviews/phase-5-listener-modules.md).
- [x] `requests`: searchable list, per-playlist toggle, cooldowns, repeat checks (F6) Built; requests play by themselves when no DJ is live. Not tried on a real host ([review](reviews/phase-5-listener-modules.md)).
- [x] `reports`: listener reports, admin triage, sender muting (F6) Built; muting goes by the daily address key and a random id kept in the listener's browser only once they send something ([review](reviews/phase-5-listener-modules.md)).
- [x] `analytics`: live count, peak, hours, coarse regions, no raw addresses (F6) Not counted: listeners of a player built with `@euno/client`, which sends no signal (they are missing from figures and reports).
  - Built ([`modules/analytics`](../modules/analytics)): each playing device sends one anonymous signal per period (default 5 minutes); only counts per period and rough time-zone region are stored. Figures are only as fine as one period; players whose timers the system stops (not measured) and replays are not counted; someone set on it can raise the figures up to the rate limit. [Review](reviews/phase-5-other-modules.md).
- [x] `adaptive-autodj`: rotation weighted by reactions and timezone peaks (F6)
  - Built ([`modules/adaptive-autodj`](../modules/adaptive-autodj)): liked songs get better odds, disliked ones worse, more so in busy hours. "Timezone peaks" is read as busy hours, since votes carry no place. [Review](reviews/phase-5-smarter-auto-dj.md).
- [x] `call-ins`: queue, approval, host mute and drop, rate limited (F6) Built; works only during a live show. UNKNOWN: not tried on a real voice provider, including removal and whether a removed Cloudflare or Daily token still works; on a self-hosted LiveKit server an ended caller can probably rejoin until their token runs out. Any signed-in DJ can take, air and end calls. Leaving Home hangs up ([review](reviews/phase-5-listener-modules.md)).
- [x] `chat`: polled, moderation, muting, rate limited (F6) Built. On Cloudflare with a custom domain the answer is shared for a few seconds (INFERRED from the host code); on Node each look reads the database. Each look counts as one request ([review](reviews/phase-5-listener-modules.md)).
- [x] `webhooks`: the five events, Discord preset, bounded retries, jingles left out (F6, F3) Built. No timer: events are noticed only after a listener, DJ or admin request (at most every 30 s by default). Not tried against a real Discord channel or host ([review](reviews/phase-5-other-modules.md)).
- [x] `mcp`: Streamable HTTP, OAuth 2.1 with PKCE, DCR and CIMD, scopes, validation, rate limits, `via: "ai"` audit, `check_radio`, `ask_for_image`, single-use codes, SSRF block and byte cap (F6, ADR4.4) Built. Only DJs and admins connect; no tool creates accounts or passwords. Tested against the written standard, not yet against a real AI app (UNKNOWN) ([review](reviews/phase-5-other-modules.md)).
- [x] `mcp`, `webhooks`: on the Node host, the block on private addresses checks the address a name resolves to, as the connection is made (R pr-207-ai-control)
- [x] `compliance`: separation caps, SoundExchange and ATH exports, general play-log files, geo-blocking, cookie-consent hook, DMCA takedown and counter-notice (F6) Built. [Exit review](reviews/pr-231.md).
  - Built ([`modules/compliance`](../modules/compliance)): play limits (off until set; a button fills in the US complement, 17 U.S.C. 114(j)(13), read 2026-12-23), taking a track off the air (the file stays reachable by its direct address), ISRC and label, play reports (CSV, TSV, JSON, SoundExchange headers per 37 CFR 370.4, read 2026-12-23, listening hours). Limits bound the Auto-DJ only and give way rather than leave silence. Listener counts come from `analytics`, only as far back as it keeps them; they are not split by country, so SoundExchange totals include every listener.
  - Also built: complaints and counter-notices with the 17 U.S.C. 512(g) restore dates (holidays not counted), a copyright contact line, and country blocking on the listening routes, live voice and calling in (an unknown country passes; audio files on public storage stay reachable by their direct address; a signed-in DJ in a blocked country is refused too). The cookie question appears only for a module that needs consent; none does, and whether anything Euno stores needs consent in some country is UNKNOWN. Composer and publisher are not stored, so a composers' society report may miss columns (INFERRED). [Review](reviews/phase-5-other-modules.md).
- [x] `importers`: Bulk Ingest API with its own tokens, AzuraCast migration with a report of what is not supported (F6, ADR2.4) Built ([INTEGRATING.md](../INTEGRATING.md)). Run against a stand-in, never a real AzuraCast or host ([review](reviews/phase-5-imports.md)).
- [x] `call-ins`: the DJ's Mute holds even against a changed caller page (R phase-5-listener-modules) Built: Mute also goes to the voice service, repeated while the DJ has Live open; muting and unmuting counts each new join against the voice allowance. LiveKit: VERIFIED on a local server. Daily: built from the documented calls, not tried on an account (the id `update-permissions` takes is INFERRED). Cloudflare RealtimeKit: see the testing list below. [Exit review](reviews/pr-231.md).
- [x] Module screens are written in the screen plan before they are built (UX, ADR5.1) ([ux-spec section 9](ux-spec.md#9-optional-modules))
- [x] Auto-DJ: the same song twice in a row in a three-song library while modules were switched (R phase-5-other-modules). Two causes found by reading and fixed, with tests; that one of them is what was seen is INFERRED.
- [x] With every module off or removed, the base app builds and passes; independent review verified each box (ADR5.5) CI removes every module and runs typecheck, lint, tests, the build and the Chromium browser tests. [Exit review](reviews/pr-231.md).

#### Gaps found on 2026-12-23
- [x] `GET /api/modules/requests/open` is a public read that changes the running order and has no request limit.
- [x] CI runs the tests, not only the build, with modules off or removed (ADR 0005, CONTRIBUTING).
- [x] A song taken off the air can be put back when Legal is switched off or removed (today it stays off with no way back).
- [x] Browser tests for the chat and report screens (DG8). Built: `e2e/phase5-chat-reports.spec.ts`. [Exit review](reviews/pr-231.md).
- [x] `analytics` writes one row per playing device per period: the owner allowed this as an exception for the opt-in module (2026-12-23), recorded in ADR 0004 decision 2.

## Phase 6: Testing and tweaks

The owner tests the live site and sends notes; this phase fixes them, redoes two designs and runs the real-account and real-device checks (decided 2026-12-26).

**Exit gate:** none set yet. The host tests below keep their own.

### Phase 6 checklist

Testing notes, 2026-12-26. The owner approved building all of them with the recommended choices (2026-12-26). The two redesigns (DJ Desk and public site) are saved for later: ask what the owner wants first.

- [x] **1. Free-plan limits:** say in the app's docs how they are found. Built: [provider-limits.md](provider-limits.md) lists every number, its source and date, checked weekly; stations read changed plan numbers without a rebuild and ask before using them.
- [x] **2. "Use these limits":** nothing shows which plan is in use. Proposed: mark a plan whose numbers match the current limits. Built: the matching plan is marked "In use".
- [x] **3. Choosing plans:** one button per plan. Wanted: a "select all free plans" or similar. Proposed: a tick box per plan, one confirm. Built: a tick box per plan, "Select all free plans", one confirm.
- [x] **4. Save bar:** its styling is out of place, it sits at the end of its own form (mid-page on short pages), and some parts had their own save button (station logo, added storage, track editor, playlist editor, studio replays, some modules). Built: one bar per page, docked at the foot of the window; dialogs keep their own buttons. The added storage forms (note 7) and the station logo (note 13) use it too.
- [ ] **5. Load times:** first load of the public Home took about 3.3 s to show what is playing (measured 2026-12-26 from the US; the database is in Western Europe). Causes: one now-playing answer makes many database calls in turn, and hashed app files are sent with `max-age=0`. Built: the Auto-DJ reads the library in two queries instead of up to nine, Cloudflare Smart Placement is on, and a browser keeps hashed files for a day, then reuses them while it checks again. Measured on the live site after a redeploy (2026-12-26, browser in the US, seven first visits): 1.7 to 3.2 s, typically 2.2 s; a second visit 0.13 to 0.19 s.
- [x] **6. "Upload tracks" on Admin Overview:** the owner sees no sense in it; it repeats the setup step and the Library ([ux-spec 5.1](ux-spec.md)). Proposed: remove it. Built: removed; the setup step stays.
- [x] **7. Storage:** can the main storage and added storages be one thing, set on the website? The main one's keys are host secrets; nothing technically requires that. Proposed: one list, keys typed on the Storage page and stored sealed (weaker than host secrets when the session secret is the generated one). Built: one list on the Storage page; keys an older install kept on the host are copied into it once. Voice, sign-in and bot check keys are set on the website too.
- [x] **8. Plans by host:** the site does not fit the plan list to where it is hosted; all five show everywhere. Proposed: show the plans that fit the host. Free or paid stays the owner's choice. Built: only the host's plans are offered.
- [x] **9. Alignment:** headers with filters or tools are 57 px high and the sidebar's top row 56 px (Live, Library, Schedule, DJs and users, History, Audit log, at 1280 px). Built: the header row is the sidebar's height.
- [x] **10. Admin and Studio look alike:** a label under the station name (Admin or Studio) and a darker Admin side menu.
- [x] **11. Too many settings:** 349 fields in 38 groups. Wanted: presets for every set of settings, each explained in a sentence or two. Proposed: fields folded under the presets. Built: each settings group has ready-made choices with a sentence each, and its fields are folded under them.
- [x] **12. Accent colour:** Euno's own picker (colour square, hue strip, hex box) on every theme colour.
- [x] **13. Logo variants:** square and wide logos, each with an optional dark one (ux-spec 6.1).
- [x] **14. Default favicon:** Euno's own icon; a station's square logo replaces it.
- [x] **15. Themes:** six ready-made themes, or the owner's own colours for light and dark (ux-spec 6.2).
- [x] **16. Dark mode:** softer field outlines, and Chromium with a mouse draws dropdown lists in the station's colours. Other browsers keep their own list, and the embedded player still follows its own theme setting (Advanced).
- [x] **17. Library filter:** "All / Jingles / Not jingles" reads oddly. Built: "All / Songs / Jingles".
- [x] **18. Library "No tracks match":** it filled the whole table, unlike the Users list. Built: the same spacing.
- [x] **19. Things built twice:** check every screen for the same thing built twice or styled differently (empty states, tables, forms, buttons, dialogs, loading, errors) and list them. Merge none until the owner says. Found 2026-12-26; the owner said to fix all seven, built the same day as one shared block for each:
  - a. Empty lists: a grey box on most screens, a plain grey line in about a dozen places (Playlists, Schedule, parts of modules and settings), and the box's margin differs between screens.
  - b. "Could not load": a red box with "Try again" on most screens, a plain line with no button in about ten places, mostly modules.
  - c. "Leave without saving?": three separate dialogs (Library, Playlists, everywhere else).
  - d. Save results: the bar says "Saved.", the track editor "Changes saved.", rights "Rights details saved.", webhooks a bold line.
  - e. Loading placeholders: written out by hand on each screen, with different spacing.
  - f. Delete buttons: solid red everywhere, outlined (the one for ending a broadcast) on Delete playlist.
  - g. "Show more": the same button written on each list; the public Replays list has its own, with other words and look.
- [x] **20. Update banner:** the "Update available" notice on Admin Overview also says in a sentence what the release is (asked 2026-12-26). Built: the first sentence of the summary at the top of the release notes, else the release title.
- [x] **21. Setup steps:** go through the steps to set up Euno and see whether they can be simpler, including anything redundant on a VPS or other self-hosted server (asked 2026-12-26). This covers the docs and guides on GitHub as well as the website: setup starts at the repository's README and ends at the last thing to configure. Built: one [setup guide](setup.md); the Cloudflare button asks for the setup code; `compose.yaml` adds HTTPS on your own server, which prints a setup code if none is set; adding Cloudflare R2 asks for the account ID instead of an address and region. The button, `compose.yaml` on a public server and real outside accounts are untried (host tests).
- [x] **Modules: add by folder, limited access:** dropping a folder in `modules/` adds it; each module is handed only what its manifest asks for and only its own tables; the build refuses plain ways around that; the Modules page lists it before the switch; `?modules=off` gets past a module on screen ([what it stops and does not](../modules/README.md#add-a-module)).
- [ ] **Updates and module installs from Admin:** through a GitHub key limited to the station's repository. Off by default, the password asked each time, merged only when the checks pass, with a progress display showing which stage an install is at. Built 2026-12-26 (ADR 0004 decision 7), tested against a stand-in for GitHub only: a real key, repository and release are still to be tried.
- [x] **The update check answers the same everywhere:** the last answer is saved and shown when GitHub refuses a check (ADR 0004 decision 7). Built 2026-12-27; the cause on the live site (GitHub's limit per shared address) is inferred, not seen in its logs.
- [ ] **Installs go on with the page closed** (updates and modules): the host wakes the app for each next step (ADR 0004 decision 7). Built 2026-12-27, tested in the local Workers runtime and on Node; not yet tried on the live site.
- [ ] **Self-hosted servers without GitHub:** on your own server or VPS, updates and module installs should not need GitHub. Also look for other things done only for serverless or free-tier limits that needlessly complicate running on a server. Built 2026-12-26 (`npm run serve`; row counts of a database file are no longer shown). A module add was run on a test server; an update to a real release is still to be tried.
- [x] **Public site redesign:** it must look like a good webradio, not the admin interface applied to it. Admin and Studio keep the current look. Built: [design-guide 12](design-guide.md#12-the-public-site); [review](reviews/pr-248-public-site.md). Not tried on a real phone.
- [ ] **DJ Desk redesign:** look and layout much closer to Mixxx, with real CD or platter style decks. Step one is research into what Mixxx actually looks like. Built ([design guide](design-guide.md#the-dj-desk-after-mixxx)); not tried on real devices or by a DJ.

Live page notes, 2026-12-27 (both views, from the owner's screenshot of the live desk):

- [x] **L1. "I don't know what I'm looking at"; the top of the desk looks out of place.** Built: it was meant to be dark but a station theme overrode it; now one dark, flat console, records beside their buttons.
- [x] **L2. Pads, On air and Shortcuts shoved in the bottom right.** Built: pads in one row, the mic in the page bar, Shortcuts behind a button; no third column unless co-hosts or modules need it.
- [x] **L3. Having to scroll to reach them.** Built: one screen from desktop width.
- [x] **L4. Warnings stacked everywhere.** Built: one warning line at most.
- [x] **L5. Useless messages** ("Listeners hear the desk, and your voice, a few seconds after you do." and the like). Built: removed.
- [x] **L6. "Similar-ish issues on the simple view too."** Built: L2 to L5 apply to Simple. [Review](reviews/pr-256.md).
- [ ] **L7. Cover art on the discs** (2026-12-27). Built: the loaded song's cover fills the disc; a plain record without one.
- [ ] **L8. "Have the DJ desk hide the sidebar and top bar so it's the full window."** Built: the menu is put away; the bar is the desk's strip, with Show menu.
- [ ] **L9. The desk should not have Euno's styling forced on it** (2026-12-27). Built: the desk alone has its own DJ-software look; Simple and every other page keep the site's.

- [x] **Song trash** (asked 2026-12-26): every removal of a song goes to a trash in the Library; songs can be restored, are deleted for good after `trash.keepDays` or oldest first when storage is full, and modules cannot delete for good (ADR 0002, ux-spec 5.2). Built and reviewed; modules are blocked from it since [PR 237](https://github.com/Evorsiooo/euno/pull/237).
- [x] **Backups** (asked 2026-12-26): to a separate S3 storage set on the website, with a schedule and a number of copies; a full preset (with song files) and a light one (songs relinked from the connected storages); restore from the website, with a list of missing songs; modules have no access. Built and reviewed; modules are blocked from it since [PR 237](https://github.com/Evorsiooo/euno/pull/237).
- [x] **"Your connected apps" off the Studio Live page** (asked 2026-12-27): it was there only because DJs have no Admin pages. Built: it is a part of "Your settings", which everyone on staff has.
- [ ] **AI control** (asked 2026-12-27):
  - No permission choice of its own: a connection may do what the account's role allows, and the AI app approves each tool. This also answers wanting to change the permissions afterwards. Existing connections get the same.
  - What it can do stays up to date: a tool for every feature it can carry out, a stated reason for every route without one, and a test that fails for a new route with neither.
  - Sign-in, security and backup changes stay on screen ([ADR 0004](decisions/0004-control-plane-concurrency-and-auth.md) decision 4).
  - Not tried with a real AI app since the change. The first tool list of a cold Cloudflare Worker builds every tool's schema (about 8 ms measured in Node, free-plan limit 10 ms): to check on the live site.

Second list of testing notes, 2026-12-26. All are to be built (the owner said yes to note 23 on 2026-12-26) except note 32, which is for later. Public-page redesign stays its own item below: note 22 only removes differences that have no reason.

- [x] **20. Storage page:** hard to read, one text box after another; you cannot tell what one S3 storage is or see the dividers.
- [x] **21. Appearance preview:** an unsaved theme shows only in the Home preview. It should show live on the admin page you are on, and the preview should stand on the right when the screen is wide enough.
- [x] **22. Text styles:** fonts and text styles differ between Public, Studio and Admin for no reason.
- [x] **23. One panel for Studio and Admin:** one menu; DJs see only the Studio pages (approved 2026-12-26).
- [x] **24. Side menu headings:** "Radio", "People" and "Station" look like buttons, not section titles.
- [x] **25. Your own settings:** set a profile picture; replace the key icon by a settings icon that opens a window for picture, name, password and display settings (light or dark).
- [x] **26. "Colours" and "Light or dark":** the Light and Dark tabs and the setting under them are not told apart.
- [x] **27. Divider under the station name:** visible in dark mode, not in light (seen on the Paper theme).
- [x] **28. Save bar:** "saved" and "unsaved changes" have different heights.
- [x] **29. Preset choices:** show them as cards like the themes, not as radio buttons.
- [x] **30. Hierarchy and settings, A to Z:** you cannot tell titles, dividers and sections apart, in the side menu and in pages; similar things are presented differently. Review every settings screen and use one way for titles, sections, presets and hierarchy. (The note ends with "Also some pages", cut off.)
- [x] **31. Strip at the right edge:** the site stops about half a centimetre short of the window, as if a scrollbar were reserved.
- [x] **32. Setup and guides, for later:** review the whole setup (Cloudflare and the step-by-step part) for someone with little technical knowledge. Guides where they are needed, opened on demand, never covering or pushing the fields they explain; the free space on the right of Admin could hold them. Built: a guide column on the Admin pages that need outside setup, read from [setup.md](setup.md).
- [x] **33. Appearance preview size:** the preview of the public Home is small. It should use the room there is.
- [x] **34. Guides beside their fields:** a guide in a narrow column at the far edge makes you look from one side to the other. Split it up, with each part beside the setting it explains, so you read while you fill in.
- [x] **35. Admin styling:** follow the reference admin panel (side menu headings, input boxes, sections, dividers, switches, save bar and anything else that differs) and drop the rules of ours that conflict with it.
- [x] **36. Things far from where you look:** buttons, panels, messages and guides must be next to what you clicked or are reading, on wide screens too (the account settings open far from their button; actions sit alone in the far top right). Audit every screen as a first-time user and write the rule into the design guide.
- [x] **37. Small screens:** changes that use a wide screen better must not make a phone or small laptop worse.
- [x] **38. Repeated text:** the schedule says twice that there are no shows. Check every screen for repeated text, headings, boxes and controls.
- [x] **39. Use of width:** wide screens leave space empty. Modules are a grid of cards with "Add a module" at the top, not one column or full-width rows. The same for other pages where it helps.
- [x] **40. Music manager role:** decided 2026-12-27. A DJ uses the studio only. A Music manager uses the studio plus Library, Playlists and Schedule. Enforced by the server. Its own change and review.
- [x] **41. DJ time slots** (built; numbers are admin settings in Advanced, Schedule). Decided 2026-12-27: a DJ or Music manager may start up to 15 minutes early and finish up to 15 minutes late, never into the next show; no slot, no broadcast; admins any time. The minutes are admin settings. Show a DJ their next slot. Proposed: co-hosts are the DJs on that show or those the host invites live.
- [x] **42. Whose password:** where setup asks for a password next to another service's details, "Your password" reads as that service's. Every box that asks to confirm with a password says it is the Euno one.
- [x] **43. Upload controls:** choosing a module folder looks like plain text. It should be a button, and every other upload control should be checked.

Public-page notes, 2026-12-27 (from the owner's third list; its admin points are recorded separately). All built the same day ([design-guide 12](design-guide.md#12-the-public-site)); not tried on a real phone.

- [x] **P1. One page:** no tabs; the visitor scrolls. Built: stage, home blocks, schedule, replays; `/schedule` and `/replays` open the page at that part.
- [x] **P2. Player centred,** not at the top. Built.
- [x] **P3. No navbar** on the public site. Built: one corner button for the account.
- [x] **P4. "Admin" lighter than "Your settings" and "Sign out"** in the public account menu. Built: the same weight.
- [x] **P5. Too boring.** Built: a full-colour stage, a turning record, colour bands.
- [x] **P6. Wide screens must not cost small ones** (the owner's words: changes so bigger screens can use it better should not be at the detriment of smaller screens). Checked at 320 and 375 px.

Public designs, 2026-12-27 (the owner's requests: ready-made designs to pick in Admin, as modules, each clearly distinct). Built the same day; not tried on a real phone.

- [x] **D1. Pick a design in Admin,** with a live preview. Built: Appearance, Design.
- [x] **D2. The designs are modules** that ship with Euno, and people add their own like any module. Built: `public.design`; what a design controls is said in modules/README.md and where a module is added.
- [x] **D3. Each design looks distinct,** not one look rearranged. Built: Stage, Night line, Listings, Desktop (design guide 12).

### Waiting for real testing or the owner

Moved out of Phases 4 and 5 at the owner's request (2026-12-23): these cannot be finished by writing code alone. None is dropped, and none holds back a phase.

- [ ] Co-host rooms tried on a real voice provider (RM P2 step 3) (from Phase 4)
- [ ] Replay recording tried on real devices and a real storage service (F4). Includes a browser that cannot mix sound, which records without pads and co-hosts; whether any current browser does is UNKNOWN. (from Phase 4)
- [ ] Studio patterns checked with a real DJ before building (UX8, DG9)
- [ ] Go live is disabled until voice is ready, or the owner confirms it stays as built, not held back (UX4.3) (from Phase 4)
- [ ] A screen-reader pass on new screens with a real screen reader (DG1, DG8). An automated scan of every screen runs in CI (`e2e/phase5-accessibility.spec.ts`: names, labels, landmarks, headings, contrast). (from Phase 4)
- [ ] Unplugging headphones pauses playback (DG7, AGENTS). Built: the player and replays pause when the output in use disappears (the chosen one, or the system's where the browser says which that is), and Now playing and Audio check offer an output picker. Both need the browser to name the outputs, which it does only after a microphone permission, and the picker also needs `AudioContext.setSinkId` ([MDN](https://developer.mozilla.org/en-US/docs/Web/API/MediaDevices/enumerateDevices), [MDN](https://developer.mozilla.org/en-US/docs/Web/API/AudioContext/setSinkId), read 2026-12-23). For any other listener Euno sees nothing and the browser decides. Open: whether browsers pause by themselves, UNKNOWN until tried on real devices. (from Phase 4)
- [ ] `compliance`: PRO, PPL and SACEM report layouts, and SPRE, ASCAP and BMI (F6). The layouts are UNKNOWN; only general files exist for them. Needs the societies' own layout documents, or a station that reports to them. (from Phase 5)
- [ ] `call-ins`: the Mute also holds on Cloudflare RealtimeKit (R phase-5-listener-modules). It can only mute once, so a changed caller page can talk until the next ask; no documented way to stop that is known, and finding one needs a real account. Daily's mute is also untried on an account. (from Phase 5)
- [ ] Exact start for a track with no lead-in, on real devices and a real storage service, including the bucket's CORS `range` rule (RM P2 step 9) (from Phase 4)
- [ ] The output delay correction is accurate on real devices (F1) (from Phase 4)
- [ ] The voice data estimate against a real call and its bill (ADR3.5) (from Phase 4)

### Host Tests & Deploy Buttons

The whole site is built, so these can run. Cloudflare is the main test target ([ADR 0003](decisions/0003-runtime-stack-platform-adapters-and-portability.md)); other hosts follow in this order (decided 2026-12-10): Docker (covers the most hosts), Fly, Cloud Run, Vercel, Netlify. Real-account and real-device facts are UNKNOWN until run; none blocks an earlier phase.

**Exit gate:** a host is labelled "tested on" only with a recorded run; every other host stays "should work".

#### Host tests checklist
- [ ] Recorded runs: Cloudflare (main target), then Docker, Fly, Cloud Run, Vercel, Netlify (ADR3.2)
- [ ] Deploy buttons and setup steps for hosts that pass (ADR3.4)
- [x] Listener bundles contain no Admin or Studio code (ADR3)
- [x] A local-disk storage adapter for always-on hosts (ADR3.3, multi-host 3) (no phase named)
- [x] Node host keeps a shared answer cache or says it does not (RM P2 step 13)
- [ ] Non-R2 providers' ranged reads and conditional writes, R2 card and public-access automation, D1 DDL and `RETURNING`, Turso over HTTP, deploy-button migration, a multi-instance race (ADR3, multi-host, R pr-20) Also: whether D1 accepts the table rebuild of migration `0003` in a batch, R2 upload with `if-none-match: *` and its access-token step, Vercel Hobby terms, whether Cloud Run needs a card.
- [ ] RealtimeKit on a real account: no log request leaves a listener's browser and no mic prompt appears (R pr-85, ADR1.2)
- [ ] Public player and embed on real phones: volume, autoplay, lock screen, in-app browsers (RM step 3) Also: audio started inside the embed frame, whether other hosts let sites frame `/embed`, iPhone volume slider and "Turn on voice", listener counting with the screen off.
- [ ] Layout and playback checked on Firefox and real Safari (R phase-3-final)
- [ ] A real station with real tracks and a real R2 or S3 bucket; a Docker build (RM step 3) The Docker build and a local start with `compose.yaml` were seen on 2026-12-27.
- [ ] "Still here" and dropped-connection handling per voice provider on real accounts (RM step 3)
- [ ] A load test with many voice listeners (R voice-leftovers)
- [ ] Move a real AzuraCast station over (ADR2.4) Confirm that its default access rules let the browser call it, the downloads, field meanings and rate limit (all INFERRED).
- [ ] A call-in on each real voice provider: the caller is heard, End call removes them, and whether their token still works afterwards (R phase-5-listener-modules)
- [ ] Upgrading an existing Durable Object that lacks the lease epoch column (R pr-studio-server)
- [ ] Deleting a missing object on R2 and S3 is harmless (R pr-20)
- [ ] First deploy: password hashing fits the CPU limit, `cf-connecting-ip` is sent, `caches.default` works, request counts, command rate limit, schedule save CPU, refill CPU, time zone names (RM P2, P4) Hosted D1 migrations; `workers.dev` for `caches.default`; lower `security.pbkdf2Iterations` if needed. Seen 2026-12-23: a refused sign-in (one password hashing at 100,000 rounds) used 20 to 30 ms of CPU, 175 ms on a cold start (`wrangler tail`). That is over the free plan's 10 ms ([limits](https://developers.cloudflare.com/workers/platform/limits/), read 2026-12-23); about 20 such requests were not stopped. UNKNOWN: whether steady use gets stopped.
- [ ] Voice, tempo, suspend, WebKit position, Web Locks, iframe audio and Media Session checks listed above, on real accounts and phones; blocked audio and token expiry per provider (ADR1.9, ADR3.7) Includes: tempo on real phones recorded in `docs/reviews/` (nothing calls tempo matching verified before), `performance.now()` while suspended (iOS, in-app WebViews), the WebKit seek-guard values, Web Locks in in-app browsers, a recorded run of the playback e2e specs on real WebKit.
- [ ] Voice on one real account per provider (four RealtimeKit audio-only presets, a Daily key, a LiveKit Cloud project): the switching gap with pre-warm (nothing is called seamless before), real minutes against the estimate, whether Cloudflare ships audio-only presets and whether token expiry removes people, the Daily and LiveKit request shapes (INFERRED), the `ListParticipants` answer.
- [ ] A real AI app connects over MCP.
- [ ] Webhooks reach a real Discord channel.
- [ ] Lyrics against the real lrclib.net.
- [ ] Country blocking with Cloudflare's real `request.cf.country`, and behind a real proxy header.
- [ ] A SoundExchange report is accepted by SoundExchange.

## Phase 7: Deferred Companion & Post-V1

A local PC companion and Mixxx/BUTT bridge, an `.m3u8` stream module (Auto-DJ and live, station-set transition sync, CDN caching, session timeout), an OBS bridge, a module registry and a hosted service.

**Exit gate:** none set yet.

### Phase 7 checklist
- [ ] Local companion (`yt-dlp` import through the Bulk Ingest API) (F7, ADR2.4)
- [ ] Mixxx and BUTT audio bridge module (F7)
- [ ] `.m3u8` stream module: CDN cached, idle costs nothing, session timeout and tokens, sync mode setting (F7, ADR1.4)
- [ ] OBS WHIP bridge (F7)
- [ ] Public Module Registry and install screen (F7, ADR5.4)
- [ ] Hosted SaaS control plane (F7)
- [ ] `importers`: move from an AzuraCast backup file, not only its API (UX 9.3). Wanted, not yet: the owner put it in this phase (2026-12-23). Check AzuraCast's real backup format first.
- [ ] An optional self-hosted importer (ADR 0002 decision 4).
- [ ] Listeners' own live EQ or effects (features, ADR1.3): the owner put it in this phase (2026-12-23); what exactly they should be is decided then.

## Future (not scheduled, written down so it is not forgotten)
- [ ] **Per-listener voice cap, or opt-in voice,** per show, to protect the free voice allowance. Not built; first measure real voice usage ([ADR 0003](decisions/0003-runtime-stack-platform-adapters-and-portability.md)). (The earlier concern that anonymous joins could drain the allowance is fixed in Phase 2, step 13.)
- [ ] **Multi-station switcher UI** (decided 2026-12-04: not scheduled). The backend schemas already key by `stationId` and `channelId`; no UI or phase is planned yet. Listed in [features.md](features.md) as out of V1.
- [ ] Voice tracking (pre-recorded links): out of V1 (F7)
- [ ] Per-channel accounts (UX5.5)
- [ ] **Practice station for DJs** (asked 2026-12-23; no urgency): a place where DJs can try the studio and get familiar with it without going on air, as an optional module.
