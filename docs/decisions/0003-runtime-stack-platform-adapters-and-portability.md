# 0003. Runtime Stack, Platform Adapters & Free-Tier Portability

- **Status:** Accepted
- **Date:** 2026-11-29
- **Amended by:** [0007](0007-serverless-by-design-and-host-portability.md) (hosts), [0008](0008-usage-tracking-and-admin-configurable-limits.md) (quotas), [0009](0009-multiple-voice-providers-and-auto-switching.md) (voice), [0012](0012-verification-ci-and-honest-completion.md) (unverified figures), [0014](0014-multi-host-design.md) (coordinator, cron)

> **Note (2026-12-02):** The goal is free tier on Cloudflare *and* other hosts, never requiring a server (ADR 0007). The free-tier figures in this ADR cite no sources and are not confirmed; treat them as unverified until re-checked (ADR 0012). Limits are never hardcoded caps and are admin-configurable (ADR 0008).

## Context

`euno` must run at **\$0 on Cloudflare's free tier** while staying portable to comparable hosts via clean `platform/` boundaries.

Verified free-tier constraints that shape the stack:
- **Cloudflare Workers:** 100,000 requests/day, **10 ms active CPU per invocation**, 128 MB RAM, 50 subrequests, 64 MiB bundle (static assets served separately do not burn Worker CPU or daily requests).
- **Cloudflare D1:** 500 MB/DB (5 GB total), 5,000,000 rows read/day, **100,000 rows written/day** (hard cutoff).
- **Cloudflare Workers KV:** 100,000 reads/day, **1,000 writes/day** (unusable for rate limits, locks, or counters).
- **Cloudflare R2:** 10 GB storage/month, 1,000,000 Class A writes/month, 10,000,000 Class B reads/month, **zero egress fees**.
- **Cloudflare Durable Objects (Free plan):** SQLite-backed DOs included — 100,000 requests/day, 13,000 GB-seconds/day, 5 GB storage.
- **Cloudflare Realtime SFU/TURN:** **1,000 GB egress/month free** (shared between SFU and TURN; ingress free).
- **Competitor tradeoffs:** Deno Deploy (20 GiB/mo egress, sunsetting Apr 2027), Vercel Hobby (100 GB, non-commercial only), Netlify (~15 GB / 300 credits/mo), Render (5 GB/mo, sleeps after 15 min idle), Supabase Storage (1 GB / 5 GB egress, pauses after 7 days idle) all choke if audio flows through app hosting. For object storage overflow: **Backblaze B2** offers **10 GB free + 100% free Class A/B/C API requests** (3× avg storage free egress, or unlimited via Bandwidth Alliance CDNs like Cloudflare), whereas **Tigris** offers **5 GB + zero egress** with a tight **100,000 GET/mo** request cap (requiring aggressive CDN caching). DB swaps cleanly to **Turso (5 GB, 500M reads/mo, 10M writes/mo)** and voice SFU swaps via **LiveKit Cloud (5k min/mo, 50 GB)** or **Daily/100ms (10k min/mo)**.

## Decision

1. **Application & API Stack:**
   - **Language:** Strict TypeScript across `core/`, `platform/`, `modules/`, and `app/`.
   - **Control-Plane API:** **Hono** built purely on Web Standard `Request`/`Response`/`fetch`, running without framework lock-in across Cloudflare Workers, Node/Bun, Netlify Edge, or Vercel.
   - **Frontend UI:** **React** with **Vite** as a client-routed SPA served from Static Assets (`0 ms` Worker CPU and zero Worker request consumption for static navigation), keeping the player shell permanently mounted across routes.
   - **Strict Route Code-Splitting:** Admin, `Prepare`, and Live Studio views must be lazy-loaded in separate chunks so public listener devices never download studio/ingest code.
   - **One-Click Deploy & Headless External-Site Support:** Structure the repository for single-command / one-click Cloudflare deployment (`Deploy to Cloudflare` + automated D1/R2/DO bootstrap). Expose CORS-enabled public/API endpoints, an embeddable **`<iframe>` player**, and a headless **`@euno/client` SDK** (with a dedicated `INTEGRATING.md` AI integration guide) so external websites on Cloudflare, Vercel, or traditional hosts can build custom UIs powered by `euno`. Keep schemas and configuration cleanly parameterized (`stationId` / `channelId`) so future hosted SaaS orchestration stays viable without core rewrites.

