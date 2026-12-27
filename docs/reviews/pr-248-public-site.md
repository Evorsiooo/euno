# Review: PR 248, the public site redesign

Independent, read-only reviewer with no writer chat history. It looked at the pages (320, 375, 768 and 1280 px, light and dark, a phone on its side, signed in and out) and read the diff.

- **First round: BLOCK** (VERIFIED): two Play buttons on Home at once, and the design guide contradicting itself. Also five warnings: tall header with a long name, tabs wording, cropped covers, schedule heading offsets, red used for things that are not live.
- **Second round: BLOCK** (VERIFIED): all of the above fixed, but the cover fix had turned Euno's own artwork grey.
- **After the second round:** the artwork keeps its colours, and below desktop width the account is in the menu, so a signed-in header no longer wraps. Then a third pass.
- **Third round: PASS** (VERIFIED): the artwork has its colours, and ordinary station names give a normal header at 768 px, signed in or out. Open, not blocking: a station name of about 60 characters or more still wraps the header from tablet width, and a day jumped to then sits under it.

Not looked at: owner themes, module blocks on Home, real phones. WebKit runs in CI.
