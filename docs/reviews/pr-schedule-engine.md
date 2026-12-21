# Review: PR 82, schedule engine and routes

Independent read-only review of head af376f1 (2026-12-21). Verdict then: **BLOCK** (one finding). The fixes below are in the PR; the re-check of the new head is recorded at the end.

| Finding | Status |
|---|---|
| B1: overlaps could be saved, because the check only looked `conflictCheckDays` forward from the edited show's first day | Fixed: each pair is compared from the latest of both first days and today. Tests for an old repeating show and a far-off one-off. VERIFIED |
| W1: "this and later" could bring ended dates back; "only this one" accepted a date the show never airs on | Fixed, with a test. VERIFIED |
| W2: docs said a skipped-over time starts at the first moment after the jump; the code moves it by the length of the jump | Words fixed. VERIFIED |
| W3: saving grows costly with many shows (the Workers free plan allows 10 ms of CPU per request) | Partly reduced: the new check converts time zones only for days near the other show's days. Not measured on Workers. UNKNOWN |
| W4: the minimum length could be set above the maximum | Fixed. VERIFIED |
| W5: a failed time zone read checked a save in the default zone | Fixed: the request fails. VERIFIED |

Noted, not changed: changing the station time zone does not re-check saved shows; finished one-off shows count toward `maxShows`; the audit entry for a new show has no target.

## Re-check

Re-check of 56feb31 (2026-12-21): PASS with warning W3.
