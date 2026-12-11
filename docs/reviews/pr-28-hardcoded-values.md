# Review: PR 28, admin-configurable values (Phase 2 step 11)

Independent read-only review of the first push (3467bc9). Verdict: **PASS with WARN, no BLOCK**. Checks the reviewer ran: typecheck, lint, 50 test files (421 tests), all clean.

## Findings and what was done

| Finding | Label | Result |
|---|---|---|
| W1: `multi-host.md` still said voice order and auto-switch were fixed in code | VERIFIED | Fixed in place. |
| W2: roadmap did not say which groups have no live reader yet | VERIFIED | One honest paragraph added to roadmap step 11. |
| W3: a request limit of 1 per day could lock out the admin or DJs | VERIFIED | Floor of 5 requests; test added. |
| W4: password rounds could be saved as 1; lowering the accepted maximum locks out stored hashes | VERIFIED | Floor of 10,000 rounds, test added; the lock-out from lowering the maximum is documented on the field and in the roadmap. |
| W5: sign-in waited on a settings read with no timeout | VERIFIED | `server.settingsReadTimeoutMs` (seed 3,000); a hung read falls back to the last values; test added. |
| N1: a few seeds remain in core | VERIFIED | Listed in the roadmap. |
| N5/N8: missing tests (failed save, hung read, lock-outs) | VERIFIED | Tests added for all three. |

Everything else held up: authorization (401 and 403 for every group on GET and PUT), no public leak of admin groups, generic error text, backward-compatible signatures, layering.

## Re-review of the fixes (5da65c2)

Independent read-only re-review: **PASS with WARN, no BLOCK**. Typecheck, lint and 424 tests clean. W1, W4 and W5 fixed. Remaining notes, handled as follows:

- W3 is only partly fixed: a floor of 5 does not stop 5 requests per day. The roadmap now says so plainly.
- The roadmap pointed the Turnstile and storage timeouts to step 8, which does not build those adapters. Reworded: no step names this yet.
- Not covered by a test: a late result after a settings read timeout, a route-level PUT whose write fails, and lowering the accepted rounds below stored hashes. Open, low risk.

## Mutation test

`StrykerJS` on the final code: score **89.11%** (break threshold 70, so it passes). 4,806 mutants tested, 21 minutes. VERIFIED (run 2026-12-11).
