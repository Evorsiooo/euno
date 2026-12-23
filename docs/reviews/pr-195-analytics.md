# PR 195 review: analytics module (b060e08)

## Verdict: BLOCK (two small fixes)

## Blocking
1. **The Listeners page can use up the free database's daily reads.** The page re-reads the whole report every 60 s, and "Most at once" and the places table scan every stored row in the period. With listeners from 10 places around the clock, 30 days is 86,400 rows, so about 170,000 rows per refresh and the 5,000,000-a-day D1 limit in about half an hour of an open tab (7 days: about 2 hours). VERIFIED: row count and query plan in SQLite. INFERRED: D1 counts each scanned row. Fix: re-read only "Listening now" each minute; read the totals on load and on changing the period.
2. **The 60 s refresh is fixed in code** (`AGAIN_MS`, `ui/report.tsx`). Project rule: intervals are admin settings (module setting or screen timing).

## Notes (not blocking)
- Replays are not counted (the hook follows the station player only). INFERRED: nor is someone hearing only a DJ's voice with no music playing. Say so where the limits are described.
- Anyone can raise the figures: one address may send 60 signals per 5 minutes (admin setting). This comes with counting without ids.
- "30 days" silently shows less if `keepDays` is set lower.

## Fine
- Stores only a count per period and rough place; no id or address. The estimate for "Listening now" is sound.
- Signals are skipped when the database is near its write limit. Public route refuses unknown places and offsets; report needs `admin:danger`; off means "Not found".
- Modules reach each other only through `signals()`.
- Typecheck, lint, styles pass; unit 1600 passed, 1 skipped; analytics, player bar and 200% browser specs 88 passed. Merges cleanly; no banned names; author Evorsiooo. CI had only started.

## Looked at
The builder's Listeners screenshots at 1280 and 375, light and dark: nothing broken, same style as the other Admin pages.

## Fixes after this review
1. The totals are read on opening the page and on changing the period; only "Listening now" is read again, from its own small route.
2. How often it is read again is the module setting `refreshSeconds` (starting value 60 seconds).
The page and the docs now say that replays are not counted.

## Re-checks by the same independent reviewer
- At 22a9f15: **PASS**. Both blockers fixed. Note: if the first "Listening now" read fails, the figure stays "–" until a reload.
- At 999d03e (merge with main, and the Modules page browser test now expecting the shipped module): **PASS**, merge once both browser runs are green.
