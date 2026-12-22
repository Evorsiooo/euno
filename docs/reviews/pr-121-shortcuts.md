# PR 121 review: keyboard shortcuts on the Live desk

Head `0eb5512`. Independent, read-only.

## Verdict: PASS with warnings

Merge once CI E2E is green (it was still running).

**Roadmap box "Shortcuts off by default, listed, remappable": yes, it can be ticked.** The box about checking studio patterns with a real DJ stays open.

### Warnings
1. **VERIFIED. On a phone the Shortcuts panel sits between the pads and Music.** Turned on, its eleven fields push Now playing far down, and a phone has no keys to press. It also breaks the phone order in `ux-spec.md` (On air, pads, Music, Add music). Put it last on a phone, or leave it off phones.
2. **VERIFIED. Clicking just left of a key's letter and typing changes nothing**, with no message (the code keeps the last character). Selecting the field's text on focus fixes it.
3. **VERIFIED (code). Pad keys compare the typed character.** On a French keyboard the unshifted number row types `&é"` not `123`, so the default pad keys do nothing there without Shift (INFERRED from how such keyboards work). A DJ can remap them.

### Works (VERIFIED)
- Off until turned on; kept after a reload. M mutes, S skips, 1 presses pad 1.
- Nothing happens while typing in a field, with the End broadcast or Change pads dialog open, or with Ctrl held.
- A key already in use is refused. Buttons show their key on hover.

### What I looked at
The live desk with Shortcuts off and on at 375, 768, 1024 (touch) and 1280. Nothing is broken or overlapping, and it uses the same column head and rules as the other panels. The admin live desk has nothing for shortcuts, so there is nothing to match it against.

### Checked (VERIFIED)
- Shortcuts, live and layout browser tests in Chromium: 223 passed. Unit tests 1327 passed, 1 skipped. `tsc`, `eslint`, `stylelint` clean.
- Merges cleanly with `main`. Commit author is the owner's login, no session link, no reference name.
- CI: typecheck, unit tests, build pass.

Not checked: Safari, real devices, a real DJ.

## After the review

Fixed: the panel is not shown on a phone, typing beside a key letter replaces it, and a digit key also answers to its place on the top row.
