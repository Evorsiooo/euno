# PR 124: Studio Replays screen

Head 271e2ee71941790cc9a69bc31eb0c810fec3ef7d. Independent read-only review, 2026-12-22.

**Verdict: BLOCK.** The roadmap box "Studio Replays: edit, publish, unpublish, delete; DJ sees own, admin all" cannot be ticked yet.

## Must fix (all VERIFIED)
1. **Not the reference layout.** The reference list of past shows is one bordered box with rows split by thin lines, under a titled heading with a count. This screen draws one separate card per show with gaps between them.
2. **Description is a one-line field.** It holds up to 2,000 characters by default, and only the first few words can be seen. It needs a multi-line field.
3. **A failed "Older replays" replaces the whole list** with "Could not load replays".
4. **Pressing "Older replays" twice adds the same shows twice.**
5. **Deleting the last show shown, while older ones exist,** says "No replays yet." above the "Older replays" button.

## Should fix
- The spec says the status words are Draft and Published; the screen says "Not published". Make the two agree.
- The roadmap list "Screens still to match the reference panel" still says "Studio, Replays: not built". Update it in this PR.
- Title and description have no length limit in the fields, so going over only says "Could not save".

## Checked (VERIFIED)
- Typecheck, lint, stylelint, database bundle check: clean. Unit tests: 1328 passed, 1 skipped.
- Replays, layout and keyboard browser tests (Chromium): passed (193 including my temporary probes).
- CI: E2E chromium and webkit still running; the rest green.
- Merges cleanly with main. No session links or reference-site name in the diff.
- Server: a DJ gets only their own, an admin all; a show still on has no actions.

## Looked at
The screen, the edit panel and the delete question at 320x568, 375x667, 768x1024 and 1280x800, light and dark, with a running show, a published one, a long title and an untitled one. Compared with the reference panel's past-shows list, rendered from its own styles with sample rows. Nothing overflows or is cut off.

## Fixes

All five must-fix and the three smaller points are addressed: one bordered list under a counted heading, a multi-line description, older pages that fail or are pressed twice keep the list right, emptying the screen reads the first page again, "Draft", the roadmap line, and length limits from the admin settings.
