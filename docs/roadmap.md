# Build Roadmap

This roadmap sequences work from our locked foundation ([`docs/decisions/`](decisions/README.md) `0001`–`0005`) through V1 and post-V1 modules. Each phase has an explicit exit gate that must pass before the next phase starts. Undecided items live in [`open-questions.md`](open-questions.md).

## Rules for Every Phase ([ADR 0005](decisions/0005-ui-architecture-ux-process-and-modules.md), decision 6)

- **Real CI is part of every exit gate.** The checks in `AGENTS.md` run in CI (`.github/workflows/`) and pass. Phases 0 and 1 were marked complete before CI existed.
- **Independent adversarial review records are stored in the repository.** One file per PR in [`docs/reviews/`](reviews/).
- **"Phase N complete" is claimed only after verification:** checks run after the final edit, plus a stored review. Docs state no unverified numbers; code that exists but is not wired is described as "not wired".

## Cross-Cutting Decisions

Short summary; each decision's full text is in one ADR:
- Serverless by design, many hosts, thin host entries, coordinator in the app's own database, Turso and any S3-compatible storage, usage limits, voice providers and switching: [ADR 0003](decisions/0003-runtime-stack-platform-adapters-and-portability.md) (detail in [`architecture/multi-host.md`](architecture/multi-host.md)).
- Chat and studio control use polling; playback machine rewrite: [ADR 0001](decisions/0001-core-broadcast-architecture.md).
- No email, vague user-facing messages, update notice and secrets: [ADR 0004](decisions/0004-control-plane-concurrency-and-auth.md).

## Phase 0 — Rigid Base & ADRs *(Complete)*
- `AGENTS.md`, `README.md`, `CONTRIBUTING.md`, `docs/architecture.md`, and ADRs `0001`–`0005`.

## Phase 1 — Repo Scaffold & Mechanical Guardrails *(Complete)*
- Single-deployable workspace layout (`core/`, `platform/`, `modules/`, `app/` with FSD slices + `app/custom/`, `@euno/client` SDK package, `modules/_template/`, one-click Cloudflare deploy config), strict TypeScript config, Vite + React + Tailwind v4 (`tokens.css`), Hono + Drizzle + Cloudflare/local bindings.
- Wire mechanical enforcement: dependency-boundary firewall, `defineRoute` secure-by-default route builder, ESLint/Stylelint complexity/token/motion caps, closed navigation/slot registry skeleton, unit + `fast-check` + `StrykerJS` mutation testing, and Playwright (Chromium + WebKit) geometry & chaos harnesses.
- **Exit gate:** Empty scaffold passes typecheck, lint/boundary/style checks, `defineRoute` enforcement, baseline Playwright geometry check, and isolated adversarial review.

