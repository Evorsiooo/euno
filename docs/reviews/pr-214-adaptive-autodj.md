# PR 214 (head 2696445): Smarter Auto-DJ

**BLOCK: a fill can run out of database queries on the free plan.**

VERIFIED: busyness() makes one query per past day, plus one (modules/adaptive-autodj/server/busyness.ts). In a test of one /api/now-playing that fills the running order, with only the three modules involved on:
- 7 days (the starting value): 32 queries, 8 of them for this.
- 28 days (the most the setting allows): 53 queries, 29 for this.
Cloudflare's free plan allows 50 D1 queries per request (developers.cloudflare.com/d1/platform/limits, read 2026-12-23). INFERRED: past that the later queries fail, including saving the running order; with more modules on, the limit is reached at fewer days.

Fix: one query, whatever the setting (for example sum the rows of the period where (start_ms - from) % one day < one hour, in SQL), and a test that the count does not grow with the days.

Rest is fine (by reading): weights leave jingles and sequential order alone, votes count at most double and never silence a song, scores are one query, settings are admin settings with plain labels. Typecheck, lint, 1713 unit tests passed at d83cc05; the later head only merges main (roadmap conflict) with no change to this module or worker code of this PR.

## Re-check at f95341f
**PASS once CI is green.** The busy-hour figure is now one query for any number of days, with the same time windows as before, and a test counts the reads. Typecheck, lint and 1714 unit tests pass here.

## Merge head cfd33f7
**PASS once CI is green.** Both sides kept (module lists, one import line); typecheck and 1730 unit tests pass here.
