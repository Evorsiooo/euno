# Review: PR 97, ask before dropping unsaved edits

Head `9b603be`. 2026-12-22.

## Verdict: PASS with warnings

Merge once CI is green (browser tests were still running).

## Checked and fine (VERIFIED)
- Library: the side menu, Back and Close ask first; "Keep editing" keeps the typed text. Closes N3 of the PR 93 review.
- Playlist editor: its own callbacks (delete, save, back) are not held by the guard (read).
- Typecheck and ESLint pass. Library, playlist and keyboard browser specs: 131 passed (Chromium).
- Dialog text is plain. No reference-site name or session link.

## Warnings
- **N1.** After Back and "Leave without saving", one more Back returns to the screen just left, and Forward history is lost. The guard adds history entries instead of stepping back. VERIFIED (history grows by one).
- **N2.** The show form, Rotation, Voice settings and Updates pages still warn only on reload or tab close. Leaving by the menu drops their edits without asking. VERIFIED (search). Use the new hook there too.
