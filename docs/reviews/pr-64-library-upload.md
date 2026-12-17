# Review: PR 64, Library upload routes (Phase 4 step 2, part B)

Independent read-only review of the diff against main. First verdict: **FAIL** on one blocker. After the fixes below: **PASS**.

VERIFIED: write-once keys by content hash, links bound to the reserved size, owner check on every reservation, bounded inputs, queries under 100 values, one atomic commit, generic error text, no outside names or session links.

Blocker, fixed:
1. After a refused file the bytes were deleted and the reservation dropped, but the upload link stayed valid, so the same link could write unchecked bytes again with nothing left to find them. Now a refused file keeps its bytes and its reservation until the reservation expires; the clean-up sweep removes them. The key is taken meanwhile, so the link cannot write again (new test).

Warnings, fixed:
- Deleting at once could also remove valid bytes that a second reservation for the same hash needed (same cause, same fix).
- The usage check counted files that cost nothing and used a fixed request count. It now counts only new files that get a link, and the request cost is the admin setting `library.requestsPerUpload` (tests for both).
- `start` could throw although it was documented not to; a failure now refuses the files as "unavailable".
- Dangling review link (this file).

Left open, recorded in the roadmap: the file-type check looks only at the first bytes (any MPEG frame header, any MP4 `ftyp`), so a file of another MP4 kind could pass as m4a; a wrong content hash is not caught; the usage cost per upload is a guess; two finishes for one hash at the same moment end in "retry" for one of them (the unique key protects the data; not tested as a true race); `stored_objects.ref_count` is written as 1 and not read (removal uses the track check). Tag and size ranges in the route schema (5,000 characters, 500 files) are outer guards; the real limits are settings.
