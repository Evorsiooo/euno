# Review: public site as one page (PR 255)

Independent read-only review, 2026-12-27, looking at the pages with a mocked API (dev server and production builds), Chromium only. Verdict after one round of fixes: **PASS**.

## First round: BLOCK
- "Admin" in the account menu still differed from the two buttons under it (colour). Fixed.
- "Page not found" had no way back. Fixed: a button, and "Start page" in the drawer on every other public screen.
- With Now playing switched off or moved down, the page lost the station's name. Fixed: the name heads the page.
- Warnings, all fixed: Back from a replay landed at the schedule; `/replays` opened short of its part in development; Play was covered on a phone held sideways; the live strip vanished on a red accent; the day buttons were gone (back when the whole week is shown); a shared replay link showed no station name.

## Second round: PASS
Open, not blocking: on a phone held sideways Play covers much of the small sleeve; the tagline is hidden on very short windows; "Full schedule" does not move the page when the Schedule heading is already in the upper half. Not checked: WebKit and real phones.
