# euno

An open-source, serverless, browser-mixed webradio platform — combining an **"Icecast" audio/broadcast core** with an **"Azuracast" public player, schedule, live studio, and admin layer**.

> **Status:** Phase 2 (core broadcast engine & `platform/` spine) is **not complete: it is in remediation** after independent audits. Parts of it are being rewritten or redesigned ([ADR 0013](docs/decisions/0013-rewrite-playback-machine-and-redesign-platform-pieces.md)), and there is no CI yet. Phase 3 has not started. See the [Build Roadmap](docs/roadmap.md) and [Open Questions](docs/open-questions.md).

## Quick Verification Commands

```bash
npm run cf-typegen
npm run typecheck
npm run lint
npm run lint:styles
npm run test
npm run test:mutation
npm run build
npm run build:no-modules
npm run deploy:dry-run
npm run test:e2e
```

## One-Click Cloudflare Deploy

[![Deploy to Cloudflare](https://deploy.workers.cloudflare.com/button)](https://deploy.workers.cloudflare.com/?url=https://github.com/Evorsiooo/euno)

Required bindings declared in [wrangler.jsonc](wrangler.jsonc):
- `DB` — Cloudflare D1 database (`migrations_dir: "drizzle/migrations"`)
- `MEDIA_PRIMARY` — Cloudflare R2 bucket (primary zero-egress media storage)
- `COORDINATOR` — SQLite-backed Durable Object (`ChannelCoordinator`, `new_sqlite_classes` Free-plan migration)
- `ASSETS` — Workers Static Assets (`dist/client`, SPA fallback)
- After deploy, apply D1 migrations manually: `npx wrangler d1 migrations apply euno-db --remote`.
- Current deploy scope: the Phase 1 placeholder shell plus `/api/health` and `/api/clock`; Phase 2 routes need `SESSION_SECRET` to authenticate.
- Secrets (`npx wrangler secret put <NAME>`):
  - `SESSION_SECRET` (minimum 32 characters; required for protected routes. A weak value makes every `/api` request fail loudly; unset is non-fatal: it logs one error, protected routes return 401 and public routes work)
  - `CROSS_ORIGIN_SSO_SECRET` (optional; minimum 32 characters for signed external-site SSO handoff)
  - `IP_HASH_SALT` (optional; salts daily rotating anonymous rate-limit hashes)

## Updating

The deploy button creates your own copy of the repository, so `euno` never updates your site by itself. Once the Phase 4 Admin console ships, it will show an **Update available** notice (with release notes) when a newer release exists, and link to a "sync your repo" guide: sync your copy with upstream, re-check your `app/custom/` changes, apply any new D1 migrations (`npx wrangler d1 migrations apply euno-db --remote`), and redeploy. The check is a cached, unauthenticated request to GitHub's public Releases API that sends no station data and can be turned off. See [ADR 0006](docs/decisions/0006-admin-update-notice-and-outbound-calls.md).

## Goals

- **Zero mandatory VPS:** Auto-DJ, live browser-mixed studio, media management, and public playback run without a dedicated background server. `euno` is serverless by design and never requires a server.
- **$0 free-tier, Cloudflare and other hosts:** Cloudflare is the primary, best-supported target. Any host that can run the standard build is a valid target, listed as *tested on* or *should work*; always-on hosts are valid extras. Only a thin per-host entry/config is allowed. Nothing is deployed off Cloudflare yet. See [ADR 0007](docs/decisions/0007-serverless-by-design-and-host-portability.md).
- **Usage tracking, no hardcoded limits:** `euno` tracks its own usage on any host; limits are admin-configurable and can be turned off. Voice uses several providers with automatic switching (a brief reconnect, not seamless). Chat and studio control use polling. There is no email feature.
- **Universal client reliability:** Playback and broadcasting are engineered for desktop browsers, mobile browsers, in-app WebViews, backgrounded tabs, and flaky networks.
- **Modular by design:** Optional features (reactions, lyrics, extra admin tools, etc.) plug into explicit contracts without coupling to the audio core.
- **Consistent UI & UX:** Shared semantic design tokens, accessible keyboard-first components, and distinct visual density across listener, studio, and admin modes.

## Documentation

- [Feature Specification](docs/features.md) — Concrete V1 scope, optional modules, and Phase 6 boundaries.
- [Build Roadmap](docs/roadmap.md) — Phased implementation order and exit gates.
- [Architecture & System Invariants](docs/architecture.md) — Layer boundaries, control vs. data plane, and reliability rules.
- [Contributing Guide](CONTRIBUTING.md) — Engineering, UI/UX, security, testing, and documentation standards for all changes.
- [Architecture Decisions](docs/decisions/README.md) — Decision log (ADRs) for stack, protocol, and design choices.
- [Open Questions](docs/open-questions.md) — Items not decided yet.