2. **Database & Schema Layer:**
   - **SQLite dialect with Drizzle ORM**, sharing a single schema across **Cloudflare D1**, **Turso/libSQL**, and local SQLite in development.

3. **Free-Tier Quota Rules, Multi-Bucket Failover & Self-Throttling:**
   - Never proxy bulk audio bytes through app compute; serve media via zero-egress object storage/CDN (`R2`, `Tigris`, or `Backblaze B2` + Bandwidth Alliance CDN).
   - Support **multi-bucket `ObjectStorage` pooling/failover** (preferring **Cloudflare R2 primary + Backblaze B2 behind CDN** for free Class A/B/C requests, with Tigris/S3 also supported): track `storageTargetId` per stored asset and route new uploads to the next configured target automatically once a bucket reaches its configured soft cap, while existing assets continue serving from their original bucket's public CDN URL.
   - Include **built-in quota visibility & circuit-breakers** in Admin/Platform: track exact storage bytes from DB (`SUM(bytes)`) and lightweight app-level request/write/SFU estimates in `Coordinator` (with optional read-only provider analytics API integration later), allowing stations to enforce hard upload caps and gracefully disable heavy optional paths before breaching free-tier limits.
   - Never use KV for locks, rate limits, or per-event writes; use `Coordinator` (SQLite Durable Objects on Cloudflare, or atomic DB/store equivalents elsewhere).
   - Keep Worker API invocations lean to fit comfortably under the **10 ms CPU** free-tier ceiling.

4. **`platform/` Adapter Interfaces:**
   All application, module, and service code talks exclusively to these `platform/` contracts (never raw vendor SDKs):
   - `Database` — Parameterized queries, chunked batch mutations, atomic transactions.
   - `ObjectStorage` — Multi-target S3/R2 pooling & failover, presigned PUTs, `HEAD`, byte-range reads, write-once conditional creates, deletions.
   - `Coordinator` — Atomic locks/leases with TTLs and global rate-limit counters.
   - `VoiceTransport` — Live SFU session/room creation, participant tokens, and track lifecycle.
   - `Auth` — Generic station user/role/session verification (zero FTN/Roblox coupling).
   - Optional `BotGuard` (anti-abuse verification such as Turnstile) and `ScheduledCleanup` (expired pending uploads and stale lease sweeps).

## Alternatives & Tradeoffs

- **Next.js (`@cloudflare/next-on-pages` / OpenNext) or full-stack SSR frameworks (rejected):** Adds adapter complexity, consumes Worker CPU and daily request quotas on every page render, and complicates persistent audio across route transitions.
- **Svelte 5 (considered for smaller UI runtime):** React selected for mature accessible headless primitives (focus traps, dialogs, roving keyboard navigation) and broader contributor familiarity, offset by keeping listener chunks lean and code-splitting Admin/Studio.
- **Postgres-only schema (rejected as primary):** SQLite + Drizzle targets Cloudflare D1 natively and maps cleanly onto Turso's generous free tier without maintaining two SQL dialects.

## Consequences & Verification

- `AGENTS.md` `Toolchain & Repo Map` will be populated once `0004` and `0005` are accepted and the workspace is scaffolded.
- **Required verification once implemented:**
  - Automated lint/dependency checks reject any vendor SDK imports (`@cloudflare/*`, `aws4fetch`, Turso/LiveKit SDKs, etc.) outside `platform/adapters/`.
  - Bundle inspection confirms public listener entry bundles exclude Admin/`Prepare`/Studio chunks.
  - API endpoints benchmark/profile well below Cloudflare's 10 ms CPU cap and verify operation on both Cloudflare bindings and local SQLite/storage adapters.

## Implementation Notes (Phase 2)

- Contracts live in `platform/contracts/`; Cloudflare adapters in `platform/adapters/cloudflare/`, portable local adapters in `platform/adapters/local/`, and the quota circuit-breaker in `platform/adapters/quota/`.
- Object storage signs S3-compatible requests with WebCrypto SigV4 (no vendor SDK), validates that ranged reads return `206`, and cleanup uses at most 50 ids per `IN` chunk to stay inside D1 bound-parameter limits.
- D1 migrations are not applied by the one-click deploy button; run `wrangler d1 migrations apply euno-db` after deploy.
