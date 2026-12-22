# Review: PR 93, new admin look

Head `33c96a0`. 2026-12-22.

## Verdict: PASS with warnings

Merge once CI is green (browser tests were still running on this head).

## The blockers are fixed
- **B1 (tablet widths):** VERIFIED in Chromium. At 768 and 820 px with touch the search box is 240 px, the title column 211 px or more, and all role filters show in full.
- **B2 (sizes):** VERIFIED. Compact sizes now apply only in the Admin shell with a mouse. Touch and the other shells keep 44/48 px and 16 px text. The design guide calls it a technical choice.
- A problem seen at `a0d698b` ("Manage" broke into "Manag / e" on touch screens) is fixed in this head. VERIFIED at 320 and 375 px.
- W1 (lost track edits on another row) and W3 (back button wrapping) from the first review are fixed.

## Warnings
- **N1.** On touch screens a track over one hour wraps in the Library ("1:02:0 / 5"): the Length column is sized for the small text. VERIFIED at 375, 768, 1024 px (at a0d698b; this column did not change). Add `whitespace-nowrap` and widen it.
- **N2.** At 320 px the Username column is narrow: "admin (you)" is cut short. VERIFIED.
- **N3.** Unsaved track edits are still dropped without asking when leaving the page from the side menu. INFERRED (read only).
- **W2** (edit column only beside the list from 1280 px) is left as is.

## Checks
- Library, Playlists and users browser specs: pass locally (Chromium).
- CI: browser tests still running; no result claimed.

## First review (81392ed): BLOCK
B1: search and filters cut off at tablet widths. B2: the design guide recorded a size decision that was not made.
