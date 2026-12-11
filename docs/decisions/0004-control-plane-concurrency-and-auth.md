# 0004. Control Plane, Concurrency, Auth, Security & Outbound Calls

- **Status:** Accepted
- **Date:** 2026-11-29 (edited in place 2026-12-02; single current source for auth, secrets, abuse protection, user-facing messages and outbound calls)

## Context

Auditing `ftn-website` surfaced major control-plane and security gaps:
- Unauthenticated Auto-DJ timeline commits (`POST /api/radio/autodj`) allowing anonymous rotation bypasses and write spam.
- Per-listener D1 writes on clock-sync and 60s SFU heartbeats, plus non-atomic KV rate limiting against a very low free daily write cap (figure not re-verified).
- Live Studio React unmount dropping active hosts on internal navigation, no DB uniqueness on live sessions, hardcoded JWT/AES fallback secrets, and tight Roblox OAuth / hardcoded global singleton (`'autodj'`) coupling.

## Decision

1. **Channel-Scoped Control Plane (Single-Station V1, Multi-Channel Ready):**
   - Key timelines, manifests, schedules, and live DJ leases by `channelId` rather than global singletons.
   - Ship V1 with a single default channel in the UI, while keeping the control plane ready for 2+ channels sharing the deduplicated object-storage library within combined free-tier quotas.

