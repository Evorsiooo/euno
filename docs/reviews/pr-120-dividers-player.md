# PR 120 review: full-width dividers on Home, player pinned on public pages

Head `9aeacbe`. Independent, read-only.

## Verdict: BLOCK (one small fix)

### Must fix
**VERIFIED. The pinned player grows with the song title and covers the page.** With a long title it is 185 px of a 568 px phone screen (a third), and 117 px of a 375 px tall sideways phone. The page only keeps 96 px free for it (`scroll-padding-bottom: 6rem`), so tabbing to Home's Pause button, or "Sign in" on the sideways phone, leaves it hidden under the player. Fix: keep the title and the line under it to one line each in the bar (Now playing shows them in full), and make the free space fit the bar with its voice line.

### Works
- **VERIFIED.** The player stays on screen at 375, 768 and 1280, light and dark. The footer's "Sign in" is above it at the end of the page.
- **VERIFIED.** The phone menu and Now playing open on top of the player.
- **VERIFIED.** The lines between Home's blocks now run the full width of the page.

### Note for the Home redesign (not this PR)
Home still does not match the admin panel: its Today page is a centred narrow column with rows in boxes and one-line titles. Full width puts the time far from the right edge on a desktop. The redesign should follow that column.

### What I looked at
Home with the player playing, with long titles, at 320x568, 375, 375 dark, 667x375, 768 and 1280, at the start and the end of the page, plus the phone menu and Now playing. Compared with the admin Today page, drawn from its own styles with made-up rows. The admin panel has no player to compare with.

### Checked (VERIFIED)
- Home, player, schedule and layout browser tests in Chromium: 160 passed. `tsc`, `eslint`, `stylelint` clean. Merges cleanly with `main`.
- Commit author is the owner's login; no session link; no reference name in the diff.
- CI: typecheck, unit tests, build pass; E2E still running.

Not checked: Safari, real phones.

## Re-check at `334ba10`

## Verdict: PASS

Merge once CI E2E is green (it was still running).

- **VERIFIED.** With a very long title and artist the pinned player stays 73 px at 320x568, 375 dark, 667x375, 768 and 1280, and tabbing hides nothing under it. Title and artist each take one line and "Auto-DJ" stays visible.
- **VERIFIED.** Home, player, schedule, embed and layout browser tests in Chromium: 175 passed. `tsc`, `eslint`, `stylelint` clean. Merges cleanly with `main`. CI: typecheck, unit tests, build pass.

Looked at: Home with the player playing at those five sizes. The admin panel has no player to compare with. The note about the Home redesign above still stands.
