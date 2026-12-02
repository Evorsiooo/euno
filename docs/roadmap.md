# Build Roadmap

This roadmap sequences work from our locked foundation ([`docs/decisions/`](decisions/README.md) `0001`–`0006`) through V1 and post-V1 modules. Each phase has an explicit exit gate that must pass before the next phase starts.

## Phase 0 — Rigid Base & ADRs *(Complete)*
- `AGENTS.md`, `README.md`, `CONTRIBUTING.md`, `docs/architecture.md`, and ADRs `0001`–`0005`.

## Phase 1 — Repo Scaffold & Mechanical Guardrails *(Complete)*
- Single-deployable workspace layout (`core/`, `platform/`, `modules/`, `app/` with FSD slices + `app/custom/`, `@euno/client` SDK package, `modules/_template/`, one-click Cloudflare deploy config), strict TypeScript config, Vite + React + Tailwind v4 (`tokens.css`), Hono + Drizzle + Cloudflare/local bindings.
- Wire mechanical enforcement: dependency-boundary firewall, `defineRoute` secure-by-default route builder, ESLint/Stylelint complexity/token/motion caps, closed navigation/slot registry skeleton, unit + `fast-check` + `StrykerJS` mutation testing, and Playwright (Chromium + WebKit) geometry & chaos harnesses.
- **Exit gate:** Empty scaffold passes typecheck, lint/boundary/style checks, `defineRoute` enforcement, baseline Playwright geometry check, and isolated adversarial review.

## Phase 2 — Core Broadcast Engine ("Icecast") & `platform/` Spine *(Complete)*
- Clean-room `core/` (FSL): `ServerClock`, dual-deck playback state machine + Safari/Firefox drift servo, Automix transition planner/player + pluggable `TrackSelector`, gradual adaptive device tiering + optional AFK prompt hooks, and Live Studio WebAudio graph/command protocol.
- `platform/` interfaces and initial adapters (`Database`, multi-bucket `ObjectStorage`, `Coordinator` + quota accounting/circuit-breakers, `VoiceTransport`, `Auth` + cross-origin signed SSO hook, optional `BotGuard`/`ScheduledCleanup`).
- **Exit gate:** Property (`fast-check`), `StrykerJS` mutation score, race/lease, stall/wake, step-down hysteresis, real-browser audio/network chaos tests, and isolated adversarial review pass before UI feature pages exist.

## Phase 3 — Pre-Code UX Spec, Design Tokens & Empty Shells
- Written Information Architecture (IA) & task-flow spec covering Public (including customizable blocks), Studio, and Admin (including guided onboarding) flows.
- Build `tokens.css` (+ customizable `station.tokens.css`), `app/shared/ui/` primitives (on accessible headless primitives), closed navigation/slot registry, embeddable `<iframe>` shell, and the 3 empty layout shells (Public, Studio, Admin) under persistent top-level Player and Studio session controllers.
- **Exit gate:** Design showcase and empty shells pass Playwright Chromium + WebKit geometry checks (`scrollWidth <= clientWidth`, `boundingBox()` alignment/zero-overlap across `320px/375px/768px/1280px` under 3–60 char stress text), keyboard navigation, and isolated adversarial review.

## Phase 4 — Base Azuracast Workflows
1. Auth + first-run Admin bootstrap + guided onboarding checklist + cross-origin auth/role sync + channel/branding/layout customization + privacy-by-design zero-IP-logging defaults.
2. Media Library + parallel Web-Worker `Prepare` + `.m3u`/`.pls` playlist folder import + Jingle Mode + *Once per X* / sequential playlists + write-once two-phase presigned R2/B2 upload + orphan cleanup + quota circuit-breakers.
3. DST-safe Schedule (weekly, biweekly, one-off + exception dates) & conflict engine + authoritative Auto-DJ `advance` + Public Player/Schedule UI + `@euno/client` headless SDK (`INTEGRATING.md`) + `CUSTOMIZING.md`.
4. Live Studio (Voice-over-AutoDJ + DJ Desk + separated multi-track Replays).
5. Admin "update available" notice (per [ADR 0006](decisions/0006-admin-update-notice-and-outbound-calls.md)): cached, unauthenticated public GitHub Releases check against the built-in deployed version, shown only in Admin with sanitized release notes, graceful failure, opt-out, and a link to a documented **"sync your repo"** guide (sync with upstream, re-check `app/custom/`, apply D1 migrations, redeploy). It never updates the site itself.
- **Exit gate:** Automated `401`/`403` AuthZ matrix across all non-public routes, 1,000-track batch quota check, live broadcast navigation survival, full Playwright E2E + chaos checks across Chromium + WebKit, and update-notice failure/opt-out/sanitization paths, and isolated adversarial review.

## Phase 5 — Built-in Optional Modules
- Implement `modules/lyrics`, `modules/reactions`, `modules/requests` (per-playlist toggles & cooldowns), `modules/reports`, `modules/analytics` (privacy-safe listener/timezone/ATH aggregates), `modules/adaptive-autodj`, `modules/call-ins`, `modules/chat`, `modules/webhooks` (Discord, etc.), `modules/mcp` (stateless Streamable HTTP + OAuth 2.1, partitioned scopes, Zod validation, `Coordinator` rate limits, `via: "ai"` audit log, `check_radio` diagnostics, `ask_for_image` handoff), `modules/compliance` (artist/album separation rules, SoundExchange/PRO/PPL/SACEM play-log + ATH CSV exports, optional geo-blocking, cookie-consent hook, DMCA agent/takedown workflow), and `modules/importers` (AzuraCast migration) via versioned `ModuleManifest` contracts.
- **Exit gate:** Disabling or removing all optional modules leaves `core/` and Phases 1–4 building and passing cleanly, plus isolated adversarial review.

## Phase 6 — Deferred Companion & Post-V1 Targets
- Optional zero-VPS local PC Companion (YouTube `yt-dlp` ingest + Mixxx/BUTT DJ audio bridge) via `modules/importers` / bridge contracts.
- Option 2 `.m3u8` external stream module (Auto-DJ + Live, station-configurable transition sync mode, CDN caching, session timeout), OBS WHIP bridge module, Public Module Registry UI, and hosted SaaS control plane.
