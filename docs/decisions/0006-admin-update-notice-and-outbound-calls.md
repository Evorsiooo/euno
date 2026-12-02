# 0006. Admin Update-Available Notice & Outbound Calls from the Worker

- **Status:** Accepted
- **Date:** 2026-12-02

## Context

The one-click deploy button (ADR 0003) gives each station its own copy of the repository and its own Cloudflare deployment. Nothing tells an admin that a newer `euno` release exists, so stations drift onto old versions silently, including ones with security fixes.

Until now no ADR permits the Worker to call a third party on its own behalf. Cloudflare-hosted dependencies are reached only through `platform/` bindings, and `AGENTS.md` / ADR 0004 set a zero-IP-logging, no-tracking privacy stance. A version check is the first outbound call, so the rules for it are decided here, before any code depends on them.

The deployed site cannot update itself: the station's copy of the repo and its Cloudflare build are owned by the station operator. The notice can only point to the manual step that does that.

## Decision

1. **Admin-only notice.** The Admin console shows an "Update available" notice (with release notes) when the latest published GitHub release is newer than the version baked into the deployed build. It never appears on Public or Studio surfaces. Phase 4 delivers it (no admin UI exists before then).
2. **Version source.** The deployed version is a build-time constant derived from the repository version (`package.json` / release tag). It is never read from the network. The latest version is read from the public GitHub Releases API for the upstream `euno` repository. Only non-draft, non-prerelease releases count, and the comparison is semver.
3. **Unauthenticated, no new secrets.** The request is a plain public `fetch` with no token, no cookies, and a generic client `User-Agent`. It carries no station URL, station name, user, listener, or deployment identifier. No new secret or binding is introduced. GitHub can see only the Worker's egress IP, as with any HTTP request. The check is not telemetry and must stay that way: adding any station-identifying data to it requires a new ADR.
4. **Cached, off the hot path.** The result (including a failure marker) is cached for a few hours, so repeated Admin page views do not call GitHub. The exact TTL is set at implementation and must be a named constant. The call happens only from an authenticated Admin route (`defineRoute`, `admin` role), never from listener-facing, `/api/clock`, or Auto-DJ `advance` paths, and never per request. It must fit within the Worker subrequest and CPU limits in ADR 0003 and cost no database write per page view.
5. **Graceful failure.** Timeout, network error, rate limiting (`403`/`429`), non-`200`, or a malformed payload resolves to "no notice" with a short negative-cache entry. It must never break or delay Admin pages, and it must never be reported to the admin as an error beyond an optional muted "couldn't check" state.
6. **Untrusted release notes.** Release notes are GitHub-authored Markdown, treated as untrusted input. They are rendered through a sanitizing Markdown renderer with raw HTML disabled, links restricted to `https`, and a length cap. They are never injected as HTML directly.
7. **Opt-out.** A config setting disables the check entirely (no outbound call), for privacy-strict or air-gapped stations. The upstream repository coordinates are config, so a fork can point the check at its own releases.
8. **Portable seam.** The outbound fetch sits behind a small `platform/` interface (provisionally `ReleaseFeed`) with a standard `fetch` adapter, in line with ADR 0003: only Web-standard `fetch` is used, so it works on any comparable host. The cache goes through existing platform interfaces rather than a vendor SDK in app code. The notice UI lives in base `app/` Admin, and not in `modules/`, because it is part of the Admin shell and removing it should not be a per-module concern.
9. **Notice, not updater.** The notice links to a documented **"sync your repo"** step and never modifies the repo or the deployment itself. That guide is a Phase 4 deliverable and must cover: syncing the station's copy with upstream, reviewing changes to `app/custom/` customizations, **applying new D1 migrations manually** (`wrangler d1 migrations apply`, since the deploy button does not, per ADR 0003), and redeploying.

## Alternatives & Tradeoffs

- **In-app one-click self-update (rejected):** Requires storing a GitHub or Cloudflare token with write access in the Worker, which breaks the "no new secrets" rule, and would overwrite station customizations unpredictably.
- **Dependabot-style PRs or a GitHub App on the station's copy (rejected for V1):** Needs account-level setup and installs. May be documented later as an optional alternative.
- **Hosted "latest version" endpoint on a project domain (rejected):** Adds infrastructure and a station-identifiable telemetry surface that we would then have to operate.
- **Check from the Admin browser instead of the Worker (rejected):** Puts a third-party request in the admin's browser (exposing their IP and tripping CORS/CSP and WebView limits) and cannot be cached across admins.
- **Cron-driven check with a stored result (not chosen):** Adds a scheduled job and a write for something a lazy, cached read already covers.

## Consequences & Verification

- Establishes the precedent that any future Worker-initiated third-party call needs a documented purpose, a `platform/` seam, caching, graceful failure, and an opt-out, recorded in an ADR. Outbound-call modules such as `modules/webhooks` keep their own scope under ADR 0005.
- Stations that opt out, or that cannot reach GitHub, simply never see the notice.
- Implementation must test: stale vs. current vs. newer-than-deployed versions, prerelease and draft exclusion, cache hit and expiry, timeout and `403`/`429` and malformed-payload paths (all resolving to no notice), opt-out making zero outbound calls, sanitization of hostile release-note Markdown, and that no listener-facing route triggers the fetch.
- README, `docs/architecture.md`, and `docs/features.md` are updated in the same change as this ADR (see Phase 4 in `docs/roadmap.md`).
