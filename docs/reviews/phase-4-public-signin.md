# Phase 4: public side and sign-in, item-by-item check (2026-12-23)

Scope: public Home, player bar and Now playing, voice listening, schedule, history, replays as a listener, embed, the headless client, sign-in, password reset, first-admin setup and outside sign-in. Checked against the [roadmap](../roadmap.md), ADRs, [features](../features.md), [ux-spec](../ux-spec.md) sections 1 and 3, the [design guide](../design-guide.md) and [INTEGRATING.md](../../INTEGRATING.md). This is not the Phase 4 exit gate.

## How it was checked

- The Node host with a local S3 stand-in, in Chromium, at phone and desktop widths, as a visitor, a listener, a DJ and a new admin, in light and dark.
- The headless client was built and run from a second origin: the public reads, Play and Pause.
- The rest of the screen spec and the integration guide were compared with the code.
- Not checked: a real phone, Safari by hand, a screen reader, a real voice provider, storage service or outside sign-in provider (that one only with a stand-in). CI runs the browser tests in Chromium and WebKit.

## Found and fixed (PR 188)

| Problem | Fix |
|---|---|
| Visitors, listeners and DJs could open Studio or Admin screens they have no access to | A sign-in or not-available notice, with the public menus |
| The player never said "Live", and public now-playing said "Auto-DJ" during a DJ's voice show | Both say live during any live show |
| Before the first Play the bar said "Paused" with no cover | It names the track on air |
| Home could name another track than the bar, and listed the track on air under Recently played | Home follows the player while it plays, and leaves the current track out of the list |
| A listener had no way to change their password | "Change password" in the public footer |
| The Home button said "Listen" where the player says "Play"; the not-found page repeated its heading | Reworded |
| INTEGRATING.md said the station sets no frame rule | Corrected: only `/embed` may be framed by other sites |

An independent review blocked the first version (before Play, the named track could stay old after a DJ changed something), then passed it.

## Boxes

No ticked box in scope was found unmet after these fixes, so none was unticked. Still open in scope: no flash of the default look before the public read answers; the embed theme box (plain backdrop on a first visit); the address and 200% text boxes (PR 187); Jingle Mode for webhooks and play logs, which are not built.

## Left as they are

- Before Play, on pages other than Home, a change made in the middle of a track shows when that track ends.
- After a session ends on an Admin page, another Admin page can still be opened in that tab. It shows load errors, and the server refuses every request.
- A signed-in person who opened `/sign-in` still saw the form. Changed afterwards: the owner chose to send them to their home page.
- A track marked as a jingle after it was scheduled is still named until the schedule read ahead has passed.
