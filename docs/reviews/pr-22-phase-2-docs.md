# Review of PR 22: record remaining Phase 2 work in the docs

Docs-only PR. Reviewer: one fresh, read-only reviewer with no writer history, checking each claim against the repository.

## Round 1: FAIL (2 BLOCK, 4 WARN), all addressed
- BLOCK, fixed: open question 10 said mutation testing covers only `core/` and `defineRoute.ts`. `stryker.config.mjs` also covers permissions, `SqlUserStore` and usage files (VERIFIED). Question narrowed to the coordinator SQL and cleanup claim; the `AGENTS.md` line corrected.
- BLOCK, fixed: the PR had added a real-WebKit playback gate to Phase 3 and called tempo matching "not Phase 2" as settled. Both are now recommendations in open questions 7 and 8, not roadmap decisions.
- WARN, fixed: the `architecture.md` caching sentence was too broad and added an unsourced rule. Now says only what is VERIFIED (no edge-cache code; cache headers are set on cacheable reads).
- WARN, accepted: ADR 0001 and 0004 wording edits are factual corrections to match `LICENSE` and the code (no CLA exists; no edge cache is built). `AGENTS.md` still lists edge caching as a general stampede method, which is a rule for future code, not a claim about what exists.
- WARN, fixed: step 9 now names the audit files (they live in the project's shared files, not in the repo).
- WARN, fixed: Phase 4 step 1 is labelled as a split of a task named in two places, not a new decision.

## Round 2: PASS (0 BLOCK, 0 WARN)
- Round 1 fixes checked against `stryker.config.mjs`, `LICENSE`, `playwright.config.ts`, `git log` and the code. Nit: record this round, done here.
