# PR 122 review: Mute on the DJ's own card, two-line Up next rows

Head `bd671da`. Independent, read-only, 2026-12-22.

## Verdict: PASS with warnings
Merge once both E2E runs are green; they were still running when this was written.

### The must-fix from 14048de is fixed (VERIFIED)
I scrolled the whole page and the left column in small steps at 320x568, 375x667, 768x500, 768x1024, 1024x420, 1280x500 and 1280x800, with 8 and with 24 pads. At every position exactly one Mute could be pressed: never none, never two, and no flicker between card and page bar.

### Warnings
1. **VERIFIED. Up next rows still put their buttons on an extra line at 768 and 320.**
2. **VERIFIED. Commit 14048de is authored as `Claude <noreply@anthropic.com>`**, and the commits carry a co-author line. Squash merge with the repository owner as author and no such line.

### Looked at
The live desk on air at 320x568, 375x667, 768x1024, 1280x500 and 1280x800. Compared with the admin live desk as rendered earlier the same day. Nothing broken; the card, pads, shortcuts and music columns are placed as before.

### Checked (VERIFIED)
- Live, shortcuts, player bar, home, layout and keyboard browser tests (Chromium): 265 passed.
- Unit tests 1328 passed, 1 skipped. Typecheck, lint, stylelint, database bundle check clean.
- Merges cleanly with main. No reference name or session link in the diff.
