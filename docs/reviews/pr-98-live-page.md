# Review: PR 98, Studio Live page and On air bar

Head `021c3c8`. 2026-12-22.

## Verdict: BLOCK (one small fix)

## Must fix
**B1. While on air, list pages lose their column headers when scrolled. VERIFIED (Chromium, 1280 px).**
On Library the page bar sits at 56 to 112 px (under the On air bar), but the table header still sticks at 56 to 93 px, so it is hidden behind the page bar. Same utility on every fixed table.
Where: `top-bar` in `app/shared/ui/table.tsx` and `app/features/library/ui/edit-track-pane.tsx` (the edit column, INFERRED).
Fix: add the On air height to that offset, as done for `top-under-onair`. Add a check that scrolls a list while live.

## Warnings
- **W1.** When the show is lost, the bar just disappears. On other pages nothing says the broadcast ended. ux-spec 4.1 says the bar says "Back on Auto-DJ". VERIFIED (read).
- **W2.** After a reload with no network, the page says "Could not go live" and does not try again by itself. Pressing "Go live" then says you are live elsewhere until the lease runs out, and each press extends it. VERIFIED (read).
- **W3.** Signing out while live does not end the show. It lapses when the lease runs out. INFERRED.

## Checked and fine (VERIFIED)
- `holderName` is sent only to an admin; a DJ gets neither the name nor the id (test).
- Dialog and message texts match ux-spec 4.3. No reference-site name or session link.
- Typecheck, ESLint, style lint pass. Unit tests: 1189 passed, 1 skipped. Live, layout and keyboard specs: 193 passed (Chromium). No sideways scroll on the Live page at 375, 768, 1280 px.
- CI: unit, lint and build pass; browser tests were still running.

## Step 4 roadmap boxes (after B1 is fixed)
Can be ticked:
- "Go live and End broadcast dialogs; one show per channel; admin Take over".
- "Persistent studio controller: navigation, closing a tab or moving to Admin does not end the show; lease ends it after the grace time". Navigation and reload are tested; closing a tab is by design of the lease (read).

Keep open:
- "On air bar on every shell...": no mic state yet.
- "Simple Mode": no mic button yet.
- "Getting ready keeps Go live disabled...": not built.
