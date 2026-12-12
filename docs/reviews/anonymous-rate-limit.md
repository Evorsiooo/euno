# Review: anonymous rate limit (Phase 2, step 5)

Independent read-only review of the change, run by a fresh reviewer with no writer history. Verdict after fixes: **PASS**.

## What was reviewed

Route limits come from one place (the admin `rateLimits` group defaults, via `worker/routes/rateLimitSeed.ts`); the visitor-key salt falls back to one derived from `SESSION_SECRET`; the three public read routes stay without a coordinator limit by decision; new tests in `tests/worker/anonymousRateLimit.test.ts`; docs edited in place.

## Checked (VERIFIED by the reviewer)

- No route holds its own numbers; all 19 scopes are used. Every old inline number equals the group default, so no behaviour changed.
- The raw address is never stored or logged; the key is a truncated hash. The derived salt cannot be recovered from the key (secret is at least 32 characters, prefix keeps it apart from other uses).
- Limit errors are generic ("Too many requests").
- Unit and route tests pass; lint clean.

## Findings and what was done

- WARN: the ADR said the read routes "do no database work", but `/api/health` reads the settings store. Fixed: wording now says so and marks the cost UNKNOWN until a real run.
- WARN: claim about host request quotas had no label. Fixed: labelled INFERRED.
- WARN: docs said secrets "are generated and stored" while that was still planned. Resolved differently after rebase: main now generates and stores them (step 6), so the salt order is explicit salt, then the stored one, then the derived fallback; ADR 0004 says so.
- NOTE: no test for salt precedence. Fixed: three tests (explicit salt wins, same secret same key, neither means per instance).
- NOTE, left as is: the derived salt is a plain hash, not an HMAC (fine at this secret length); rotating `SESSION_SECRET` resets visitor counters; the test of "cache or limit" checks policy modes, not emitted headers (header output is covered by the settings and health tests).
