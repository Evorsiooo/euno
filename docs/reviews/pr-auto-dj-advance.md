# Review: PR 86, Auto-DJ advance

Independent read-only review of head d590976 (2026-12-21). Verdict then: **BLOCK** (two findings). The fixes are in the PR; the re-check is recorded at the end.

| Finding | Status |
|---|---|
| B1: a show's sequential playlist played shuffled | Fixed: it stays sequential during the show. Test. VERIFIED |
| B2: with only station-ID or "every X" playlists, only those played | Fixed: the library is the rotation when no general, sequential or fallback playlist has tracks. Test. VERIFIED |
| W1: a refill could pass D1 free's 50 queries per request | Fixed: sequential playlists are read 30 to a query. Test. VERIFIED count |
| W3: a failed refill failed the timeline | Fixed: the stored timeline is answered. Test. VERIFIED |
| W2, W4: refills read a lot of rows; several requests can compute the same refill | Open, noted in architecture. INFERRED cost |
| W5: "never over a live show's row" is a read then a write | Open: to make the write conditional when the studio is built |
| W6: refill CPU on Workers | UNKNOWN until measured there |

Choice made after the review by the coordinating session, not by the owner (2026-12-21): station IDs and other "every X" playlists keep playing during a show that has its own playlist.

## Re-check

Re-check of ccb28b5 (2026-12-21): PASS with warnings W2, W4, W5, W6. B1, B2, W1 and W3 are fixed. W2 also: the in-order read now reads every track of each sequential playlist.
