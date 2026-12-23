# Review: PR 175 (light-dark rewrite, contributor agreement check), head f4dd987

**Verdict: PASS (merge once CI E2E is green).**

VERIFIED: merges cleanly with main; tsc, eslint, database bundle clean; vitest 1524 passed, 1 skipped; unit, lint, build CI green; author Evorsiooo; no banned names or links.

Workflow (read in full, not run against GitHub): checks out only `scripts/` of the base repository, never the pull request's code; no event text goes into a shell; only the comment's own author can accept (exact sentence); every commit author and the opener must accept; acceptances are tied to the CLA.md version; action pins equal those in ci.yml. No way found for an outsider to get a pass without accepting.

Build: no `light-dark()` left in the built CSS; 33 colour and shadow variables give identical computed values before and after, in Chromium, for all six system/forced theme combinations. Only `<html>` changes the colour scheme, so the rewrite is safe here. Not tried on a real old browser. No screenshots: computed values are equal.

Notes:
- The check blocks nothing unless "Contributor agreement" is a required status in the branch rules. That is the owner's setting; CONTRIBUTING says a maintainer does not merge while it fails.
- The asking comment is posted once; a person who joins the pull request later is not named in a new one.
- Co-author trailers are not checked.

Roadmap: `light-dark()` box may be ticked (keep "not tried on a real old browser"). CLA box: tick after the workflow has run once on a real pull request (it only runs once it is on main).
