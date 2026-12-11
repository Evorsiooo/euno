# Review: Phase 2 step 8, Node host, libSQL, S3 storage, Dockerfile (PR 39)

Independent read-only reviewer (fresh agent, given only the spec, the roadmap text and the repository). Result: **PASS**, no BLOCK findings, 7 WARNs.

Checked by the reviewer: typecheck and lint clean; the 7 test files of this change passed (56 tests; the Turso test is skipped by design). Batch atomicity in `@libsql/client` read in its source (BEGIN IMMEDIATE, rollback on error). The `intMode` default is `number`, so integers beyond 2^53 would throw on read (no such column exists). The Node entry imports no Cloudflare-only code. The timeouts are read on every request. Visitor-address overwrite works.

| # | WARN | What was done |
|---|---|---|
| 1 | `rowsWritten` is 0 for statements that return rows (`RETURNING`) | Documented in the adapter and the roadmap; callers count returned rows. |
| 2 | "Bundle answered `/api/health`" had no test | Reworded as a one-off manual run; `server.ts` has no test (stays open). |
| 3 | Weak shutdown | Forced exit after 8 s, flush errors caught, exit code 1 on a failed flush. |
| 4 | `x-forwarded-for` first value can be forged | Warning added to multi-host.md. |
| 5 | Wrong Dockerfile comment, unused `COPY drizzle`, bind-mount ownership | Fixed; ownership note added to multi-host.md. |
| 6 | Stale `DB_MAX_BATCH_SIZE` text | Fixed in place. |
| 7 | Timeout test sets one value; BLOB parameters untested | Open, no BLOB column exists today. |

Still UNKNOWN: Turso over HTTP, a real S3 provider, the Docker build and the musl native package in a real image.

## After the review
Main moved while this was open (self-migrating schema, generated secrets, R2 storage, the `storage` admin group). The branch was merged with main afterwards: the Node host now runs the shared start-up (`prepareConfig`) and its S3 target uses the shared used-bytes count and the admin `storage` group instead of its own, so `S3_SOFT_CAP_BYTES` was removed (the cap is an admin setting). The reviewer saw the earlier version; the merge changed no reviewed behaviour beyond that. All tests and the mutation run were repeated on the merged branch (see the PR).
