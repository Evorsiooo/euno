# PR 235: storage on the website, plans by host, settings presets

Reviewed 2026-12-26 by a session that did not write the change. First verdict on `a245bc0`: changes needed. Verdict on `025fd66`: PASS. Read against the code with targeted tests; browser tests and a real bucket were not run by the reviewer.

Found and fixed:

- Picking a ready-made choice reset other folded settings (the storage one switched the server's disk back on).
- Partial old storage values on the host were dropped without a log line.
- The one-time copy of those values could be left half done.
- A storage's public address could no longer be changed.
- A Node server with a read-only disk and a bucket could fail to start.
- A bulk delete could leave picture files in storage on Cloudflare's free plan.

Left as they are:

- A group with ready-made choices has no button that resets every field.
- After a bulk delete, unused covers beyond 20 wait for the next picture change.
- A read-only volume that already has the storage folders keeps the disk on, and uploads to it fail (not tried).
- Deleting replays with `replays.deletesPerRequest` set high, and the lazy clean-up's seed batch sizes, can exceed the free plan's requests per request; what is not deleted is tried again.
