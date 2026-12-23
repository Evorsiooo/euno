# Review: PR 167 (Phase 4 exit checks), head eaf9258

**Verdict: BLOCK. CI "Typecheck, lint, styles" fails on one stray file.**

## Blocker (VERIFIED, CI log)
`pw.local.config.ts` is committed at the root. ESLint cannot parse it (not in the project), and it points at a path that exists only in a build container. Delete it (and ignore it if wanted). With it gone and CI green, this is a PASS with the notes below; no new review needed.

## Checked (VERIFIED)
- `tsc`, ESLint on the source folders, database bundle clean; vitest 1461 passed, 1 skipped; `phase4-live-navigation` and the chaos spec pass in Chromium. Merges cleanly with main. Author Evorsiooo; no banned names or session links.
- CI: unit and build green; both E2E jobs still running when written.
- Auto-DJ now writes "unless live" in one statement; a test covers it.
- Voice fade: old room out, new room in, ends at once on stop; length is the `switchFadeMs` setting (0 to 5000).
- Ticked boxes: each has the test or code named. No screen layout changed.

## Notes
1. 401/403 box: 401 covers every non-public route and listeners are checked on all of them, but the DJ check only covers `/api/admin/*`. Admin-only routes under other paths are not asserted for a DJ.
2. Fade on iPhone (INFERRED): iOS ignores an audio element's volume, so both rooms would sound at full for the fade (the DJ doubled for under a second). Label it not tried on iPhone.
3. "Removing every optional module still builds": no optional module exists yet, so re-check it when the first one does.
4. Chaos box is ticked while the open line about self-sent wake events in the chaos spec stays open. That is consistent only as long as that line stays.

## Re-check at ff3d783

**Verdict: PASS with one wording fix (merge once CI is green; no new review needed).**

VERIFIED: stray config deleted and ignored; `tsc`, `eslint .`, stylelint clean; vitest 1462 passed, 1 skipped; merges cleanly with main. The fade is skipped where setting the volume does nothing (test added). Looked at the new showcase blocks at 320 and 375 px light and 1280 px dark: no sideways scroll, nothing broken. Pad and time display are on the showcase too.

Fix: the "Shared blocks still missing" roadmap line says "All are on the showcase page", but the account menu is not. Drop it from that sentence or say so.

Note: with a 60-character label on a phone, the meter's value wraps ("60 of / 100"). Keeping the value on one line would be better.
