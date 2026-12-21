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

## Roadmap boxes, "Step 5: update notice" (head `c47aed4`)

Checked in code. 7 pass, 1 does not.

Tick:
1. Admin only notice ... fails silently.
2. Sanitized release notes, https links only, length cap.
3. Behind a `platform/` seam, never on listener or hot paths.
4. Updates page and a "sync your repo" guide.
5. The release check works on the Workers runtime (I ran it on a local Workers runtime; the repository test only checks the fetch options with a stand-in).
6. No release yet counts as no newer release.
8. Overview shows the "Update available" notice.

Do not tick:
7. "The sync guide merges the release tag, not `main`". Only the plain-copy steps do. The fork steps (Sync fork) still bring `main`; the guide says so. Fix: give forks the same tag merge commands, then tick. My earlier PASS did not count this against the guide.

Checked: 18 update unit and route tests and 16 `phase4-updates` browser tests (Chromium) pass on this head. CI had only just started.

Re-check of head `7c4339b`: box 7 now passes. One set of tag merge commands serves forks and plain copies, and the guide says not to use Sync fork. Tick all 8. Only docs changed.
