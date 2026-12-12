# PR 46: design guide review

**Reviewer:** independent read-only reviewer with no writing history, 2026-12-12. **Verdict:** WARN, no BLOCK; all findings fixed in the same PR.

**Checked (VERIFIED against the live source):** about 45 pages fetched, 45 claims compared. All WCAG levels and numbers, Apple, Google, web.dev and NN/g touch sizes, NN/g timing limits and skeleton rules, the Anthropic prompting-guide quotes, both arXiv papers, OWASP, GOV.UK, Baymard, Mixxx, the OBS thread, AzuraCast, MDN and APG claims were correct. The guide changes no rule in AGENTS.md, CONTRIBUTING.md or ADR 0005.

**Not fetched by the reviewer:** Deque, Apple "Playing audio", MDN Media Session and tabular-nums, APG dialog, WCAG 2.5.7, 1.4.10, 1.4.4 and 2.4.x, Refactoring UI, one blog list. The writer read these during research.

**Findings and fixes**
- Undo wording overstated NN/g: now "offer undo as well".
- "Forgive real problems" overstated: now "minor problems".
- Live-region "must be empty" overstated: now MDN's example, with the rest labelled INFERRED.
- Button-label word count was mis-attributed: both sources now stated, exact count marked Euno choice.
- Body text size had no link: added; admin 14 px noted.
- Tells list mixed two blogs: split by source.
- "Stored copy a few days old" was wrong: now "can be weeks old"; added that a link means VERIFIED.
- ADR 0004: detail rule now says signed-out views only; the "be specific about the person's own input" reading is was labelled INFERRED; the owner then decided it (2026-12-12) and it is recorded in ADR 0004, decision 6.
- Gradient and nested-card rules are stricter than AGENTS.md: now said so.
- Jargon: short word list added.
