# Review: PR 99, track covers

Head `7415263`. 2026-12-22.

## Verdict: PASS with warnings

Merge once CI is green (it was still running).

## Fixed
- **B1:** covers are detached in one database round trip and swept once, so a bulk delete stays well under 50 queries. VERIFIED (read, new test). Not run on Cloudflare.
- **W1:** each cover has the request time limit and stops when the upload is cancelled. VERIFIED (read).

## Warnings left
- **W2.** While covers are still being sent, every file already shows "done", so closing the tab loses the remaining covers silently. INFERRED.
- **W3.** A cover is two requests. A big import can pass 240 a minute; refused covers are dropped with no retry. INFERRED.
- **W4.** mp3 tags with an extended header or per-frame flags will give no cover. INFERRED.

## Checks
- Typecheck and ESLint pass. Unit tests: 1201 passed, 1 skipped. CI: still running.

## Roadmap
- "The timeline read sends cover pictures": tick is fine.
- "Cover art is extracted..." stays open.

## First review (455c188): BLOCK
Deleting 50 tracks used over 100 database queries; Workers Free allows 50.
