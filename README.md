# euno

A source-available (FSL-1.1-MIT, converts to MIT), serverless, browser-mixed webradio platform — combining an **"Icecast" audio/broadcast core** with an **"Azuracast" public player, schedule, live studio, and admin layer**.

> **Status:** Phases 0 to 3 are complete (Phase 2: core broadcast engine & `platform/` spine, [phase-2-final](docs/reviews/phase-2-final.md); Phase 3: UI plan, tokens, shared blocks and empty page frames, [phase-3-final](docs/reviews/phase-3-final.md); each with CI green and a stored independent review). Some things are only checked by tests, not by real accounts or phones yet; the roadmap lists them as UNKNOWN. Phase 4 (the real screens) is being built. See the [Build Roadmap](docs/roadmap.md) and [Open Questions](docs/open-questions.md).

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
- The app applies its own migrations on the first request (ADR 0003); you run no migration command. Do not mix: running `wrangler d1 migrations apply` on a database the app has already migrated fails with "table exists".
- Current deploy scope: the Phase 4 screens are being added (see the [roadmap](docs/roadmap.md) checklist); sign-in needs only the setup code below.
- `npm run setup:cloudflare` prints the steps left to do by hand after a deploy.
- Secrets (`npx wrangler secret put <NAME>`):
  - `SESSION_SECRET` (optional, minimum 32 characters; if unset the app makes one and keeps it in its database, see ADR 0004)
  - `CROSS_ORIGIN_SSO_SECRET` (optional; minimum 32 characters for signed external-site SSO handoff)
  - `TURNSTILE_SITE_KEY`, `TURNSTILE_SECRET_KEY` (optional; the bot check an admin can switch on)
  - `OAUTH_*` (optional; sign-in with an outside OAuth or OpenID Connect provider, see [the settings list](docs/architecture/multi-host.md))
  - `R2_PUBLIC_URL` (optional; the bucket's public address. Switches R2 storage and cleanup on. For uploads also set `R2_ACCOUNT_ID`, `R2_BUCKET_NAME`, `R2_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY`)
  - `SETUP_CODE` (the one value you must choose: any string, used once on the sign-in page to create the first admin; ignored after that)
  - `IP_HASH_SALT` (optional; salts daily rotating anonymous rate-limit hashes)
  - Other optional settings (session lifetime, database batch size, Cloudflare voice) are listed in [multi-host.md](docs/architecture/multi-host.md), "Settings read at start". A bad setting stops the app from serving until it is fixed.

## Updating

The deploy button creates your own copy of the repository, so `euno` never updates your site by itself. Once the Phase 4 Admin console ships, it will show an **Update available** notice (with release notes) when a newer release exists, and link to a "sync your repo" guide: sync your copy with upstream, re-check your `app/custom/` changes, apply any new migrations if your host needs it, and redeploy. The check is a cached, unauthenticated request to GitHub's public Releases API that sends no station data and can be turned off. See [ADR 0004](docs/decisions/0004-control-plane-concurrency-and-auth.md).

## Goals

- **Zero mandatory VPS:** Auto-DJ, live browser-mixed studio, media management, and public playback run without a dedicated background server. `euno` is serverless by design and never requires a server.
- **$0 free-tier, Cloudflare and other hosts:** Cloudflare is the primary, best-supported target. Any host that can run the standard build is a valid target, listed as *tested on* or *should work*; always-on hosts are valid extras. Only a thin per-host entry/config is allowed. Nothing is deployed off Cloudflare yet. See [ADR 0003](docs/decisions/0003-runtime-stack-platform-adapters-and-portability.md).
- **Usage tracking, no hardcoded limits:** `euno` tracks its own usage on any host; limits are admin-configurable and can be turned off. Voice uses several providers with automatic switching, designed to be as seamless as possible. Chat and studio control use polling. There is no email feature.
- **Universal client reliability:** Playback and broadcasting are engineered for desktop browsers, mobile browsers, in-app WebViews, backgrounded tabs, and flaky networks.
- **Modular by design:** Optional features (reactions, lyrics, extra admin tools, etc.) plug into explicit contracts without coupling to the audio core.
- **Consistent UI & UX:** Shared semantic design tokens, accessible keyboard-first components, and distinct visual density across listener, studio, and admin modes.

## Documentation

- [Feature Specification](docs/features.md) — Concrete V1 scope, optional modules, and Phase 6 boundaries.
- [Build Roadmap](docs/roadmap.md) — Phased implementation order and exit gates.
- [Architecture & System Invariants](docs/architecture.md) — Layer boundaries, control vs. data plane, and reliability rules.
- [Contributing Guide](CONTRIBUTING.md) — Engineering, UI/UX, security, testing, and documentation standards for all changes.
- [Architecture Decisions](docs/decisions/README.md) — Decision log (ADRs) for stack, protocol, and design choices.
- [Open Questions](docs/open-questions.md) — Product questions waiting for the user (none right now).

## License

Source-available under FSL-1.1-MIT: see [LICENSE](LICENSE). Each release converts to MIT after two years (the date rule is in the license text). The software used to convert audio in the browser has its own licences: [third-party notices](public/third-party-notices.txt).
