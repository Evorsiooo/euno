# Review: PR 70, Prepare analysis, settings and worker pool (Phase 4 step 2)

Independent read-only review of the diff against main. First verdict: **FAIL** on two blockers. After the fixes below: **PASS**.

VERIFIED: K-weighting, 400 ms blocks, gates and the -0.691 offset are right; by hand, ffmpeg's `ebur128` read -14.4 LUFS where the code reads -14.402; no double settle in the pool, the worker is always stopped, the timer is cleared; errors are generic codes; no outside names or session links.

Blockers, fixed:
1. The roadmap linked the wrong review number. Now pr-70, and this file exists.
2. The ffmpeg comparison test never asserted anything: ffmpeg prints its summary on stderr and the test read stdout. It now reads stderr and fails when no figure is found (it still skips when ffmpeg is not installed).

Warnings, fixed: the pool left one abort listener behind per track (now removed when the job starts); the unfinished upload queue could leave rows stuck at "preparing" after Cancel (now skipped once cancelled); the length cap and parallel jobs had very high tops (now 1 hour and 8); the roadmap said "all numbers are settings" (now lists what is fixed) and calls the true peak approximate; a leftover no-op in a test name.

Left open, recorded in the roadmap: the track length cap is checked after decoding (the browser cannot decode in pieces); a decode that is cancelled keeps running and holds memory until it ends; a worker `messageerror` waits for the time limit; the true peak filter is short; more than two channels measure only the first two (UNKNOWN); nothing proves yet that Vite bundles the worker or that decoding works in WebKit (the Add tracks screen's browser test will). Unrelated formatting changes in `groups.ts` came from the formatter.
