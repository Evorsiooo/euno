# PR 122 review: Mute on the DJ's own card, two-line Up next rows

Head `14048de`. Independent, read-only.

## Verdict: BLOCK (one must-fix)

### Must fix
**VERIFIED. There is a scroll position with no Mute button anywhere.** In the left column the sticky "On air" head covers the card's Mute, while the page still counts the card as visible, so the page bar does not show its Mute. Seen at 1280x500, 1024x420 and 768x500, and at a normal 1280x800 with 24 jingle pads (an admin setting, up to 32). At 1280x500 and scrolled to the bottom of the column, only End broadcast is left. A DJ can be on a live microphone with no way to mute in sight. Fix: count the column's head as covering the card too (or keep the card from scrolling under it), and test by scrolling the column.

### Warnings
1. **VERIFIED. On a phone there is a stretch of scrolling with two Mute buttons** (375: from about 200 to 240 px). The covered height is measured once, before the top bar has scrolled away.
2. **VERIFIED. Up next rows still drop their buttons to a third line at 768 and 320** (88 px instead of 48).
3. **VERIFIED (merge check). Conflicts with PR 121** in `live-screen.tsx`. The mute shortcut must move with the button.
4. **VERIFIED. The commit is authored as `Claude <noreply@anthropic.com>`**, not the repository owner.

### Works
Mute and Unmute sit on the card at all sizes, the muted state is clear, and the page bar takes over when the card has fully left. Rows are two lines at 375, 1024 and 1280. No sideways scroll.

### What I looked at
The live desk on air at 320, 375 (also scrolled), 768, 1024 and 1280, muted and not, plus short windows while scrolling the left column. Compared with the admin live desk as rendered earlier today. The admin panel keeps Mute in its page bar; putting it on the card is what was asked for.

### Checked (VERIFIED)
- Live and layout browser tests in Chromium: 225 passed. Unit tests 1324 passed, 1 skipped. `tsc`, `eslint`, `stylelint` clean. No reference name in the diff.
- CI: typecheck, unit tests, build pass; E2E still running.

## Fixed after the review

The page bar now shows Mute whenever a press on the card button would not reach it (under the column head, under the page bar, or scrolled away), with a browser test that scrolls the column. PR 121 is merged in and its mute shortcut works from either button. At 320 and 768 px the Up next buttons still take their own line: four touch-size buttons do not fit beside a title there. The branch commits after the review are authored as the repository owner.
