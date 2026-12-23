# Review: core, server and hosting gaps (PR 229)

Independent, read-only reviewers, 2026-12-23. **Verdict: PASS** after the fixes below.

## Boxes verified

- Mutation run judged by exit status.
- CI runs typecheck, lint, tests, build and browser tests with the modules removed.
- Listener bundles hold no Admin or Studio code.
- `/api/health` stored answer cannot be missed by channel id.
- The song-request "open" read has a limit.
- A song taken off the air can be put back with Legal off.
- `storage.bytes` and `voice.egress_bytes` are counted on both hosts.
- Output clock mapping is wired; the five clock settings work.
- A track with no lead-in starts from decoded audio on the devices that allow it (full and visual-trim tiers, normal speed, browser able to decode); otherwise, or if the fetch or decode fails or is late, it starts by timer as before.
- Node host: local-disk storage, shared answer cache, several instances refused on SQLite or local disk.

## Found and fixed

- The bundle check could be fooled by new ways of loading a staff screen. The staff screens now sit behind one import.
- One upload link sent many times at once could fill the disk; a failed upload left a file behind.
- Several instances were allowed while old files remained on local disk.
- A clock held through a sleep could stay wrong when every later reply was slow.
- Four player tests failed after two changes were joined.

## Left as known limits

- The bundle check treats `app/features`, `app/widgets` and staff module screens as staff code, not helpers elsewhere.
- The output delay is read when a song starts, moves or changes, so the first song may be corrected once.
- A storage "Warn at" value also stops uploads when protection is on ([multi-host](../architecture/multi-host.md)).
- Once S3 storage is set, older files on local disk are not in `storage.bytes`.
- Exact start fetches up to 256 KB more per no-lead-in track per listener. An existing bucket may need `range` added to its CORS rule.
- Nothing was tried on real devices, accounts or a real container.
