# PR 49: screen plan (docs/ux-spec.md) review

**Reviewer:** independent read-only reviewer with no writing history, 2026-12-12. **Verdict:** WARN, no BLOCK; all findings fixed in the same PR.

**Checked (VERIFIED):** the four accent contrast ratios recomputed with the WCAG formula (all match); the diff touches only `docs/ux-spec.md`, `docs/open-questions.md`, `docs/roadmap.md` and one `AGENTS.md` read-map row (no `app/`, token, package or config files); roles, no email, polling, one station, dead-air setting, Simple Mode before DJ Desk Mode, no voice tracking and no optional-module screens all match the ADRs and `features.md`; error texts follow ADR 0004 decision 6; the navigation lists match the screen map; the four states are present on every data screen.

**Findings and fixes**
- Roadmap linked this review before it existed: this file is the link target.
- Wrong cross-reference to the On air bar: now section 4.1.
- Loading time limits looked like hardcoded tuning numbers: now stated as design constants from the design guide; server limits stay admin settings.
- "Pads 1 to 9" clashed with an admin-set pad count: now "the first nine pads".
- Settings with no home (idle prompt times, give-up time, embed theme, replay jump switch): listed under Advanced (6.9).
- Overlap refusal was labelled Decided while open question 3 was open: now "assumed, see open question 3".
- Open question 2 mentioned a Go live dialog the plan did not describe: dialog added to 4.3.
- Accent hue claim marked INFERRED; the dark-theme button label colour and its ratio added.
- A taken username would hint at an existing account: generic admin message added.
- AGENTS.md status line, the "Studio" name clash (Settings page now "Studio defaults"), Modules mention in section 5, "Back to live" marked Decided, and missing path or main action lines on the embed, Studio replays and History screens: fixed.

**Not checked:** WCAG contrast of the other tokens (not chosen here); real-DJ and real-phone behaviour (listed as UNKNOWN in the spec).

## Second review, 2026-12-12: style update

After the owner moved to the green, reference-based look, the style parts of the spec (section 1 navigation, section 2) were rewritten from the build thread's state file. A second fresh read-only reviewer compared them with that file. **Verdict:** WARN, no BLOCK; all findings fixed.

**Checked (VERIFIED):** the accent fill (`#4DC770`), ink label (`#181818`), label contrast 8.19:1, fill against the light page about 2:1 and against the dark page 8.8:1 were recomputed and match; every style claim matches the state file; no leftover cyan, hex values, "system font stack", "synced green" or derived second colour remain.

**Findings and fixes**
- Station colour picker claim overreached the file: now says hue and chroma are set, lightness is fixed, and the test sweeps 36 hues.
- Section 2 did not say the look is not yet approved: heading now says so.
- Unlabelled claims (flat panels, no floating cards, popup shadow, the red on-air / error distinction, account menu, tab example): each labelled Decided or INFERRED.
- Track edit panel contradicted the "side panel only if question 4 is yes" line: now a panel or dialog.
- A path outside the repo was cited: removed. Leftover "type preset" in Appearance removed. Question 4 now labels the panel's contents INFERRED.
