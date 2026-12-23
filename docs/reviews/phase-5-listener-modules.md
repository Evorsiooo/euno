# Phase 5 review: likes, song requests, reports, chat, call-ins

Date: 2026-12-23. Reviewed at `061fb46` (PRs 196, 197, 200) by a session that did not build these modules. Method: the roadmap boxes, [ux-spec section 9](../ux-spec.md#9-optional-modules), [features.md](../features.md) and ADRs 0001, 0004 and 0005 against the code, then the built app on the Node host with a stand-in bucket and a made-up LiveKit address, at phone and desktop widths, with the modules on and off.

**Verdict:** each of the five boxes is met after the fixes below, and is ticked. Lyrics, analytics, webhooks, imports and the modules not yet built are outside this review, so the "every module off or removed" box stays open.

## Found and fixed here
- A song in a playlist in Jingle Mode could be requested (seen on the app) and voted on (by the code). Jingles are now left out whether the track or its playlist says so.
- Chat let a listener type past the admin's length and then only said "Your message was not sent" (seen). Call-ins did the same with the name and said "Try again in a moment" (seen). Both boxes now stop at the admin's length.
- ADR 0004 did not list reports, chat and call-ins among the routes the bot check covers. The code already covered them.

## Checked and working
- On the app: likes and report from Now playing; the report under Listeners with what was playing; a request refused with a waiting time, a waiting one under Requests in the Studio and added to the queue; chat on Home and in the Studio; a call asked for, put on air, muted and listed on a phone width.
- All modules off: their addresses answer 404, Home and the Studio show none of them, and Listeners leaves the menu.
- By the code: every public write is rate limited; no raw address is stored; muted report senders are answered like anyone else; admin and DJ routes check the role.

## Left open
- Call-ins Mute is done by the caller's own page (box added).
- Nothing was tried on a real voice provider, a real host or a real phone. With a made-up provider address the caller stays at "Connecting you" (box added for real calls).
- Browser tests cover likes and call-ins, not requests, chat or reports screens.
