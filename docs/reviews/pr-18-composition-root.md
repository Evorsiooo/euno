# Review of PR 18: composition root

Spec: ADR 0003 (decisions 2, 3, 5, 7), `docs/architecture/multi-host.md`, AGENTS.md, `docs/roadmap.md` Phase 2 step 4.
Reviewers: fresh, read-only, no writer history. They ran typecheck, lint and the unit tests and read the code. Browser tests ran in CI only.

## Round 1: FAIL (1 BLOCK, 7 WARN), fixed in the same PR
- BLOCK (VERIFIED): the lint rules that keep routes and `new Hono()` out of the entry file covered `worker/**` only, so the new `hosts/cloudflare/worker.ts` escaped them. Fixed: both rules now cover `hosts/**`; firewall tests added for a host entry.
- WARN, fixed: nothing stopped shared `worker/*.ts` from importing a vendor SDK or the Cloudflare adapter barrel (which pulls in the Durable Object). Now banned by lint, with firewall tests for both.
- WARN, accepted and documented: a bad setting now stops static pages too, not only `/api/` (ADR 0003 decision 2: fail at start). A test covers a static path and two failing requests in a row.
- WARN, documented: values are trimmed (secrets included), a blank SSO secret means "SSO off", and `SESSION_COOKIE_SECURE` accepts only `true` or `false`.
- WARN, fixed: `SESSION_TTL_SECONDS` had no upper bound; it is now 1 to 31,536,000 (a safety bound, documented).
- WARN, fixed: a host test did not check what its name said, and one fetch had no assertion. Both rewritten.
- WARN, fixed: a doc said "VERIFIED by tests" for more than the test covered; roadmap step 5 still named the deleted `worker/index.ts`.

## Round 2: PASS (0 BLOCK, 5 WARN)
- WARN, fixed (VERIFIED): the lint ban on the Cloudflare barrel could be bypassed with a trailing slash, `index.js` or a direct `ChannelCoordinator` import. Pattern widened; firewall tests cover each spelling and confirm single adapter files still pass.
- WARN, fixed: Cloudflare voice on a host that did not declare its usage source would silently ignore limits (the router fails open). `createVoiceRouter` now throws at start if a transport's source is undeclared (tested).
- WARN, fixed: fractional voice minutes were truncated to 0 by the recorder. The sink now rounds up (tested). Nothing reports minutes yet.
- WARN, partly fixed: added tests that static pages are counted and that the configured cookie name is used. NOT covered: that the host reads the visitor address from `cf-connecting-ip` (UNKNOWN to test): no route applies the anonymous rate limit yet, so it cannot be exercised through the app. Revisit when one does.
- WARN, fixed: roadmap pointer to this report.

## Checked and clean (round 1)
Auth order and `sso:` principals, missing-secret behaviour, anonymous rate-limit key hashing, per-invocation `http.requests` counting and flush, required-binding check, `/api/` versus static routing, usage runtime wiring, `DB_MAX_BATCH_SIZE` validation, partial voice config, voice budget mapping (DJ never cut, fails open), voice source id, `wrangler.jsonc`, `worker-configuration.d.ts` and `tsconfig.json` agreement, docs consistency.

## What is not covered
No route uses the voice router and nothing reports voice minutes yet. The budget view never answers `prepare` (no admin threshold yet). No real-account voice run. Mutation tests do not cover these files.
