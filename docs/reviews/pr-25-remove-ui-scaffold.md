# PR 25: remove the UI scaffold, UI starts in Phase 3

**Verdict: PASS** (independent read-only review, no BLOCK, 3 WARN). CI is tracked on the PR.

## Checked (VERIFIED)
- Typecheck, lint and all unit tests pass. The build, no-modules build and deploy dry-run were run by the author, not the reviewer.
- No React, Tailwind or React lint plugin remains in `package.json` or the lockfile, and no code imports React (one lint fixture string aside).
- The `app/` lint boundaries, the style lint and the firewall test stay, so Phase 3 starts with its guardrails on. The firewall test lints the old `app/` paths as if they existed.
- The Phase 2 browser tests only need `/` to load; the blank `index.html` is enough. Nothing in CI, scripts or `wrangler.jsonc` points at removed files.
- README, AGENTS.md, CONTRIBUTING.md, `docs/architecture.md`, ADR 0003 and the roadmap agree that the UI starts in Phase 3. No leaky user-facing text.

## Findings
1. WARN, `tsconfig.json`: the `jsx` option and the `app/**`, `modules/**/*.tsx` globs match nothing now. Kept on purpose: the firewall test needs them and Phase 3 needs them again. INFERRED harmless.
2. WARN, `docs/roadmap.md` Phase 3: "decide whether `build:no-modules` stays" is a question, not new scope. It is raised for you to decide.
3. WARN, AGENTS.md: `app/` is still described as a layer; it is marked "Phase 3, not built yet". The shipped site is a blank page until Phase 3.

## Fixed
Nothing needed. No BLOCK.
