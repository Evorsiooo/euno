# PR 117 review: Live studio desk layout, layout rules, Schedule page fix

Head `c18192b4b61eca284bea63803048ce062853e802`. Independent, read-only.

## Verdict: BLOCK (one small fix)

### Must fix

**VERIFIED. On a phone, ON AIR, the time, Mute and the connection warning scroll out of sight.** The page bar is only sticky from 768 px, and the On air bar no longer shows on Live. At 375 px with touch the page is 4190 px tall; scrolled 900 px, the status was 738 px above the screen. On `main` the On air bar stayed at the top at every width. A DJ can be on a live microphone with nothing on screen saying so. Fix: keep the Live page bar (at least the status and Mute) stuck to the top below 768 px too.

### Warnings

1. **VERIFIED. Columns stack below 1280 px; the reference stacks only at 760 px and under.** At 1024 px (a tablet held sideways) the desk is one 3149 px page with "Add music" far down. The new rule says work stays on one screen. Fix: two columns in the middle widths, as the reference does.
2. **VERIFIED. The commits are authored as `Claude <noreply@anthropic.com>`**, not the repository owner. Squash-merge and check the squash commit's author.
3. **VERIFIED (merge check). Conflicts with PR 115** in `pads-section.tsx` and `docs/ux-spec.md`. If 115 goes first, keep its wording: the old pad texts in this PR would then be wrong.
4. **VERIFIED. Long titles get very narrow on a phone.** The four buttons stay beside the title, which wraps to three or four lines. Letting the buttons drop under it (as happens at 1280 px touch) fixes it.

### Small points

- Read in code: the "That did not work" notice sits above the fixed-height desk, so it makes the whole page scroll on a desktop.
- The spec used to keep End broadcast far from Mute. It is now beside it (12 px apart, asks first), as in the reference. A deliberate change, recorded in `docs/ux-spec.md`.
- Older review files on `main` (for example `docs/reviews/pr-58-audit-log.md`) name the reference. Not from this PR; worth a clean-up.

## Against the reference

The three columns, page bar with state and actions, now-playing box, up-next rows, person card with level bars and the pads match the reference's live desk. Its library tabs, add-by-link, per-person volume and callers belong to features Euno does not have yet.

## Features

Every earlier Live action is still there: go live, take over, mute, turn microphone on, end, pause, resume, skip, add next or at the end, play next, up, down, remove, drag, pads and Change pads, and the notices. "Add track" is now a column.

## Checked (VERIFIED, run at this head)

- `tsc`, `eslint`, `stylelint`, `db:bundle:check` clean. Unit tests: 1303 passed, 1 skipped.
- Live, schedule, users and account-menu browser tests in Chromium: 128 passed.
- Screens at 1280 (mouse and touch), 1024, 820, 768 and 375 (touch): no sideways scroll; every control at least 44 px on touch; on desktop the page does not scroll.
- Schedule fix: the users list now sends ids, to admins only, and a new test saves a show with them.
- Cover lookups are done in chunks, not one query per track.
- Nothing in the changed files names the reference. Merges cleanly with `main`.
- CI: typecheck, unit tests, build pass; E2E Chromium and WebKit still running.

## Not checked

Level bars with a real microphone, real devices, Safari, WebKit locally.

## Fixed after the review

The Live page bar now stays at the top on a phone while live. From tablet width the desk fills the window, with Add music beside the other columns, so the notice above it no longer makes the page scroll. Queue buttons drop under a long title on a phone. PR 115's pad wording is kept.
