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

A second independent re-review of the fixes is recorded below once done.
