# Review of PR 38: self-migrating schema, generated secrets, R2 and cleanup in the Cloudflare host

Spec: AGENTS.md, `docs/roadmap.md` Phase 2 steps 6 and 8, ADR 0003 decision 4, ADR 0004 decision 4, `docs/architecture/multi-host.md`.
Reviewer: one fresh, read-only reviewer with no writer history. It read the diff and ran typecheck, lint, the unit tests and the bundle check. Mutation and browser tests run in CI.

## Round 1: PASS with 3 WARN (no BLOCK)
- WARN, fixed: README still said migrations are manual and `SESSION_SECRET` is required; `multi-host.md` still said R2 is not wired. Both now describe the built behaviour, and the README lists the R2 settings.
- WARN, fixed: the wrangler fallback only works on a database the app has not touched (the app adopts wrangler's record, not the other way round). README, ADR 0003 and `multi-host.md` now say so.
- WARN, fixed: the roadmap linked this file before it existed. This is it.

## Notes, accepted
- A database built with `drizzle-kit push` or `migrate` is not adopted; its first migration fails and `/api/` answers 503 until fixed by hand. Now documented in `multi-host.md`. Fail-closed, nothing corrupted.
- Migration `0003` has `PRAGMA foreign_keys` lines; whether they matter inside a hosted D1 batch is UNKNOWN until a real deploy (labelled in the roadmap). Worked on local D1 (VERIFIED by hand).
- A bad setting (`ConfigError`) still stops every page, as before; only a database failure gives the generic 503 and lets static pages through.
- The 10,000,000,000-byte seed cap is sourced to Cloudflare's R2 pricing page (read 2026-12-11); the reviewer could not re-check it offline.

## Checked and clean
Migration race (one atomic batch ending with the record; losers re-read and carry on; six-instance and two-racer tests); secret creation race (insert-if-empty then read back); secrets absent from the settings routes and logs; env values win and are never stored; 503 body is generic; failed start is retried; no hardcoded tuning numbers (cap, order and switch are the `storage` group); layer boundaries; partial R2 configuration fails at start; cleanup stays off without `R2_PUBLIC_URL`.

## Not covered
Hosted D1, real R2 uploads and public-bucket setup (UNKNOWN until a real deploy); the Node and Turso migration path (step 8).
