# Review: PR 98, Studio Live page and On air bar

Head `8263531`. 2026-12-22.

## Verdict: PASS with warnings

Before merging: merge main. `app/shells/shell-frame.tsx` conflicts (station logo), and CI has not run on this head. Merge once CI is green.

## Fixed
- **B1:** table headers and the library side column now stick below both bars. VERIFIED (new browser check, passes).
- **W1:** other pages now say the broadcast ended, with Dismiss. VERIFIED (test).
- **W2:** an offline reload keeps retrying, and "Go live" rejoins first. VERIFIED (read, new test).

## Warnings
- **W3.** Signing out while live does not end the show. It lapses with the lease. INFERRED.
- **W4.** The 5 second retry is fixed in code (`REJOIN_MS`). The project rule is that intervals are admin settings. VERIFIED. Move it there or record the choice.
- **W5.** While rejoining, a server error from the lease (not a refusal, not offline) still drops the saved show. VERIFIED (read).

## Checks
- Typecheck, ESLint, style lint pass. Unit tests: 1190 passed, 1 skipped. Live, library and playlist specs: 60 passed (Chromium).
- CI: not run (conflict).

## Step 4 roadmap boxes
- The two ticked boxes are right: "Go live and End broadcast dialogs..." and "Persistent studio controller...".
- Keep open: "On air bar on every shell..." (no mic state), "Simple Mode" (no mic button), "Getting ready...".

## First review (021c3c8): BLOCK
While on air, list pages lost their column headers when scrolled.
