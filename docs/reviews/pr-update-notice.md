# Review: PR 92, admin "update available" notice

Independent read-only review of head `f52fe5e`, against ADR 0004 decision 7. Behaviour only; the looks are being changed elsewhere.

## Verdict: BLOCK (one small fix)

## Must fix

**B1. On Cloudflare the check can never work (VERIFIED on a local Workers runtime).**
`GitHubReleaseFeed` calls `fetch` with `redirect: "error"`. Workers throws at once: `Invalid redirect value, must be one of "follow" or "manual"`. The `catch` hides it, so every station on Cloudflare would see "Could not check for updates right now" for ever and no notice. `redirect: "manual"` works, and a redirect then already counts as a failure because the status is not 200. `credentials: "omit"` is accepted. Unit tests did not catch it because they use a fake `fetch`. Add a test that pins the options, or one that runs the call in the Workers runtime.

## Warnings

- **Until the first release exists, everyone sees "Could not check".** The repository has no release today (VERIFIED). GitHub answers 404 for "latest release", which is treated as a failure. Treat 404 as "no newer release".
- **Shared addresses on Cloudflare (INFERRED).** GitHub limits unauthenticated calls per address, and Workers share outgoing addresses, so some checks may be refused. Each new instance also asks again, because the answer is kept in memory only. It fails quietly, which the decision accepts.
- **The guide merges `main`, not the release.** `docs/sync-your-repo.md` says `git merge upstream/main`, so a station can get unreleased changes. Merging the release tag would match the notice.

## Small points

- A bare link at the end of a sentence keeps the full stop in its address.
- Requests that arrive together share one outbound promise. On Workers, if the first request is cancelled the others may hang until they time out (INFERRED, admins only).

## Checked and fine

- Route: sign-in and `admin:danger` for all channels; 401 and 403 cause no check; `no-store`.
- Outbound call: fixed host `api.github.com`, no token, no cookies, a generic user agent, nothing about the station, a time limit, an admin-set cache for success and failure. With the check off there is no call. No database write.
- Release notes: drawn as text elements with no HTML; only `https` links; length cap; the patterns have fixed bounds, so a hostile line cannot stall them (by reading).
- The built-in version is tested against `package.json`.

## Checks run

- Typecheck, lint, style lint pass; 1,156 tests pass (1 skipped).
- CI: lint, unit tests and build pass; both E2E jobs still running at review time. Browser tests not repeated here.
- Not checked: a real release, a real deploy.

## Re-check of head `1f29cfc`

**Verdict: PASS.** Merge once both E2E jobs are green.

- B1 fixed: the real feed code on a local Workers runtime gives the release for 200, "none" for 404 and a failure for 302 (VERIFIED, against a local stand-in for GitHub).
- No release yet now counts as "nothing newer". The guide merges the release tag. Bare links drop the final full stop.
- Left as is, by choice: shared outgoing addresses and the shared promise. A live call to GitHub from here was refused with 403 and no calls left, which is that limit in practice.
- Small: a mistyped or private `repository` setting also answers 404, so it shows "No newer release was found" instead of "Could not check".

Checks: typecheck, lint pass, 1,159 tests pass (1 skipped). CI: lint, unit tests and build pass; both E2E jobs still running.
