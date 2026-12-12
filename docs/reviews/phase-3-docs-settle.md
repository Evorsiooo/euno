# Review: Phase 3 docs settled (docs only)

Independent read-only review (fresh reviewer, no writer history) of the change that settles where the Phase 3 screen plan lives (`docs/ux-spec.md`), what the design showcase is, the token file paths, the scope (Public, Studio, Admin only), the iframe widget placement (Phase 4 step 3) and the stale `build:no-modules` and CORS lines.

- Nothing outside `.md` files changed. Requirements 1, 3 and 4: PASS.
- BLOCK, fixed: `docs/decisions/0003-...md` line 19 still said the cross-origin policy was "not built yet". It now says built in Phase 2 step 5.
- WARN, fixed: AGENTS.md "Pre-code IA" rule now names `docs/ux-spec.md`; a missing "and" in the roadmap Phase 3 list.
- WARN, left on purpose: `docs/reviews/pr-25-remove-ui-scaffold.md` is a dated record and keeps its old wording; ADR 0005 and `features.md` still use the short names `tokens.css` and `station.tokens.css`, which do not contradict the full paths.
