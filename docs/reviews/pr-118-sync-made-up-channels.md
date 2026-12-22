# PR 118 review: made-up channel ids on the public studio sync

Head `8f8d7dd2367d21be3014657d4787a3aa4aa68f1b`. Independent, read-only.

## Verdict: PASS

The roadmap box "Public studio sync has a limit against made-up channel ids" **can be ticked**, once CI E2E (still running) passes. What it limits is database reads. There is still no limit on the number of requests, and the roadmap text says so.

## Checked (VERIFIED, run at this head)

- `tsc`, `eslint`, `db:bundle:check` clean. Unit tests: 1310 passed, 1 skipped. No migration.
- Through the Cloudflare host on a real SQLite database, counting statements: the first made-up id costs one read (the list of channels with a show), the next two cost none, the station's own channel costs its usual one. Settings add no reads.
- The service lives as long as the host instance, so the list is kept between requests.
- Merges cleanly with `main`. CI: typecheck, unit tests, build pass.
- No outside names or session links in the change.

## Small points (read in code; none blocks)

- Requests arriving together just after the list expires each read it once. Keeping the pending read, not only its result, would make "once per idle poll" exact.
- On another server instance, a new extra channel's first show is unseen for up to one idle poll, by the sync and by the voice "is a show on" check. The poll is 60 s by default and can be set up to 3600 s. Only the station's channel exists in the app today.
- Each instance reads one row per channel with a saved show, per idle poll, when asked about another channel.
