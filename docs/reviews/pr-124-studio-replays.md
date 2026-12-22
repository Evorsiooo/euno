# PR 124: Studio Replays screen

Head a7fbfdf. Independent read-only review, 2026-12-22.

**Verdict: PASS.** The roadmap box "Studio Replays: edit, publish, unpublish, delete; DJ sees own, admin all" can be ticked. Merge once both E2E runs are green; they were still running when this was written.

## First round (head 271e2ee): BLOCK, now fixed (VERIFIED)
1. Separate cards instead of one list: now one bordered list under "Past shows" with a count.
2. Description was one line: now a multi-line field with the station's length limit.
3. A failed "Older replays" wiped the list: the list stays, with a short message.
4. Pressing it twice added shows twice: one request only.
5. Deleting the last shown show said "No replays yet.": the first page is read again.

The status word is now "Draft", the roadmap line "Studio, Replays" is updated, and both fields have length limits.

## Checked (VERIFIED)
- Typecheck, lint, stylelint clean. Unit tests: 1328 passed, 1 skipped.
- Replays, settings, layout and keyboard browser tests (Chromium) passed (207 including my temporary probes).
- CI: all green except E2E chromium and webkit, still running.
- Merges cleanly with main. No session links or reference-site name in the diff.

## Looked at
The list and the edit panel at 320x568, 375x667, 768x1024, 1280x800 and 1280x420, light and dark, with a running show, a published one, a very long title and a long description. Compared with the reference panel's past-shows list. Nothing broken.
