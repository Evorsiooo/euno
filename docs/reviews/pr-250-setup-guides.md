# Review: setup guide, in-app guides, update notice (PR 250)

- **Reviewer:** independent and read-only. It read the diff, code and docs and checked some outside claims against official pages. It ran no tests and no Docker.
- **Author's own runs (2026-12-27, one machine):** compose started with a `.env` file, the first admin was created over HTTPS, the lost-admin command and the backup command worked. Typecheck, lint, style lint and unit tests passed. All 1,061 Chromium browser tests passed (34 failed only because a local test settings file was removed mid-run, and passed when run again). WebKit is left to CI.

## Verdict: PASS

Two earlier passes said FAIL. The last one said PASS once one change was made to the restore command; it is made (`docs/setup.md` now checks the backup file before deleting anything). The reviewer did not read the file again after that change.

A fourth, short pass checked the merge of `main` (PR 249) and said PASS; its small doc findings were then applied.

## Found and fixed
| Finding | Label | Fix |
|---|---|---|
| The domain was forgotten on the next `docker compose up` | VERIFIED | A `.env` file; compose refuses to start without `DOMAIN` |
| No update steps for a compose install | VERIFIED | Steps in `setup.md`; `sync-your-repo.md` sends compose owners there |
| `BOT_CHECK=off` never reached the app under compose | VERIFIED | `env_file` |
| The guide named a button that does not exist ("Play" in Library) | VERIFIED | "Preview", and other button and field names corrected |
| The printed setup code broke the "no secrets in logs" rule as written | VERIFIED | The one exception is written in `AGENTS.md` and ADR 0004 |
| Restore deleted the data before checking the backup | VERIFIED | The file is read first |
| Smaller gaps: which log line, R2 address steps, lost admin, backup, `sudo`, router, Compose version, DJs and looks, focus after closing the guide, sheet over the side menu | VERIFIED / INFERRED | Added or changed |

## Still open (none blocking)
- **UNKNOWN:** updating a Cloudflare install from Admin (merged in PR 249) has not been tried on a real station.
- **INFERRED:** on desktop, Tab reaches the Add storage form before the guide shown to its left.
- **UNKNOWN:** the deploy button, a public server with a real domain, real outside accounts and the restore command have not been tried.

## Roadmap ticks
- **20** (the update notice says what the release is): done, VERIFIED.
- **21** (simpler setup, from the README to the last setting): done, VERIFIED apart from the untried parts above.
- **32** (guides that never cover or push the fields): done, VERIFIED in code; layout in a browser is covered by the author's browser tests.
