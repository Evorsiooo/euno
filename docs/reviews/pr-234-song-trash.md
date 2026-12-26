# Review: song trash (PR 234)

Independent read-only review, 2026-12-26. Verdict at `e6b1536`: **PASS**, no open blocker.

Run by the reviewer: unit tests (1890 passed, 1 skipped), typecheck, lint. Read: the whole diff, data loss across delete, restore, purge and upload, restore and purge races, every removal path, route permissions, D1 limits, the free plan's 50 outside requests, Trash screen states and paging.

Not checked: browser tests, workerd tests, style lint, a real D1, R2 or other host, the screen in a browser. Refusing module calls is a separate change.

The first pass failed: purging could delete the cover picture of a restored song. Fixed, with the other findings.

## Remaining warnings

1. Someone who may upload, modules included, can force up to one batch of trashed songs to be deleted by declaring files they never send, once a storage is nearly full (ADR 0002).
2. A `storage.bytes` usage limit lower than the storage's size cap never triggers room-making. Deliberate: it keeps songs.
3. With several storages, links already given out in the same request may be on another storage but still count towards what must be freed, so more songs than needed can go, within one batch.
4. Setting `trash.purgeBatch` well above 15 can pass 50 outside requests on Cloudflare's free plan. Failed audio deletes are retried; failed cover deletes leave orphan files.
