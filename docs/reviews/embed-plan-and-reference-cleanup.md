# Review: embed plan and reference cleanup (docs-only)

Independent read-only reviewer, 2026-12-12. Checked the diff against `main`.

**Verdict:** PASS after two small wording fixes (both applied).

- **Embed plan:** Phase 4 step 3 in the roadmap and the features list now say the iframe widget is built first with a public, cheap, cached now-playing and schedule/up-next route and a ready-to-paste snippet in `INTEGRATING.md`. The full `@euno/client` toolkit comes after. Allowed sites stay the admin setting `allowedOrigins`. No specific site is named. VERIFIED by reading the lines.
- **Meaning:** every reworded sentence keeps its meaning. No decision changed. VERIFIED.
- **Wording fixes:** a missing comma in ADR 0002 and an awkward phrase in the design guide, both fixed.
- **Removed name check:** `grep -rIniE 'f''tn' . --exclude-dir=node_modules --exclude-dir=.git` (the name is split here so this file does not match itself) leaves only two base64 integrity hashes in `package-lock.json`, which match by chance. VERIFIED.
- **Code comments:** five comments in `app/styles/tokens.css` were reworded (comments only, no values). No other code comment names a site.
