# PR 135: listener voice fixes

Head cb992885d4bb1597db7c3ee68e1e152b1b05ef35. Independent read-only review, 2026-12-22. No visual change.

**Verdict: PASS with warnings.** Merge once both E2E runs are green; they were still running when this was written.

## Checked
- Typecheck, lint, database bundle check clean. Unit tests 1356 passed, 1 skipped. Player bar and embed browser tests (Chromium) 38 passed. Merges cleanly. No session links or reference-site name. Author is the owner.
- Warnings 1 to 3 from 805fced are fixed: a short pass is never renewed sooner than 30 seconds at the shipped settings; the tab switch wait is now the 60 second re-check; tests cover leaving the RealtimeKit room first and stop then start.

## Warnings
1. If an admin sets the re-check wait to more than twice the pass lifetime (for example over 20 minutes with the 10 minute pass), a pass is renewed after it has run out. From reading the code; still better than before this PR.
2. The heartbeat limit is exactly one listener's pace (5 per 5 minutes). INFERRED: listeners sharing one address get refusals, and each refusal also asks for a new join.
3. A live connection keeps its old token after a renewal (UNKNOWN until a real account). Keep that in the list of real-account checks.
