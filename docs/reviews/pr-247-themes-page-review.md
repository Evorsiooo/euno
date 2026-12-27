# PR 236 and 247: themes, colour picker, logos and Admin look

Roadmap Phase 6 notes 10 and 12 to 16.

**PR 236** (merged): reviewed 2026-12-26 by a fresh read-only reviewer from the code, not from rendered pages. First round BLOCK (inline colours that older browsers drop, contrast on shaded fills, out-of-date docs), then PASS after fixes. No record was stored at the time.

**PR 247**: a second fresh read-only reviewer ran the real app and looked at the pages, comparing them with the reference admin panel, in rounds, until it passed.

**Verdict: PASS**

## Found and fixed

- VERIFIED: after "Saved.", the screen kept the old theme and logos, because the server answered from its stored copy. An admin or DJ asking past their own copy now gets a fresh answer; visitors and listeners do not.
- VERIFIED: a wide logo made the menu's top row higher than the page bar.
- VERIFIED: on a phone, a message in the save bar pushed Discard and Save off the screen.
- VERIFIED: at 768 px the colour names broke into fragments.
- VERIFIED: Admin side lines invisible in light; bright frame on the chosen theme in dark; dark logos previewed on a light page; error text out of view.
- VERIFIED by code: a dark logo with no light one became the tab icon.

## Accepted

- VERIFIED: at 375 px, the reasons a theme cannot be saved can be out of view while a lower colour is edited; the save bar says something is wrong.
- VERIFIED: at 768 px the save bar with a message puts its buttons on two lines.
- VERIFIED: the Light and Dark tabs fill the column; the reference panel's are only as wide as their words.

## Looked at

Appearance, Station, Admin Overview, Studio and Home at phone, tablet and desktop widths, mostly light and dark; schedule, embed and sign-in at phone and desktop.

## Not checked

- UNKNOWN: Firefox, WebKit, real phones, and the fresh read on the Cloudflare host.
