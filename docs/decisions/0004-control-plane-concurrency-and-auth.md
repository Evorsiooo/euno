# 0004. Control Plane, Concurrency, Auth & Abuse Protection

- **Status:** Accepted
- **Date:** 2026-11-29
- **Amended by:** [0014](0014-multi-host-design.md) (generated persisted secrets replace required ones)
- **Amended by:** [0011](0011-no-email-feature.md) (login is username + password, no email) and 2026-12-02 decision on missing `SESSION_SECRET` (below)

## Context

Auditing `ftn-website` surfaced major control-plane and security gaps:
- Unauthenticated Auto-DJ timeline commits (`POST /api/radio/autodj`) allowing anonymous rotation bypasses and write spam.
- Per-listener D1 writes on clock-sync and 60s SFU heartbeats, plus non-atomic KV rate limiting against a 1,000 writes/day ceiling.
- Live Studio React unmount dropping active hosts on internal navigation, no DB uniqueness on live sessions, hardcoded JWT/AES fallback secrets, and tight Roblox OAuth / hardcoded global singleton (`'autodj'`) coupling.

## Decision

1. **Channel-Scoped Control Plane (Single-Station V1, Multi-Channel Ready):**
   - Key timelines, edge manifests, schedules, and live DJ leases by `channelId` rather than global singletons.
   - Ship V1 with a single default channel in the UI, while keeping the control plane ready for 2+ channels sharing the deduplicated object-storage library within combined free-tier quotas.

2. **Authoritative Server-Driven Auto-DJ Progression & Zero-DB Clock Sync:**
   - Listener clients **never** select tracks or submit timeline state.
   - When zero listeners are active on a channel, deterministic schedule math derives current state with zero compute or DB writes.
   - When active listeners observe low timeline lookahead, they call an idempotent `advance` trigger; the server (`Coordinator` + Worker) atomically computes the next track from the Admin `Prepare` index, updates the edge-cached manifest once, and ignores duplicate concurrent calls.
   - Clock-sync endpoints remain **100% stateless (`0` DB writes)**. Optional listener/SFU metrics must aggregate in `Coordinator` or optional modules, never via hot-path per-listener D1 writes.

3. **Live Broadcast Leases, Co-Hosting & Navigation Continuity:**
   - Enforce at most one active live broadcast lease per `channelId` atomically via `Coordinator` (backed by DB constraints), supporting multiple co-hosts/speakers under that single show lease.
   - Keep active Studio broadcast state above route-level UI views so navigating inside the app never ends a live show. Broadcasts end only via explicit **End Broadcast** (with confirmation), Admin force-takeover, or lease TTL expiry after a configurable disconnect grace window (handing cleanly back to Auto-DJ).

4. **Authentication, Cross-Origin Role Sync, Per-Resource Authorization & Secrets Hygiene:**
   - Provide built-in zero-config authentication (username + password via WebCrypto + signed `HttpOnly` session cookies + first-run Admin bootstrap) alongside a `platform/auth` `AuthProvider` hook for external OAuth/OIDC or **cross-origin signed JWT/SSO auth & role sync** with external websites (works identically across Cloudflare, Vercel, or traditional servers via standard web headers/tokens, with zero Roblox/FTN coupling).
   - Enforce both authentication and per-resource/channel authorization across roles (`admin`, `dj`, `listener`) on every protected endpoint.
   - Validate secrets and forbid hardcoded fallback secrets in every environment. **A weak or malformed secret fails fast. A missing `SESSION_SECRET` is non-fatal** (amended 2026-12-02): protected routes return `401`, public routes keep working, and one error is logged. This lets the placeholder deploy run before secrets are set.
   - For **MCP OAuth 2.1 (`modules/mcp`)**: use partitioned least-privilege scopes (`radio:read`, `library:write`, `schedule:write`, `studio:control`, `admin:danger`) rather than a single `"admin"` scope, validate every tool argument against strict schemas, redeem OAuth codes atomically (`DELETE ... RETURNING`), block SSRF/private IPs + cap streamed bytes on external fetches, and never claim server-side confirmation unless real approval tokens are enforced.

5. **Free-Tier-Safe Abuse, Privacy & Rate Protection:**
   - Gate auth, live join, MCP/OAuth routes, and public mutation routes (e.g., optional reactions/requests/reports) with `Coordinator` rate-limit counters (Durable Objects / atomic DB equivalents—never KV), optionally paired with `BotGuard` (e.g., Turnstile).
   - **Privacy-by-design:** Never persist raw listener IP addresses in DB analytics or play logs; use truncated/anonymized or ephemeral salted hashes strictly for rate-limit windows.

## Alternatives & Tradeoffs

- **Listener-computed timeline commits (rejected):** Creates untrusted track-pick bypasses and concurrent `409` commit storms.
- **External OAuth-only auth (rejected):** Breaks turnkey self-hosting for users without third-party OAuth apps.
- **KV-backed rate limiting (rejected):** Races on read-modify-write and hits Cloudflare's 1,000 writes/day limit.

## Consequences & Verification

- **Required verification once implemented:**
  - Concurrent `advance` and `goLive` requests allow exactly one atomic winner per `channelId`.
  - Navigating within Admin/Public UI while broadcasting keeps the Studio lease alive until explicit end or disconnect TTL expiry.
  - Unauthenticated, cross-role, and cross-channel mutations fail closed (`401`/`403`); weak secrets abort cleanly, and a missing `SESSION_SECRET` yields `401` on protected routes while public routes work.
  - Clock sync executes zero DB reads/writes.

## Implementation Notes (Phase 2)

- `GET /api/clock` is stateless and performs zero DB or coordinator calls.
- Studio lease routes derive the lease holder from the authenticated principal, never from client input. The current holder is redacted for non-admins, and `force` release requires the `admin` role.
- `SESSION_SECRET` and `CROSS_ORIGIN_SSO_SECRET` must be at least 32 characters; weak values abort with `AuthConfigError`. The worker guard (`ensureAuthConfigured`) enforces this on every `/api/*` request. When `SESSION_SECRET` is unset, public routes still run (so the placeholder deploy and E2E work), an error is logged once per isolate, and protected routes return `401`. There is no fallback secret.
- SSO bearer principals are namespaced as `sso:<subject>` so they can never collide with local user ids (and so never share a lease `holderId`).
- Live leases are authoritative in the Durable Object. The D1 `channel_leases` table is a reserved mirror that nothing writes yet, so the cleanup sweep of it is a harmless no-op until a mirror writer exists.
- Ranged S3 reads reject a `Content-Range` longer than the requested window as well as an oversized `Content-Length`. Session cookies are `HttpOnly`; cross-origin SSO uses HS256 with `CROSS_ORIGIN_SSO_SECRET`.
- Rate-limit counters live in the `ChannelCoordinator` Durable Object, are validated, and expired rows are pruned on each check.
