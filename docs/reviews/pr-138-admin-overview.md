# PR 138: Admin Overview lists (On air, Coming up, Recently played)

Head 3cacd71. Independent read-only review, 2026-12-22.

**Verdict: PASS.** Merge once CI is green; it was still running when this was written.

## Fixed
"On air" now refreshes at the admin's Home interval and slows down off air the same way Home does.

## Fine (VERIFIED)
- Layout matches the reference daily page (looked at on fc1ed38: 320, 390 dark, 768, 1024, 1280).
- Long names wrap or cut cleanly; one failed list shows its own message.
- On this head: typecheck and lint clean, setup browser tests 13 passed, merges cleanly. Unit tests 1368 passed on the earlier head. No session links or reference-site name.

The "needs attention" list is still missing and rightly stays open in the roadmap. Not tried on a real phone or Safari (UNKNOWN).
