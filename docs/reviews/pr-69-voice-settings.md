# Review: PR 69, Phase 4 settings screens part 1 (Voice settings page)

Reviewer: independent, read-only. Head `95da118`. Date 2026-12-17.
Verdict: **PASS on the code with warnings; NOT READY TO MERGE as it stands (B1, B2).** The checks on the PR's own head are all green (typecheck, lint, unit, build, E2E chromium and webkit). Nothing was pushed or merged by the reviewer.

## Blockers
**B1 (VERIFIED, local test merge, nothing pushed): the PR does not merge with main, and a naive merge breaks typecheck.** GitHub says `mergeable_state: dirty`. The only text conflict is `app/App.tsx` (both sides add imports and a route; keep both). But the PR moves `useGroup`, `result-notice` and `settings-page` out of `look-settings` into `entities/settings` and `shared/ui`, and main now has a new page that still imports the old paths: `app/features/look-settings/ui/rotation-screen.tsx` (PR 77). After resolving `App.tsx`, `tsc --noEmit` fails with TS2307 on `../model/useGroup`, `./result-notice` and `./settings-page`, and `eslint` reports 13 errors. Fix: merge main, update the three imports in `rotation-screen.tsx`, push, wait for green CI (including WebKit), then ask for a short look at the merge.

**B2 (VERIFIED, docs rule): no docs in the change.** The diff has no change to `docs/roadmap.md` or `docs/ux-spec.md` and no review file in `docs/reviews/`. Project rule: roadmap and decisions are updated in the same change, and a phase step is not "built" without its recorded review. Add the roadmap line (what was built, the two-request save, what stays open) and put the review file in the PR.

## Checked
- Spec: ux-spec 6.5 (providers in priority order with usage, allowance, switch point, "Prepare backup at", "Switch automatically", behaviour when allowance is used up, reordering by buttons). All present. VERIFIED by reading.
- Data: reads `GET /api/admin/settings/voice` and `GET /api/admin/usage`; saves limits with `PUT /api/admin/usage` and the group with `PUT /api/admin/settings/voice`. Both routes are admin routes, so the authorization is on the server. The whole group is sent back with only the page's four fields replaced (`voiceBody`), so the Advanced fields are kept. Unit test covers it. VERIFIED.
- Providers shown come from the server's registry of voice sources, so every registered provider appears even with no stored limit; the "no provider" state only shows when none is registered. VERIFIED (`UsageEvaluator.overview`).
- Limits are admin settings, nothing new hardcoded. The only fixed text is provider display names (`cloudflare`, `daily`, `livekit`), with unknown ids shown as they are. Acceptable.
- Wording: generic, no internals ("Enter a whole number of minutes, or leave it empty.", "The switch point cannot be above the allowance.", plain save/failed notices). VERIFIED.
- Tests: 11 unit tests (parsing, order, move, minutes, drafts, body) and 8 e2e tests (order, save, limit blocking Save, failed limit save stops before the group, empty state, failed load and Try again, Enter saves, layout). Screenshots exist in `euno/screenshots/phase4-voice-settings/`. VERIFIED.
- No FTN mention, no session link. VERIFIED (grep).

## Warnings
**W1 (VERIFIED by reading): two saves, not one.** Limits are saved first, then the group. If the second fails, the limits are already saved while the page says "failed". The hook comment says saving again is safe, which is true (both replace values), and a failed first save skips the second. But the page does not re-read after a failed second save, so what it compares against is stale until the next read. Acceptable; say it in the roadmap line.

**W2 (INFERRED): no "unsaved changes" guard.** The Rotation page now asks before the tab closes while it has unsaved edits; this page does not (ux-spec section 6 lists this as open for all settings pages, but the other new page has it). Leaving silently loses edits to order, limits and switches. Add the same guard once PR 80's fix is in, or list it as open.

**W3 (INFERRED): "this month" wording.** The row says "Used this month" and the hint says "Minutes a month", but the stored limit's window is an admin value. A station that sets another window is told the wrong period. Use the window from the stored limit or say "in the current period".

**W4 (VERIFIED): the empty state says "Add a voice provider to let DJs talk live." with no action.** Providers are added by environment configuration and a station owner cannot do that from this page. Point to the setup guide or say what to do.

**W5 (INFERRED): saving writes the full order into `priority`.** A provider that was not in the stored priority (tried last) becomes explicit at the end, and a stale id in the stored list is dropped. Harmless today (seed lists all three); mention in the roadmap.

**N1:** the PR reformats several files with a different code style (line wrapping) than the rest of the repository, which makes the diff larger than the change. Lint passes, so it is allowed; keep the style consistent in later parts.
**N2 (UNKNOWN):** the real usage numbers are an estimate until the real-account run; the page says "(estimated by Euno)". Good.

## Verdict
Fix B1 and B2, then it is PASS with warnings. W2 and W3 are cheap and worth doing in the same change.

## Re-check, head `9f30712` (2026-12-17)
Verdict: **PASS with warnings.** All six CI jobs green including WebKit and Chromium; GitHub says the branch is clean (mergeable). `tsc --noEmit` and `eslint .` clean locally, the 12 voice-settings unit tests pass.
- B1 fixed: main is merged in; `rotation-screen.tsx` now imports `entities/settings/useGroup`, `shared/ui/result-notice` and `shared/ui/settings-page`; no old path is left. VERIFIED (grep, typecheck).
- B2 fixed: roadmap line, ux-spec 6.5 "Built" note and the review file are in the PR. VERIFIED.
- W2 fixed: the guard uses the same pattern as PR 80 (dirty is false as soon as the result is "saved", and the `beforeunload` handler reads a ref at the moment the page closes), so it has no one-render lag. Test "closing the page asks only while there are unsaved changes": false at load, true after a move, false right after "Saved." VERIFIED by reading; the test passes in both browsers in CI. Editing after a save clears the result, so the guard re-arms. A failed save keeps it armed.
- W1 accepted and written up (two requests; safe to repeat) in the roadmap line, ux-spec and review. Agreed.
- Still open and not blocking: W3 ("this month" wording vs the stored window), W4 (empty state has no action), W5 (saving writes the full order into the priority list), N1 (formatting churn). Record them in the roadmap as open if they are not changed.
