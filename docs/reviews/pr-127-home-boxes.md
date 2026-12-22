# PR 127: public Home as a centred column of titled boxes

Head 3651b1f47db013c3230a06ae5333e6dbeaa3e25a. Independent read-only review, 2026-12-22.

**Verdict: PASS with warnings.** It matches the reference overview layout and nothing is broken at any size checked. CI is green, including WebKit.

## Matches the reference overview (VERIFIED)
Centred column of 760 px, the same spacing between groups, a short heading over one bordered box, rows split by lines, the link at the far end of the heading.

## The changed layout test
It now ignores content that passes under a later bar stuck to the bottom. This is a fair change. Tried at 320, 375 and 1280: scrolled to the end, every block and "Sign in" sit above the player, and no control reached with Tab is hidden behind it (WCAG "focus not obscured").
It is slightly wider than needed: any bottom-stuck later sibling is skipped, not only the player.

## Warnings
1. Phones show the station name twice, in the top bar and again as the page heading. This was already so before this PR, but it looks like a mistake; worth fixing next.
2. The "Up next" heading row is taller than the other headings (the 44 px link), so its box sits lower than the others.
3. A very long song title wraps to many lines in the Now playing card at 320; rows cut at two lines, the card does not.
4. At 375, "Listen" squeezes a short title onto two lines.

## Checked
- Typecheck, lint, stylelint, database bundle check clean. Unit tests: 1328 passed, 1 skipped.
- Home, layout, keyboard and player bar browser tests (Chromium): 219 passed.
- Merges cleanly with main. No session links or reference-site name in the diff. Author is the owner's login.

## Looked at
Home at 320, 375, 768 and 1280, light and dark, with long texts, off air, and scrolled to the end, beside the reference Today page. Not tried on a real phone or Safari (UNKNOWN).
