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

## Re-check at `b81646f79fa381db3277ef0c90279ddda95ac95a`

## Verdict: BLOCK

### What I looked at
The live desk on air at 375, 768, 1024 (touch) and 1280 (mouse) in Chromium, with long titles, and at 375 scrolled down. Next to it, the matching admin live desk, rendered at the same four sizes from its own code and styles with made-up data.

### Fixed
- **VERIFIED.** On a phone, ON AIR, time, Mute and End broadcast stay at the top when scrolled.
- **VERIFIED.** Queue buttons drop under long titles on a phone.
- **VERIFIED.** PR 115 is merged in, with its pad wording kept.

### Must fix
1. **VERIFIED. Jingle pad labels break into pieces at tablet width.** At 768 the four pads in a row are about 55 px wide: "Station ident" reads "Sta / tio / n / ide / nt", "Weather" reads "We / ath / er", "Empty" reads "Em / pty". At 1024 "Weather" still splits. Cause: `tablet:grid-cols-4` in `pads-section.tsx`, now inside a narrow column. Two across fits.
2. **VERIFIED. Between 768 and 1279 px, what is playing is off screen.** Music sits under On air and the pads: it starts at y=763 on a 1024x700 screen and y=897 on 768x1024, so Now playing, Skip and Up next need scrolling. The admin desk shows Music beside On air at these widths. Keep Music on screen (its own column, or above the pads). Do not copy the admin desk's squeezing at 768, where its titles vanish. My first review asked for "two columns", which was not precise enough on this.
3. **VERIFIED. Long titles make very tall rows on desktop.** At 1280 one "Up next" row is 168 px, seven lines of text beside four buttons. The admin desk keeps each row compact. Let the buttons drop under the text, or cut the text to one or two lines.
4. **VERIFIED. "End broadcast" is not red.** It renders in the normal dark text colour (`text-error` loses to the secondary button's text colour). The spec in this PR says red, and the admin desk's End button is red. I missed this in the first review.

### Small points
- Below 1280 the ON AIR line takes a second bar row; the admin desk keeps one row from 768.
- No line above the "Jingle pads" head, unlike the admin desk's second head in a column.

### Checked (VERIFIED)
- `tsc`, `eslint`, `stylelint`, `db:bundle:check` clean. Unit tests 1310 passed, 1 skipped. Live, schedule, users and account-menu browser tests in Chromium: 128 passed.
- Merges cleanly with `main`. Changed files do not name the reference.
- CI: typecheck, unit tests and build pass; E2E Chromium and WebKit still running.

Not checked: real devices, Safari, WebKit locally, dark theme this round.

## Re-check at `28b703e71d7155351b9f5a2558af63f552a0decc`

## Verdict: PASS

Merge once CI E2E is green (it was still running).

### What I looked at
The live desk on air with long titles at 375 (also scrolled), 667x375, 768, 1024, 1279 dark and 1280, against the matching admin live desk as rendered for the last round.

### Fixed
- **VERIFIED.** Pad labels read whole at every width.
- **VERIFIED.** From 768 to 1279, Now playing, Skip and Up next are on screen beside the pads.
- **VERIFIED.** Long titles stop at two lines; rows are 80 to 128 px.
- **VERIFIED.** End broadcast is red, light and dark. Jingle pads has a line above it.

### Small points (not blocking)
- ON AIR still takes a second bar row below desktop; on a sideways phone the two bars take about a third of the screen while scrolled.
- A cut title shows in full only on mouse hover.

### Checked (VERIFIED)
- Live, schedule, users, account-menu, add-tracks and layout browser tests in Chromium: 324 passed.
- `tsc`, `eslint`, `stylelint`, `db:bundle:check` clean. Merged with today's `main`: no conflicts, `tsc` clean, 1319 unit tests passed, 1 skipped.
- Nothing new names the reference. CI: typecheck, unit tests, build pass.

Not checked: real devices, Safari, WebKit locally.