2. **Authoritative Server-Driven Auto-DJ Progression & Zero-DB Clock Sync:**
   - Listener clients **never** select tracks or submit timeline state.
   - When zero listeners are active on a channel, deterministic schedule math derives current state with zero compute or DB writes.
   - When active listeners observe low timeline lookahead, they call an idempotent `advance` trigger; the server (`Coordinator` + the app's server) atomically computes the next track from the Admin `Prepare` index, updates the manifest once, and ignores duplicate concurrent calls.
   - Clock-sync endpoints remain **100% stateless (`0` DB writes)**. Optional listener/SFU metrics must aggregate in `Coordinator` or optional modules, never via hot-path per-listener D1 writes.

3. **Live Broadcast Leases, Co-Hosting & Navigation Continuity:**
   - Enforce at most one active live broadcast lease per `channelId` atomically via `Coordinator` (backed by DB constraints), supporting multiple co-hosts/speakers under that single show lease.
   - Keep active Studio broadcast state above route-level UI views so navigating inside the app never ends a live show. Broadcasts end only via explicit **End Broadcast** (with confirmation), Admin force-takeover, or lease TTL expiry after a configurable disconnect grace window (handing cleanly back to Auto-DJ).

4. **Authentication, Cross-Origin Role Sync, Per-Resource Authorization & Secrets Hygiene:**
   - Provide built-in zero-config authentication (**username + password**, no email, via WebCrypto + signed `HttpOnly` session cookies + first-run Admin bootstrap with a one-time setup code) alongside a `platform/auth` `AuthProvider` hook for external OAuth/OIDC or **cross-origin signed JWT/SSO auth & role sync** with external websites (works identically across Cloudflare, Vercel, or traditional servers via standard web headers/tokens, with zero Roblox/FTN coupling).
   - Enforce both authentication and per-resource/channel authorization across roles (`admin`, `dj`, `listener`) on every protected endpoint. **Implemented** (`platform/contracts/auth.ts`, `permissions.ts`): a role is a fixed set of permission scopes (`radio:read`, `library:write`, `schedule:write`, `studio:control`, `admin:danger`): admin has all five, `dj` has `radio:read` and `studio:control`, `listener` has `radio:read`. `library:write` and `schedule:write` stay admin-only until the Phase 4 features decide otherwise. The permission set always comes from the role in code, never from a cookie or token. A principal also has a channel scope: every channel (`{ kind: "all" }`) or an explicit list; there is no magic `"*"` value (a literal channel named `*` is just an unknown channel). Every route checks with one helper, `hasPermission(principal, permission, channelId?)`: with a channel id the scope must cover it, without one the action is site-wide and the scope must be every channel. Routes ask for a permission, never a role name. Scopes are stored and signed as `"all"` or a list of channel ids (cookie and SSO claim field `channels`; database column `channels_json`). Accounts sit behind a `UserStore` contract (`SqlUserStore` in the app's own database); a stored row that does not parse counts as no account. The existing crypto helpers stay. Session cookies or SSO tokens issued with the old `allowedChannelIds` field no longer verify (signed in again, nothing is deployed). **Ending a session early (decided):** the signed cookie keeps its normal lifetime, but every route that needs a permission other than `radio:read` re-reads the account from the database and uses the stored role and channels, not the cookie's. A deleted user or a changed role takes effect on the next such request; plain listener reads stay cookie-only, so they cost no extra database read. No revocation list and no short-lifetime refresh. Not done yet: sign-in and first-admin routes (the store has no caller yet), and this re-check.
   - **No email feature:** no reset, verification or notification email, and docs never describe email as a login or contact field. **Account recovery (decided):** an admin issues a one-time reset code for a user; the user enters the code and chooses a new password. The code is shown to the admin once, stored only hashed, expires, and works once; it is never sent anywhere. Not covered: the only admin being locked out (settle it in the sign-in task, without email). The unused `users.email` column is removed (migration `0003`, together with a `CHECK` that `role` is one of the three roles; existing rows keep their account, an unknown role becomes `listener`).
   - **No hardcoded or weak secrets, and none required to start.** A weak or malformed secret (under 32 characters) fails fast. `SESSION_SECRET` and `IP_HASH_SALT` are optional: when unset, Euno generates a strong value once and stores it in the database (not a fallback: it is random and per-installation); an environment value overrides it. Tradeoff accepted: whoever can read the database could then forge sessions, but already holds the password hashes, so the database is already the trust boundary. Only one value is required of the person deploying: a setup code for the first admin.
   - For **MCP OAuth 2.1 (`modules/mcp`)**: use partitioned least-privilege scopes (`radio:read`, `library:write`, `schedule:write`, `studio:control`, `admin:danger`) rather than a single `"admin"` scope, validate every tool argument against strict schemas, redeem OAuth codes atomically (`DELETE ... RETURNING`), block SSRF/private IPs + cap streamed bytes on external fetches, and never claim server-side confirmation unless real approval tokens are enforced.

5. **Free-Tier-Safe Abuse, Privacy & Rate Protection:**
   - Gate auth, live join, MCP/OAuth routes, and public mutation routes (e.g., optional reactions/requests/reports) with `Coordinator` rate-limit counters (Durable Objects / atomic DB equivalents—never KV), optionally paired with `BotGuard` (e.g., Turnstile).
   - **Cross-origin (CORS) and body-size policy lives in the shared route code** (`defineRoute` and `registerRoutes`), so every host gets the same behaviour and no route can skip it. Public `GET` routes answer any origin (`Access-Control-Allow-Origin: *`, no credentials). Authenticated routes answer only an explicit allow-list of origins from the checked config, answer `OPTIONS` preflight, and send `Vary: Origin`. Cross-origin sites authenticate with the signed bearer token (decision 4), so the `Authorization` header is allowed and **cookies are never shared cross-origin** (no `Access-Control-Allow-Credentials`): same-origin cookie sessions stay protected from cross-site requests. A request body larger than the configured maximum is rejected before parsing: the `Content-Length` header is checked first and the body is read with a byte cap, never fully buffered first. Both the allow-list and the body limit are admin settings (the `http` group), read on every request and never hardcoded; the body limit has no per-route override yet. A request over the limit gets a generic 413. If the settings cannot be read, the seed policy applies: no other site is allowed. Built; see the roadmap, Phase 2 step 5, for what is still open there.
   - **Privacy-by-design:** Never persist raw listener IP addresses in DB analytics or play logs; use truncated/anonymized or ephemeral salted hashes strictly for rate-limit windows.

6. **User-facing messages are vague and generic.**
   - Anything a visitor, listener or signed-out person sees says only that something went wrong and what to do next ("Something went wrong. Try again."; "Sign-in failed."). Never shown: stack traces, file paths, route names, table or column names, SQL, library or vendor names, provider ids, environment or secret names, hints that a special or hidden path exists (for example "emergency", "super-user", "backdoor", "debug", "internal"), or whether an account exists (same message for unknown user and wrong password). Forbidden example: "Emergency Super-User Log In" on an admin sign-in page.
   - Detail goes only to server logs with a request id the person can quote (so logs must be good: this makes problems harder to debug from the browser alone). Admin screens may show more detail only to authenticated admins, never secrets. Setup and admin copy follows the same rule (plain names such as "Sign in").
   - Enforced: the rule and a review checklist item live in `AGENTS.md` and `CONTRIBUTING.md`; every independent review looks for leaky copy; a test scans UI strings and API error bodies for the forbidden patterns.

7. **Outbound calls from the app's server need a documented purpose, a `platform/` seam, caching, graceful failure and an opt-out.** The only one so far is the Admin update notice:
   - **Admin-only notice.** The Admin console shows "Update available" (with release notes) when the latest GitHub release is newer than the build's version. Never on Public or Studio surfaces. Delivered in Phase 4.
   - **Version source.** The deployed version is a build-time constant, never read from the network. The latest is read from the public GitHub Releases API for the upstream repository (non-draft, non-prerelease, semver comparison). Repository coordinates are config so a fork can point to its own.
   - **Unauthenticated, no new secrets, not telemetry.** A plain public `fetch`, no token or cookies, generic `User-Agent`, no station URL, name, user or deployment identifier. Adding any station-identifying data needs a recorded decision here.
   - **Cached, off the hot path.** Result (including failure) cached for a few hours (named constant); called only from an authenticated Admin route, never from listener, `/api/clock` or Auto-DJ `advance` paths; no database write per page view.
   - **Graceful failure.** Timeout, network error, `403`/`429`, non-`200` or malformed payload resolves to "no notice" with a short negative cache; never breaks Admin pages. At most a muted "couldn't check" state is shown. GitHub sees only the server's IP address, as with any request.
   - **Untrusted release notes:** sanitizing Markdown renderer, raw HTML disabled, `https` links only, length cap.
   - **Opt-out:** a config setting disables the check (zero outbound calls).
   - **Portable seam:** behind a small `platform/` interface (provisionally `ReleaseFeed`) using only Web-standard `fetch`; the UI lives in base `app/` Admin, not `modules/`.
   - **Scope:** modules that make outbound calls (for example `modules/webhooks`) keep their own scope under ADR 0005.
   - **Notice, not updater.** It links to a documented "sync your repo" guide (sync upstream, review `app/custom/`, apply migrations if the host needs it, redeploy) and never modifies the repo or deployment. Rejected: in-app self-update (needs a write token in the Worker), Dependabot or GitHub App (account setup), a hosted version endpoint (telemetry surface), checking from the admin browser (CORS, IP exposure, no shared cache), cron-driven check.

## Alternatives & Tradeoffs

- **Listener-computed timeline commits (rejected):** Creates untrusted track-pick bypasses and concurrent `409` commit storms.
- **External OAuth-only auth (rejected):** Breaks turnkey self-hosting for users without third-party OAuth apps.
- **KV-backed rate limiting (rejected):** Races on read-modify-write and hits Cloudflare KV's low free daily write cap (figure not re-verified).
- **Email-based reset and verification (rejected):** needs an email provider on every host and another outbound dependency; any future email feature needs a decision recorded here.
- **Verbose errors in production (rejected):** the request id in server logs gives support what it needs.

## Consequences & Verification

- **Required verification once implemented:**
  - Concurrent `advance` and `goLive` requests allow exactly one atomic winner per `channelId`.
  - Navigating within Admin/Public UI while broadcasting keeps the Studio lease alive until explicit end or disconnect TTL expiry.
  - Unauthenticated, cross-role, and cross-channel mutations fail closed (`401`/`403`); weak secrets abort cleanly, and a missing `SESSION_SECRET` yields `401` on protected routes while public routes work.
  - Clock sync executes zero DB reads/writes.
  - Failed requests return the generic body with no internal detail; unknown user and wrong password are indistinguishable; the user-facing string scan passes.
  - First run with no secrets set generates and persists them; an env value overrides.
  - Update notice: stale vs. current vs. newer-than-deployed, prerelease and draft exclusion, cache hit and expiry, timeout and `403`/`429`/malformed paths (all resolve to no notice), opt-out makes zero outbound calls, hostile release-note Markdown is sanitized, no listener-facing route triggers the fetch.

## Implementation Notes

- `GET /api/clock` is stateless and performs zero DB or coordinator calls.
- Studio lease routes derive the holder from the authenticated principal, never from client input; the current holder is redacted for non-admins; `force` release requires `admin`.
- SSO bearer principals are namespaced `sso:<subject>` so they never collide with local user ids; cookies are `HttpOnly`; cross-origin SSO uses HS256 with the optional `CROSS_ORIGIN_SSO_SECRET` (32+ characters).
- Rate-limit counters live behind the `Coordinator` contract (ADR 0003), validated, with expired rows pruned. The limit for each route scope (requests and window) is an admin setting (group `rateLimits`); the number written in a route is only its fallback.
- Phase 2 remediation replaces the existing auth model; see the roadmap.

## History

Edited in place on 2026-12-02. Absorbs former ADRs 0006 (update notice), 0011 (no email), 0015 (generic messages), the secrets decision from 0014, and the auth/roles design from 0013. Those files remain as one-line pointers.