## Phase 2 — Core Broadcast Engine ("Icecast") & `platform/` Spine *(NOT complete — in remediation)*
- Clean-room `core/` (FSL): `ServerClock`, dual-deck playback state machine + Safari/Firefox drift servo, Automix transition planner/player + pluggable `TrackSelector`, gradual adaptive device tiering + optional AFK prompt hooks, and Live Studio WebAudio graph/command protocol.
- `platform/` interfaces and initial adapters (`Database`, multi-bucket `ObjectStorage`, `Coordinator` + quota accounting/circuit-breakers, `VoiceTransport`, `Auth` + cross-origin signed SSO hook, optional `BotGuard`; expired-upload and stale-lease cleanup is done lazily, see ADR 0003).
- **Status:** In remediation (2026-12-02). Three independent audits (core, platform, docs; 15 BLOCK, 62 WARN and 39 NOTE findings in total) found the exit gate unmet. The audit reports live in the project's shared files, not in this repo; the rewrites below address their design findings, and step 9 re-checks the rest. The Phase 2 code exists but is not verified as meeting it. Existing code and tests for the parts being rewritten are replaced, so their old passing results prove nothing about the new design.
- **Remaining before this phase can be called complete (in this order; one task at a time: implement, CI, independent review, merge):**
  1. Rewrite the `core/playback/` machine ([ADR 0001](decisions/0001-core-broadcast-architecture.md) decision 6): **done (PR 11; review in [docs/reviews](reviews/pr-11-playback-machine.md))**. Still open in this step, each its own task: Web Locks tab ownership, studio snapshots and target time, dropping the mixer descriptor.
  2. Usage and limits model ([ADR 0003](decisions/0003-runtime-stack-platform-adapters-and-portability.md), decision 5): **done and merged (PR 16; review in `docs/reviews/pr-16-usage-limits.md`).** Metric registry, batched `recordUsage`, per-source limits check, admin settings with off switches, two dated presets, Cloudflare names removed from the generic layer. Counters are written for Worker requests and D1 rows only; nothing consumes the limits yet (no feature that can be shed exists), and storage, Durable Object, Turso and voice counters arrive with their adapters. Admin screen is Phase 4; the API exists.
  3. Voice: provider-neutral contract, router and Cloudflare RealtimeKit adapter **done and merged (PR 13; [review](reviews/pr-13-voice-contract.md)).** Built into the app's services by step 4; no route uses it yet and there is no real-account run. Still open: the admin "prepare" threshold below the soft limit (the budget view never answers `prepare` until it exists), and a priority order and auto-switch setting in Admin. Daily, then LiveKit, come later.
  4. Composition root: **implemented; CI green and independent review passed ([review](reviews/pr-18-composition-root.md)), awaiting your approval.** `createApp(services, config)` with one checked config (`worker/config.ts`), shared usage and voice builders, and the Cloudflare wiring moved to `hosts/cloudflare/worker.ts`. Limits and usage, and the Cloudflare voice router, are built there. Settings are listed in [multi-host.md](architecture/multi-host.md). Not done here: CORS and body cap (step 5), generated secrets and migrations (step 6), R2 storage wiring, Cloudflare voice "prepare" threshold.
  5. Route-layer policy in the shared route code (`worker/http/defineRoute.ts` and `registerRoutes`, so every host gets it): **CORS** and a **request body size cap**, both read from the checked config of step 4. Why here and not earlier or later: it needs the config object (allowed origins, body limit), and step 4 rewrote the entry file, so it comes right after it and not in parallel; step 2 (limits) is already merged by then, so it does not collide with route changes there. Rules are in [ADR 0004](decisions/0004-control-plane-concurrency-and-auth.md), decision 5. Also update the `@euno/client` comment and the docs that claim CORS today. Tests: public GET routes answer cross-origin; authenticated routes answer only allow-listed origins; `OPTIONS` preflight; `Vary: Origin`; oversized and lying `Content-Length` bodies are rejected before parsing.
  6. Auth and roles rewrite, self-migrating schema, generated secrets, first-admin setup with a setup code, drop `users.email`, and the generic-message string-scan test ([ADR 0004](decisions/0004-control-plane-concurrency-and-auth.md)).
  7. `SqlCoordinator` and the shared coordinator test suite (Durable Object, local SQLite, libSQL); `Database` contract made batch-only and the D1 adapter fixed (done). Lazy cleanup instead of cron: **implemented; CI green and independent review passed ([review](reviews/pr-20-cleanup-trigger.md)), awaiting your approval.** `CleanupTrigger` (`platform/adapters/cleanup/`) starts one sweep per admin interval, claimed with one conditional database write so any number of instances start one; the shared app pokes it after successful admin and studio requests. Admin settings and `GET`/`PUT /api/admin/cleanup`: on/off, interval, chunk size, chunks per run, grace time. The sweeper is host-neutral (renamed from `CloudflareCleanup`). **Not wired in the Cloudflare host** until R2 storage is wired (step 8), because a sweep deletes objects. `SqlCoordinator` and its test suite are not done.
  8. `hosts/node/server.ts` and a Dockerfile; first recorded test on Docker, then Fly; libSQL adapter tested against a real Turso database; generic S3 storage config.
  9. Fix remaining warnings and missing tests, run a fresh independent audit of Phase 2, store its review in the repo, and update this roadmap.
- **Exit gate:** Property (`fast-check`), `StrykerJS` mutation score, race/lease, stall/wake, step-down hysteresis, real-browser audio/network chaos tests, and isolated adversarial review pass before UI feature pages exist.

