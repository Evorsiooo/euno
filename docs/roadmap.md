# Build Roadmap

This roadmap sequences work from our locked foundation ([`docs/decisions/`](decisions/README.md) `0001`–`0012`) through V1 and post-V1 modules. Each phase has an explicit exit gate that must pass before the next phase starts. Undecided items live in [`open-questions.md`](open-questions.md).

## Rules for Every Phase ([ADR 0012](decisions/0012-verification-ci-and-honest-completion.md))

- **Real CI is part of every exit gate.** The verification commands in `AGENTS.md` run in CI and pass. No CI exists today (no `.github/`), so no phase gate so far was CI-verified.
- **Independent adversarial review records are stored in the repository.** Location: open question.
- **"Phase N complete" is claimed only after verification**, with checks run after the final edit and a stored review. Docs state no unverified numbers; code that exists but is not wired is described as "not wired".

## Cross-Cutting Decisions (2026-12-02)

These apply across phases and are recorded in their ADRs:
- **Serverless by design, multi-host:** never require a server; free tier on Cloudflare and other hosts; "tested on" vs "should work"; thin per-host entry/config ([ADR 0007](decisions/0007-serverless-by-design-and-host-portability.md)).
- **Usage tracking and limits:** host-independent tracking; admin-configurable limits; admin can turn limits and auto-protection off ([ADR 0008](decisions/0008-usage-tracking-and-admin-configurable-limits.md)).
- **Voice:** multiple providers behind one contract, per-provider usage, automatic switching including mid-broadcast (brief reconnect, not seamless); the Cloudflare voice adapter must be fixed and tested against real docs ([ADR 0009](decisions/0009-multiple-voice-providers-and-auto-switching.md)).
- **Chat and studio control use polling** ([ADR 0010](decisions/0010-polling-transport-for-chat-and-studio-control.md)).
- **No email feature** ([ADR 0011](decisions/0011-no-email-feature.md)).

## Phase 0 — Rigid Base & ADRs *(Complete)*
- `AGENTS.md`, `README.md`, `CONTRIBUTING.md`, `docs/architecture.md`, and ADRs `0001`–`0005`.

## Phase 1 — Repo Scaffold & Mechanical Guardrails *(Complete)*
- Single-deployable workspace layout (`core/`, `platform/`, `modules/`, `app/` with FSD slices + `app/custom/`, `@euno/client` SDK package, `modules/_template/`, one-click Cloudflare deploy config), strict TypeScript config, Vite + React + Tailwind v4 (`tokens.css`), Hono + Drizzle + Cloudflare/local bindings.
- Wire mechanical enforcement: dependency-boundary firewall, `defineRoute` secure-by-default route builder, ESLint/Stylelint complexity/token/motion caps, closed navigation/slot registry skeleton, unit + `fast-check` + `StrykerJS` mutation testing, and Playwright (Chromium + WebKit) geometry & chaos harnesses.
- **Exit gate:** Empty scaffold passes typecheck, lint/boundary/style checks, `defineRoute` enforcement, baseline Playwright geometry check, and isolated adversarial review.

## Phase 2 — Core Broadcast Engine ("Icecast") & `platform/` Spine *(NOT complete — in remediation)*
- Clean-room `core/` (FSL): `ServerClock`, dual-deck playback state machine + Safari/Firefox drift servo, Automix transition planner/player + pluggable `TrackSelector`, gradual adaptive device tiering + optional AFK prompt hooks, and Live Studio WebAudio graph/command protocol.
- `platform/` interfaces and initial adapters (`Database`, multi-bucket `ObjectStorage`, `Coordinator` + quota accounting/circuit-breakers, `VoiceTransport`, `Auth` + cross-origin signed SSO hook, optional `BotGuard`/`ScheduledCleanup`).
- **Status:** In remediation (2026-12-02). Independent audits (`audit-core.md`, `audit-platform.md`, `audit-docs.md`) found the exit gate unmet. The Phase 2 code exists but is not verified as meeting it.
- **Remaining before this phase can be called complete:**
  - Rewrite the `core/playback/` machine; replace tab ownership with Web Locks; add studio protocol snapshots and target time; drop the mixer descriptor ([ADR 0013](decisions/0013-rewrite-playback-machine-and-redesign-platform-pieces.md)).
  - Redesign quota/limits/usage tracking, the voice contract, the composition root and config, and the auth/roles model ([ADR 0013](decisions/0013-rewrite-playback-machine-and-redesign-platform-pieces.md), [0008](decisions/0008-usage-tracking-and-admin-configurable-limits.md), [0009](decisions/0009-multiple-voice-providers-and-auto-switching.md), [0007](decisions/0007-serverless-by-design-and-host-portability.md)).
  - Fix the Cloudflare voice adapter against Cloudflare's real docs, with a real test (Cloudflare is the first voice provider).
  - Wire the adapters that no route uses yet, and the usage counters that nothing increments.
  - Add real CI and a stored independent review ([ADR 0012](decisions/0012-verification-ci-and-honest-completion.md)).
  - Triage the audits' remaining findings.
