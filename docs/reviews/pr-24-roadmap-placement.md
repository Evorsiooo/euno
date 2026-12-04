# Review of PR 24: roadmap placement fixes

Docs-only PR. Reviewer: one fresh read-only reviewer, claims checked against the code.

## Round 1: FAIL (3 BLOCK, 2 WARN), all fixed
- BLOCK, fixed: three stale "step 9" references (exit gate, `AGENTS.md`, step 11 text) now say step 11.
- WARN, fixed: `set_deck_rate` already exists in the code; step 10 now names only `ramp_deck_rate` as new.
- WARN, fixed: double parenthesis in the Phase 5 `modules/mcp` line.
- Left (NOTE): the "Host Tests & Deploy Buttons" section is a new heading between Phases 5 and 6, for the owner's eye. Terms such as ATH and e2e are explained elsewhere in the docs.
- VERIFIED by the reviewer: Phase 1 and Phase 3 untouched; added Phase 4 items are already in `docs/features.md`; no doc still puts the Docker or Fly test in step 8; open questions numbered 1 to 5 with no stale reference; dependency order holds in Phases 2, 4 and 5.
- INFERRED, not confirmed: the `afkGuard.ts` double-flag description and the tier flag rename target.
