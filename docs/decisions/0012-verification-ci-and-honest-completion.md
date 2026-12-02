# 0012. Verification Process: Real CI, Stored Reviews & Honest Completion

- **Status:** Accepted
- **Date:** 2026-12-02

## Context

Phases 0 to 2 were marked "Complete" in the roadmap and README. The independent audits (`audit-core.md`, `audit-platform.md`, `audit-docs.md`, project files, 2026-12-02) question that mark. Some of what they report:
- The repository has **no CI**: there is no `.github/` directory, so no check runs on push or pull request.
- Adapters exist that no route uses, counters nobody increments, and a voice adapter tested only against a mock of an API that does not exist.
- ADR 0003 lists free-tier figures with no cited sources, and a code comment calls them "verified" by citing that ADR.
- The adversarial review brief for Phase 2 pointed the reviewer at a short list of items rather than the full exit gate.

## Decision

1. **Every phase needs real CI.** The checks in `AGENTS.md` (typecheck, lint, styles, tests, mutation, build, no-modules build, deploy dry-run, e2e) run in CI, and a phase exit gate includes a passing CI run. CI does not exist today.
2. **Independent adversarial review records are stored in the repository**, not only in chat or project files. The location is not yet chosen (see [`docs/open-questions.md`](../open-questions.md)).
3. **No "Phase N complete" claim until verified**: all exit-gate checks run after the final edit and observed passing, plus a stored review. "Complete" in docs or README means that and nothing less.
4. **Docs do not state unverified numbers.** Quotas, limits and prices appear only with a source and a `VERIFIED` / `INFERRED` / `UNKNOWN` label, or not at all. Adapters, counters or routes that exist but are not wired are described as "not wired".
5. **Decisions land in docs immediately** (already required by `AGENTS.md`). A decision made in chat is not accepted until it is written to `docs/decisions/` or `docs/roadmap.md`.

## Alternatives & Tradeoffs

- **Local-only verification (rejected):** The audits show it let gaps through.
- **Self-review only (rejected):** `AGENTS.md` already requires isolated review; this decision adds that its record is kept in the repo.

## Consequences & Verification

- **Phase 2 is not complete: it is in remediation** (decided 2026-12-02). Roadmap and README say so, with the unmet exit gates listed. Phases 0 and 1 keep their marks, but note that no CI ever verified them.
- ADR 0003's free-tier figures lack sources. They are not changed here, and must be re-verified or removed (decision 4).
- The first CI workflow is its own change and must itself be verified by a real run.
