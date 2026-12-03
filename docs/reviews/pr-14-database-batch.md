# Review of PR 14: Database batch-only contract

**Outcome:** the first review said FAIL (2 blocking findings). Both were fixed in the same PR, along with the warnings that could be fixed cheaply. A second review of the fixes was not run.

Reviewer: independent, read-only; nothing was edited by it.
Scope: `platform/contracts/database.ts`, `platform/adapters/cloudflare/D1Database.ts`, `platform/adapters/local/LocalDatabase.ts`, `tests/platform/databaseBatch.test.ts`, doc edits.
Labels: VERIFIED = read in code or reproduced. INFERRED = follows from the code. UNKNOWN = cannot be decided from the repo.

Checks run by the reviewer: typecheck, lint, `vitest run tests/platform` all passed.

## Findings

### BLOCK 1. AGENTS.md still described transactions and chunked batches (VERIFIED). Fixed.
AGENTS.md said related writes use atomic transactions and bulk work uses chunked batch mutations. Both lines now describe one `Database.batch()` with at most `maxBatchSize` statements, split by the caller.

### BLOCK 2. The test for plain writes inside a transaction proved nothing (VERIFIED by mutation). Fixed.
With the queue removed from `execute()`, the old test still passed. It now starts the transaction, waits until it has written, then issues the plain write. With the same mutation it fails; with the real code it passes (checked after the fix).

### WARN 1. A `transaction()` callback that calls the outer database instead of `tx` hangs (VERIFIED). Documented, not guarded.
The method is local only, is not in the contract, and no production code calls it. The doc comment now says to use `tx` inside the callback. No guard or test was added.

### WARN 2. `close()` with queued or running work is untested and uneven (VERIFIED). Documented only.
Queued calls reject as closed; a transaction already running fails with the raw SQLite message. The doc comment says not to close while a transaction runs.

### WARN 3. The D1 tests use a stand-in, so real D1 atomicity is not exercised (VERIFIED). Partly fixed.
The "none applied" test proves the stand-in rolls back, not D1. The D1 tests show the adapter makes one `batch()` call, rejects over the cap before any D1 call (now asserted), and reads `changes` correctly. D1's own atomicity rests on its documented behaviour (multi-host.md). A test against real D1 or Miniflare does not exist: UNKNOWN until one is added.

### WARN 4. Local has no batch cap by default, D1 defaults to 100 (INFERRED). Open.
Code that passes locally with a large batch can fail on D1. Both caps come from options, not hardcoded to a plan. The composition root (not written yet) must pass a cap from config to both adapters.

### Checked and clean
- No production code calls the removed `transaction()` or relies on splitting. `CloudflareCleanup` uses `query` and `execute` only.
- ADR 0003, roadmap, features, architecture, CONTRIBUTING and multi-host are consistent with the new contract.
- `DatabaseBatchLimitError` text has counts only. How routes map it to responses is UNKNOWN (no such route yet).