- **Exit gate:** Property (`fast-check`), `StrykerJS` mutation score, race/lease, stall/wake, step-down hysteresis, real-browser audio/network chaos tests, and isolated adversarial review pass before UI feature pages exist.

## Phase 3 — Pre-Code UX Spec, Design Tokens & Empty Shells
- Written Information Architecture (IA) & task-flow spec covering Public (including customizable blocks), Studio, and Admin (including guided onboarding) flows.
- Build `tokens.css` (+ customizable `station.tokens.css`), `app/shared/ui/` primitives (on accessible headless primitives), closed navigation/slot registry, embeddable `<iframe>` shell, and the 3 empty layout shells (Public, Studio, Admin) under persistent top-level Player and Studio session controllers.
- **Exit gate:** Design showcase and empty shells pass Playwright Chromium + WebKit geometry checks (`scrollWidth <= clientWidth`, `boundingBox()` alignment/zero-overlap across `320px/375px/768px/1280px` under 3–60 char stress text), keyboard navigation, and isolated adversarial review.

## Phase 4 — Base Azuracast Workflows
- Studio control commands use polling; voice runs on the multi-provider layer with usage-based switching (ADR 0009, ADR 0010); the Admin usage dashboard shows host-independent usage with admin-configurable limits that can be turned off (ADR 0008).
1. Auth (username + password, no email; [ADR 0011](decisions/0011-no-email-feature.md)) + first-run Admin bootstrap + guided onboarding checklist + cross-origin auth/role sync + channel/branding/layout customization + privacy-by-design zero-IP-logging defaults.
2. Media Library + parallel Web-Worker `Prepare` + `.m3u`/`.pls` playlist folder import + Jingle Mode + *Once per X* / sequential playlists + write-once two-phase presigned R2/B2 upload + orphan cleanup + quota circuit-breakers.
3. DST-safe Schedule (weekly, biweekly, one-off + exception dates) & conflict engine + authoritative Auto-DJ `advance` + Public Player/Schedule UI + `@euno/client` headless SDK (`INTEGRATING.md`) + `CUSTOMIZING.md`.
4. Live Studio (Voice-over-AutoDJ + DJ Desk + separated multi-track Replays).
5. Admin "update available" notice (per [ADR 0006](decisions/0006-admin-update-notice-and-outbound-calls.md)): cached, unauthenticated public GitHub Releases check against the built-in deployed version, shown only in Admin with sanitized release notes, graceful failure, opt-out, and a link to a documented **"sync your repo"** guide (sync with upstream, re-check `app/custom/`, apply D1 migrations, redeploy). It never updates the site itself.
- **Exit gate:** Automated `401`/`403` AuthZ matrix across all non-public routes, 1,000-track batch quota check, live broadcast navigation survival, full Playwright E2E + chaos checks across Chromium + WebKit, and update-notice failure/opt-out/sanitization paths, and isolated adversarial review.

## Phase 5 — Built-in Optional Modules
- Chat uses polling ([ADR 0010](decisions/0010-polling-transport-for-chat-and-studio-control.md)).
- Implement `modules/lyrics`, `modules/reactions`, `modules/requests` (per-playlist toggles & cooldowns), `modules/reports`, `modules/analytics` (privacy-safe listener/timezone/ATH aggregates), `modules/adaptive-autodj`, `modules/call-ins`, `modules/chat`, `modules/webhooks` (Discord, etc.), `modules/mcp` (stateless Streamable HTTP + OAuth 2.1, partitioned scopes, Zod validation, `Coordinator` rate limits, `via: "ai"` audit log, `check_radio` diagnostics, `ask_for_image` handoff), `modules/compliance` (artist/album separation rules, SoundExchange/PRO/PPL/SACEM play-log + ATH CSV exports, optional geo-blocking, cookie-consent hook, DMCA agent/takedown workflow), and `modules/importers` (AzuraCast migration) via versioned `ModuleManifest` contracts.
- **Exit gate:** Disabling or removing all optional modules leaves `core/` and Phases 1–4 building and passing cleanly, plus isolated adversarial review.

## Phase 6 — Deferred Companion & Post-V1 Targets
- Optional zero-VPS local PC Companion (YouTube `yt-dlp` ingest + Mixxx/BUTT DJ audio bridge) via `modules/importers` / bridge contracts.
- Option 2 `.m3u8` external stream module (Auto-DJ + Live, station-configurable transition sync mode, CDN caching, session timeout), OBS WHIP bridge module, Public Module Registry UI, and hosted SaaS control plane.
