# Review: Library screen (PR 73)

Independent read-only review, 2026-12-17. First verdict: FAIL (3 blockers). The blockers and four cheap warnings are fixed in this PR.

## Fixed
- Blocker: "Clear filters" left the jingle tab on "Jingles". The tabs can now be controlled (`value`), and the screen passes its filter. An e2e check proves "All" is selected afterwards.
- Blocker: after a confirmed delete the focus was lost when the selection bar disappeared. Focus now moves to the search box. An e2e check covers it.
- Blocker: this review file was missing.
- Warnings: "Show more" is ignored while the first page is reloading; the Delete button is disabled while a delete runs; the "N tracks selected" line is a status message for screen readers.

## Open (recorded, not blocking)
- A reload keeps only the first page and drops selected tracks beyond it.
- A failed reload is silent while the old rows stay on screen.
- The edit dialog header can show old values until it is reopened.
- No client check for tag length or the bulk limit: the server refuses and the message is generic.
- No hook-level tests for abort, stale answers, more and reload; e2e lacks "Show more with a selection" and stale answers.
- Select all has no half-selected state.

## Decisions
Search and filter live in page state, not the address. Search runs on Enter with no delay. Cue points are seconds with up to 3 decimals. Preview is not built (no admin audio route yet: UNKNOWN). "Add to playlist" waits for playlists; "in use by a show" waits for the schedule.
