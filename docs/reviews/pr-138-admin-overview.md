# PR 138: Admin Overview lists (On air, Coming up, Recently played)

Head fc1ed38. Independent read-only review, 2026-12-22.

**Verdict: BLOCK.** One small fix.

## Must fix
The "On air" list asks again every 30 seconds, fixed in the code (`NOW_EVERY_MS` in `app/widgets/overview/index.tsx`). Intervals must be admin settings. Home already has one for this same read (`player.homeRefreshMs`); use it.

## Fine (VERIFIED)
- Layout matches the reference daily page: centred column, short titled lists, a button on each.
- Long titles and names wrap or cut cleanly; no sideways scroll; one failed list shows its own message and Try again.
- A finished checklist is one quiet line.
- Typecheck, lint, stylelint clean. Unit tests 1368 passed, 1 skipped. Setup, updates, layout and keyboard browser tests (Chromium) 209 passed. Merges cleanly. No session links or reference-site name. E2E on CI still running.

## Looked at
320, 390 (dark), 768, 1024 and 1280, checklist unfinished and finished, one list failing. Not tried on a real phone or Safari (UNKNOWN).

## Not in this PR
The "needs attention" list is still missing and rightly stays open in the roadmap.
