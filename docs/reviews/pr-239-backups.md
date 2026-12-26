# Review: backups and restore to a separate S3 storage

Independent read-only review, 2026-12-26. Verdict: **PASS with warnings**. It covers the change and how it works with the storage setup merged from `main`.

Checks run by the reviewer: typecheck, lint, `db:bundle:check`, unit tests (1902 passed, 1 skipped).

## Found and fixed

- A backup taken while the station was in use could not be restored.
- A retried restore, a copy error or dropping an old backup could lose files still needed.
- Automatic backups stopped after a restore.
- A dead song storage blocked every restore.
- Dismiss, Stop or reconnecting forgot that the station was incomplete.
- One request could run two steps, pass the request limit and call existing files missing.
- The check for a shared bucket could use a whole step, so no backup ran.
- Backups could be put in a song bucket.
- AI tools could change the backup settings (read in the code, not run).

## Remaining warnings

1. Restores are slow when lost files cannot be written back anywhere: each takes about `backups.attempts` steps.
2. A song storage that hangs rather than refuses can still stall a job.
3. Retries have no delay: with the page open, a short outage can use up all tries in seconds.
4. The shared-bucket check passes when a song storage cannot be asked.
5. A large file on slow storage can be left out: reading it uses the ordinary storage timeout. It is counted.
6. Storages a restore adds back are switched off, and storage keys sealed with another session secret must be typed again. The report says neither.
7. A step started by a visit can still be cut off by the host's time limit. It counts as a failed try.

## Accepted on purpose

A copy noted as made is not rechecked. On a new install, a backed-up account with the restoring admin's username is not brought in. Rows pointing at something missing from the backup are left out and counted.

## Not checked

Real Cloudflare, R2 or other S3 (request and CPU limits, signing, the wording of the limit error), large files, browser and workerd tests by the reviewer, libSQL or Turso, a real new-install restore. Stopping modules from calling the backup routes is a separate change.
