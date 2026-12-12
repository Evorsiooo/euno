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
