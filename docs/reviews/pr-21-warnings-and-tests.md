# Review of PR 21: open core warnings and property tests

Spec: AGENTS.md, CONTRIBUTING.md, `docs/roadmap.md` Phase 2 step 9, the Phase 2 core and platform audits (kept in the project's shared files).
Reviewer: one fresh, read-only reviewer with no writer history. It ran typecheck, lint and the unit tests and read the diff. Browser tests and mutation ran in CI or locally by the writer only.

## Round 1: FAIL (1 BLOCK, 5 WARN)
- BLOCK (VERIFIED), fixed: the roadmap linked a review file that did not exist. This file is it.
- WARN, accepted: a stored playlist rule still carrying the old `nextSequentialIndex` would restart from the first track. VERIFIED by grep that no code outside `core/` and tests reads or stores that field, so no saved state exists yet. UNKNOWN for any future storage.
- WARN, fixed: the studio "never throws" property almost never produced a valid command. Added a property that generates ids and text on both sides of the limits.
- WARN, accepted: the object-key property repeats the rule as its oracle; the explicit example list is the independent check.
- WARN, accepted: the sequential lap property uses no separation pressure; one fixed example covers relaxed levels.
- WARN, noted: nothing sets `tabHidden` yet. The player controller (Phase 3) must set it; the docs say samples are ignored only once it does.

## Checked and clean
No stale mentions of `nextSequentialIndex` or `lowMemorySignal`; cursor edge cases (ties, wrap, vanished cursor track, null cursor); layer boundaries for the shared object-key rule; DEL now rejected by both storage adapters; no new user-facing text.

## Mutation (writer, local, VERIFIED)
Changed files: 90.5% overall (trackSelector 82.4, deviceTierLadder 86.0, protocol 97.2, objectKey 84.9); break threshold 70.

## What is not covered
Audit warnings in auth, coordinator and routes (steps 5 to 8), and the fresh audit of all of Phase 2.
