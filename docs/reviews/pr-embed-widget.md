# Review: PR 74, Phase 4 step 3 embed widget and INTEGRATING.md

Reviewer: independent, read-only. Head `32fca8b`. Date 2026-12-17.
Verdict: **BLOCK until CI is green** (one failing check, B1). Everything else is PASS with warnings. At review time Unit tests, Typecheck/lint/styles and Build were green; E2E (chromium) FAILED; E2E (webkit) was still running (UNKNOWN).

## Checked
- Full diff (13 files). `tsc --noEmit` clean; `embedModel` unit tests pass (6). VERIFIED.
- No FTN mention in `INTEGRATING.md`, the embed feature, its e2e spec or the roadmap lines; framing is generic ("any website"). No session link or co-author line in the commits. VERIFIED (grep).
- Nothing new on the server: no route, no migration. The `embed` group is public, bounded (5 to 300 s, `theme` from `THEME_CHOICES`). The `STORAGE_GROUP` move into `storageGroup.ts` only keeps `groups.ts` under the line limit; typecheck passes and the group is unchanged. VERIFIED.
- Reads send no cookies (`credentials: "omit"`), use the station's request time limit through the shared `requestLimit` (no `AbortSignal.any`), run one request at a time, stop when hidden and ask again when shown, keep the last good answer on failure. VERIFIED by reading `useEmbed.ts`.
- Text: "Could not load the player." and "Not on air yet" are generic; the frame never shows server detail. VERIFIED.
- CORS claim in INTEGRATING.md ("open to every website"): true. `worker/http/httpPolicy.ts` answers every origin with `*` for public GET routes and never sends credentials. VERIFIED.
- "This repository sets no frame-blocking header": VERIFIED by grep for `x-frame-options`, `frame-ancestors` and `content-security-policy` in `worker/`, `platform/`, `app/`, `hosts/`, `wrangler.jsonc`, `scripts/`, `vite.config.ts` (none). Whether a host or proxy adds one, and how phones treat audio in a frame, is correctly labelled UNKNOWN in the doc and roadmap.
- `/api/now-playing` has `channelId` default "default" (zod), so the frame's call without a channel is valid. VERIFIED.

## Findings
**B1 (VERIFIED, CI log): E2E (chromium) fails 8 tests in `e2e/phase3-keyboard.spec.ts:96` ("tab order, embed at 320/375/768/1280 px", light and dark).** The Phase 3 spec expects the empty embed frame to have no tab stops (`expect(await tagStops(page)).toBe(0)`, line 100). The frame now has the "Open station" link (and "Try again" in the error state), so the count is no longer 0. The fix is to update that spec to the new truth (the link is reachable once, in order, with a visible focus ring), not to skip or loosen it. The builder's own embed spec did not catch it because the Phase 3 file was not re-run.

**W1 (VERIFIED against the roadmap): "costs the station nothing per visitor" is too strong.** `INTEGRATING.md` says the read "needs no sign-in and costs the station nothing per visitor". Roadmap step 13 says the cache saves the route's work, not the Worker request itself, and that each request still starts the Worker (INFERRED, UNKNOWN). Reword: "is cached, so it does very little work", and do not promise zero cost.

**W2 (INFERRED): polling load on a free plan.** Each open frame asks every `pollIntervalSeconds` (seed 15 s, so 4 requests a minute per visitor). A busy host site multiplies this and each request still starts a Worker. The seed is already labelled UNVALIDATED; add one line to the doc or the setting comment that a longer interval is the way to protect the free limit, and put the Worker request count into the "Real-account checks" list.

**W3 (VERIFIED by reading): the fallback numbers are written twice.** `embedModel.ts` repeats the seed 15 and the range 5 to 300 and `EMBED_FALLBACK.theme`, while `embedGroup.ts` holds the same. Nothing tests that they match (the player settings got such a test in PR 68, W4). Add a test, or share one constant.

**W4 (VERIFIED, rule): no screenshots.** The project rule is screenshots in the thread for every visual change (light/dark, narrow/wide). There are none for the embed in the project files (checked `euno/screenshots/`). Post them before merge.

**W5 (INFERRED): the theme is applied after the settings read answers**, so a frame set to dark on a dark host site can flash light first (the same known flash as the station colours). Acceptable; add to the roadmap open list.

**N1 (note): `allow="autoplay"` in the snippet** has no effect until the Play button arrives; the doc already says so. Fine.
**N2 (note): any site can frame `/embed`** since no header limits it. It is read-only and shows public data, so the risk is low; a "which sites may frame it" setting is not planned and not needed now.

## Verdict
BLOCK on B1 only. After B1 is fixed and all jobs are green it is PASS with warnings. Merge when CI is green; W1 (wording) and W4 (screenshots) should be done first, W2, W3 and W5 are cheap.

## Follow-up by the builder

- B1 fixed: the keyboard spec now answers the now-playing read and expects the one "Open station" stop in order with a visible ring.
- W1 fixed (INTEGRATING.md wording), W2 recorded (roadmap, UNKNOWN request count), W3 fixed (match test), W4 fixed (screenshots in the project files), W5 recorded in the roadmap as open.
