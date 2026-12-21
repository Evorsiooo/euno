# Review: Add tracks screen (PR 78)

Independent read-only review, 2026-12-17. First verdict: FAIL (3 blockers). All three are fixed in this PR and covered by tests.

## Fixed
- Blocker: the roadmap link pointed at a file name that did not exist.
- Blocker: Cancel during a request left an unhandled error and could leave a later file waiting. The queue now ignores errors after a cancel and shows real failures on the rows. A test covers it.
- Blocker: two files with identical bytes in one round got the same answer. Answers are now matched by position, so the second shows "This file was added twice in one go." A test covers it.
- Warnings fixed: failure words now depend on the reason (not supported, could not be read, too long, took too long); the stale comment about a setting that does not exist; tests for the request parser and its wrong-shape cases.

## Open (recorded, not blocking)
- Leaving the Library inside the app cancels uploads without asking (only closing or reloading the tab asks). Settle with the navigation step.
- Upload links last `library.uploadLinkSeconds`; a long round on a slow connection may find a link expired (UNKNOWN). Retry asks for a new one.
- ID3 tags that use the extended header, unsynchronisation or per-frame flags give empty tags (the file name becomes the title). No unsafe read.
- A tag cut to the limit can split a character made of two code units.
- Each file is read twice (hash and decode), up to the size limit.
- Upload speed reuses `prepare.parallelJobs`; there is no separate setting.
- Not tested: StrictMode double effect; ID3 v2.2 and UTF-16BE; broken MP4 sizes.
- Failure messages of single rows are not announced by screen readers, only the summary.

## Second round (reviewer warnings)
Fixed: start, finish and the byte upload now have time limits (admin settings, seeds 60 s) and a stall watchdog; the test mp3 has a stated origin (e2e/fixtures/README.md, generated, no third-party material); a test keeps the built-in fallback numbers equal to the admin seeds (batch fallback is now 50, the seed). Recorded as open in the roadmap: leave-anyway prompt, time estimate, folder drops, playlist import, memory per file, screen-reader announcement of single rows, bucket CORS (UNKNOWN).

## Third round
The request limit now uses the shared `requestLimit` (no `AbortSignal.any` or `timeout`), tested with those removed. The e2e upload test sends to a real local server that counts the bytes: the full file arrives in Chromium and WebKit (WebKit's earlier 0 bytes was a test-tool limit of the route mock, not a real problem).
