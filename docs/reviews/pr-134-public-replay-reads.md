# PR 134: public reads for Replays

Head cbdddb1e66ed921ac0895aba2fb16e43ad295998. Independent read-only review, 2026-12-22. Server only.

**Verdict: PASS with warnings.** Merge once CI is green; lint and both E2E runs were still going when this was written.

## Checked (VERIFIED with a throwaway test)
- Unpublished, still running and other-channel shows answer "not found" and are not listed. No account id in the answers; track file names come from the file's hash.
- One show with 500 tracks takes 10 database queries, the list 1 (free plan limit 50).
- Only `channelId`, `before` and `id` are part of the cache key, so added parameters cannot skip the cache. Bad values are refused.
- Typecheck, lint, database bundle check clean. Unit tests 1354 passed, 1 skipped. Merges cleanly. No session links or reference-site name.

## Warnings
1. The answer carries the titles of jingle tracks. The playlist switch says "Do not show these tracks in Now playing or History"; the next PR must not show them, or better, send them without title and artist.
2. Unpublishing stops the listing once the cache runs out, but anyone who already has a file address can still open the file (from reading the code).
3. `before` and `id` accept any value, so someone can force database reads on every request, as they can by simply calling other routes.
4. The last commit on the branch is authored "Claude". Squash-merge with the owner's login as author.
