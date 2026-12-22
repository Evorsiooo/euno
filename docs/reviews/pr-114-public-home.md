# Review: PR 114 (public Home)

## Re-check at `922ec4b`: PASS

- "Up next" is read again after the tab was hidden; a browser test was added.
- The Live banner's 60 s look off air stays, by the author's choice (it is how a visitor sees a show start). Fine as a known cost.
- Typecheck, lint pass. 1287 unit tests pass (1 skipped). Home browser tests pass in Chromium (13). Merges cleanly with main.
- CI: unit, lint pass. Build and E2E still running. Merge only once they are green.
- Both roadmap ticks are fine.

## First review (history)


Head `7ea6eaf`. Independent, read-only.

**Verdict: BLOCK** (one small issue).

### Block

**"Up next" stops updating after the tab has been hidden once.** Hiding clears its timer, and coming back does not set a new one, so a show that has started stays listed until a reload. VERIFIED in Chromium with a temporary test.
Fix in `useVisibleRead.ts`: on return, decide from the last good value (`waitMs(last, 0)`), not from `waitMs(null, 0)`. VERIFIED with a temporary edit, then reverted. Add a test.

### Warnings

- The Live banner asks `/api/studio/sync` every 60 s for as long as Home is visible, off air too (about 1,440 requests a day per open page). The other reads back off; this one does not.

### Checked

- `GET /api/history/recent` is public and cached, sends only title, artist and start time, and leaves out jingles and hidden tracks. Code and test.
- Links open only web addresses, shown as plain text.
- A failed block does not hide the others.
- Typecheck, lint, DB bundle check pass. 1287 unit tests pass (1 skipped). Home, player and layout/keyboard browser tests pass in Chromium (216). Merges cleanly with main.
- CI: unit, lint, build pass. E2E Chromium and WebKit still running.
- UNKNOWN: phones, Safari.

### Roadmap

Both ticks (Home blocks; first run and Live banner) are fine once the block is fixed.
