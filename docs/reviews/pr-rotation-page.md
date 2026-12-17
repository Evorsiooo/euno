# Review: Rotation settings page (Phase 4 step 2, part E3)

Independent read-only review of the diff against main. Verdict: **PASS**, no blockers, after the fixes below.

VERIFIED (by reading): the setting names match the server group `rotation`; the page holds no range of its own (the server's 0 to 10,080 decides); labels, hints and errors are linked to their fields; a second press while saving is ignored; user-facing text is generic.

Found and fixed:
1. After a successful save the page still counted the form as unsaved, so closing the tab asked needlessly. The saved values are now the baseline; a browser test checks it.
2. The "refused save" test did not check what was sent, nor the empty field. It now checks the request and the empty case.
3. The roadmap line said `core/automix` "already takes them"; reworded: it takes the three windows in milliseconds (`SeparationRules`), so minutes are converted when Auto-DJ is wired.

Left open: Appearance and Homepage had the same unsaved-after-save gap (separate fix); the page accepts up to 9 digits before the server's own range check, and the error text does not name the upper bound.
