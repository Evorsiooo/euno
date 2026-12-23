# Phase 5 review: upload service and AzuraCast migration (PRs 206, 208)

Done 2026-12-23 by a thread that built neither. Verdict: PASS with the two gaps below fixed.

## How it was checked

The Node build ran with a local database, a small S3 stand-in and a stand-in AzuraCast, driven with Chromium and with a script acting as an upload program.

- Moving: 4 songs with their tags, cue points and lyrics, 4 playlists (times, order, jingles, "once per" rules), a DJ account, a weekly show and the time zone came over. What could not was listed. A second run added nothing. Stop, a wrong key, a wrong station name and an unreachable address each behaved.
- Upload service: limits, start, the upload itself, finish, a new playlist and the same file again (answered `exists`) all worked with a key; without a key it refuses; switched off it answers "Not found". Additions appear in the Audit log under the key's name.
- Both screens at 375 px (dark) and 1280 px (light): no sideways scroll.

## Found and fixed

1. With the module switched off the Modules page still offered "Start moving", and it would have run, because moving uses the Library's own routes. It now says to turn Import on first.
2. Nothing told the author of an upload program what to send. INTEGRATING.md now does.

## Not checked

A real AzuraCast station, a real S3 or R2 bucket and a real host. These stay in the Host tests list. Moving from a backup file is not built and keeps its own unticked box.