## Phase 3 — Pre-Code UX Spec, Design Tokens & Empty Shells
- Written Information Architecture (IA) & task-flow spec covering Public (including customizable blocks), Studio, and Admin (including guided onboarding) flows.
- Build `tokens.css` (+ customizable `station.tokens.css`), `app/shared/ui/` primitives (on accessible headless primitives), closed navigation/slot registry, embeddable `<iframe>` shell, and the 3 empty layout shells (Public, Studio, Admin) under persistent top-level Player and Studio session controllers.
- **Exit gate:** Design showcase and empty shells pass Playwright Chromium + WebKit geometry checks (`scrollWidth <= clientWidth`, `boundingBox()` alignment/zero-overlap across `320px/375px/768px/1280px` under 3–60 char stress text), keyboard navigation, and isolated adversarial review.

## Phase 4 — Base Azuracast Workflows
- Studio control commands use polling; voice runs on the multi-provider layer with usage-based switching (ADR 0003, ADR 0001); the Admin usage dashboard shows host-independent usage with admin-configurable limits that can be turned off (ADR 0003).
1. Auth (username + password, no email; [ADR 0004](decisions/0004-control-plane-concurrency-and-auth.md)) + first-run Admin bootstrap + guided onboarding checklist + cross-origin auth/role sync + channel/branding/layout customization + privacy-by-design zero-IP-logging defaults.
2. Media Library + parallel Web-Worker `Prepare` + `.m3u`/`.pls` playlist folder import + Jingle Mode + *Once per X* / sequential playlists + write-once two-phase presigned S3-compatible upload + orphan cleanup + quota circuit-breakers.
3. DST-safe Schedule (weekly, biweekly, one-off + exception dates) & conflict engine + authoritative Auto-DJ `advance` + Public Player/Schedule UI + `@euno/client` headless SDK (`INTEGRATING.md`) + `CUSTOMIZING.md`.
4. Live Studio (Voice-over-AutoDJ + DJ Desk + separated multi-track Replays).
5. Admin "update available" notice (per [ADR 0004](decisions/0004-control-plane-concurrency-and-auth.md)): cached, unauthenticated public GitHub Releases check against the built-in deployed version, shown only in Admin with sanitized release notes, graceful failure, opt-out, and a link to a documented **"sync your repo"** guide (sync with upstream, re-check `app/custom/`, apply migrations if the host needs it, redeploy). It never updates the site itself.
- **Exit gate:** Automated `401`/`403` AuthZ matrix across all non-public routes, 1,000-track batch quota check, live broadcast navigation survival, full Playwright E2E + chaos checks across Chromium + WebKit, and update-notice failure/opt-out/sanitization paths, and isolated adversarial review.

## Phase 5 — Built-in Optional Modules
- Chat uses polling ([ADR 0001](decisions/0001-core-broadcast-architecture.md)).
- Implement `modules/lyrics`, `modules/reactions`, `modules/requests` (per-playlist toggles & cooldowns), `modules/reports`, `modules/analytics` (privacy-safe listener/timezone/ATH aggregates), `modules/adaptive-autodj`, `modules/call-ins`, `modules/chat`, `modules/webhooks` (Discord, etc.), `modules/mcp` (stateless Streamable HTTP + OAuth 2.1, partitioned scopes, Zod validation, `Coordinator` rate limits, `via: "ai"` audit log, `check_radio` diagnostics, `ask_for_image` handoff), `modules/compliance` (artist/album separation rules, SoundExchange/PRO/PPL/SACEM play-log + ATH CSV exports, optional geo-blocking, cookie-consent hook, DMCA agent/takedown workflow), and `modules/importers` (AzuraCast migration) via versioned `ModuleManifest` contracts.
- **Exit gate:** Disabling or removing all optional modules leaves `core/` and Phases 1–4 building and passing cleanly, plus isolated adversarial review.

## Phase 6 — Deferred Companion & Post-V1 Targets
- Optional zero-VPS local PC Companion (YouTube `yt-dlp` ingest + Mixxx/BUTT DJ audio bridge) via `modules/importers` / bridge contracts.
- Option 2 `.m3u8` external stream module (Auto-DJ + Live, station-configurable transition sync mode, CDN caching, session timeout), OBS WHIP bridge module, Public Module Registry UI, and hosted SaaS control plane.
