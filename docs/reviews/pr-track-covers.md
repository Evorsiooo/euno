# Review: PR 99, track covers

Head `455c188`. 2026-12-22.

## Verdict: BLOCK (one fix)

## Must fix
**B1. Deleting many tracks goes over the free plan's database limit.**
`worker/library.ts` removes covers one track at a time. Each costs 2 database queries (detach, then a search for unused pictures), even for a track with no cover. 50 tracks (the default most at once) is over 100 queries. Workers Free allows 50 per request ([D1 limits](https://developers.cloudflare.com/d1/platform/limits/); a batch counts as one). The count is VERIFIED from the code, the limit from the docs; not run on Cloudflare.
Effect: from about 20 tracks, covers stay behind and the audit log entry for the delete is lost, with no error shown (INFERRED).
Fix: detach all ids in one statement (or one batch), then sweep once. Add a test that counts queries.

## Warnings
- **W1.** Sending covers has no timeout and cannot be cancelled. A stuck request holds up every later file in the queue. VERIFIED (read).
- **W2.** While covers are still being sent, every file already shows "done", so closing the tab loses the remaining covers silently. There is no way to add them later. INFERRED.
- **W3.** A cover is two requests. With small or repeated pictures a big import can pass 240 a minute; the refused covers are dropped with no retry. INFERRED.
- **W4.** mp3 tags with an extended header or per-frame flags will give no cover. INFERRED.

## Checked and fine
- Cover reader: bounds are checked and every loop moves forward. 40,000 random inputs: no crash or hang (shallow test). VERIFIED.
- The picture is redrawn in the browser, so hidden data is dropped, and the server checks its type. Only admins can set covers. VERIFIED (read).
- Retry after a failed attach now works (the 412 case from the picture review). VERIFIED (read).
- Timeline: hidden jingles get no cover; a failed cover read never stops the music. VERIFIED (read).
- Typecheck and ESLint pass. Unit tests: 1200 passed, 1 skipped. No merge conflict with main. CI: browser tests still running.

## Roadmap
- "The timeline read sends cover pictures": tick is fine.
- "Cover art is extracted..." stays open (picture still inside the audio file).

## After the review

B1 fixed: covers are detached in one database round trip, then swept once (test: `tests/worker/pictureRemoval.test.ts`). W1 fixed: each cover has the request time limit and stops with the upload. W2 to W4 stay as written.
