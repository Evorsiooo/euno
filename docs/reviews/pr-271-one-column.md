# PR 271: settings pages back to one column

Independent read-only review of the diff against main, 2026-12-30.

**First verdict: FAIL, on the docs only; the code passed.**
- Medium, fixed: the Settings row of the screen table in the design guide still said sections sit side by side.
- Low, fixed: the guide's list of full-width grids left out voice services.
- Low, left: with a grid on the page, the lines under full-width titles run further than those under one-column titles.
- Note: Appearance keeps its settings beside the live preview (unchanged, not two sections).

Both fixes are the two doc lines above; no code changed after the review.

Not checked by the reviewer: tests, build, lint, a live browser, the open guide at wide and phone sizes, the Backups page.
