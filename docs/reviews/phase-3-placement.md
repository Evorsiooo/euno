# Placement check: browser work moved from Phase 3 to Phase 4

Phase 3 is screen designs, design tokens, shared UI blocks and empty page layouts with layout checks. The browser heartbeat sender, the player, the voice clients and the browser reading of admin settings were listed under Phase 3. They are now in Phase 4 (listener side in step 3, Public Player UI; DJ side and studio mixer in step 4). Placement only; no scope change.

Independent read-only review (fresh reviewer, no writer history), on the first commit:
- PASS on the changed lines and on "nothing else changed".
- BLOCK: `multi-host.md` line 182 and `roadmap.md` step 11 ("applying it is Phase 3") still said Phase 3. Fixed.
- WARN: `roadmap.md` step 9 "Phase 3 audio graph". Fixed. `mixerGraph.ts` comment made "Phase 4 step 4". Fixed.

Left as is, for you to decide (question):
- `roadmap.md` Phase 3, the empty shells "under persistent top-level Player and Studio session controllers". Controllers are behaviour, not layout. Recommend: Phase 3 builds only empty slots for them; the controllers come in Phase 4 steps 3 and 4.

Not edited, because they are dated review records: `pr-21-warnings-and-tests.md:12`, `audit-warnings.md:10`, `pr-30-tabs-snapshots-cors.md:16,18`, `pr-41-exit-gate.md:7` still say Phase 3 for browser player work. Read them as Phase 4 step 3.

Checked and correctly in Phase 3: lint rules, `app/` layout, tokens, shared UI, shells, geometry and keyboard checks (roadmap Phase 3, ADR 0003 line 17, ADR 0005 decision 5, AGENTS.md, CONTRIBUTING.md).
