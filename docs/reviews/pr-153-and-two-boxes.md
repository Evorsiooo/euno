# PR 153, plus two roadmap boxes

Head: 6e175624b8d06dbb81da1ecd611a83ab129a129a
Verdict on PR 153: PASS (merge once the two E2E checks are green)

## PR 153
- VERIFIED (code): with reduced motion the Audio check bar now draws the loudest reading of each second. Without it, nothing changes.
- VERIFIED: ticking "Public Replays" is right. PR 152 merged with every check green. The ux-spec note and the copy of the review match.
- VERIFIED: typecheck and lint clean, unit tests 1390 passed and 1 skipped, 46 local Chromium Live tests passed, merges cleanly, no forbidden names or links, author Evorsiooo.
- VERIFIED: CI unit, build and typecheck checks passed. E2E Chromium and WebKit were still running.

## Box 1: "Simple Mode: state strip, mic button, End broadcast far from the mic, phone order"
**Do not tick yet. One thing to fix.**

Looked at in Chromium at 320, 390, 768 and 1280, off air, on air and scrolled. Not compared with the reference page again, since this PR changes no layout.
- State strip: done. ON AIR, time, voice state, End broadcast in the page bar. It stays in view when a phone scrolls.
- Mic button: done. Beside the name, and it moves to the page bar when the card is out of sight.
- Phone order: done. On air, pads, Music, Add music. No sideways scroll. Desktop has three columns that scroll on their own, tablet two.
- **End broadcast far from the mic: not met on a scrolled phone.** VERIFIED at 320 and 390: the mic button that moves into the page bar sits 12 px from End broadcast. End asks first, so a mis-tap does not end the show, but it is what the box rules out.
  - Smallest fix: put the page bar's mic button at the start side, next to "Live", and leave End broadcast alone at the end. Add a browser test for the gap.

## Box 2: "Studio commands sent and applied by browsers; listeners mix locally and poll only when a show is live, at the server's pace (ADR1.8)"
**The code is there. Fix the wording, then tick.**
- VERIFIED (code): the studio sends go live, end, skip, add, move, remove, pause, resume and pad presses. Listeners apply queue changes through the timeline and play pads themselves. Music ducking is measured in the listener's browser. Deck and crossfader commands belong to the DJ Desk Mode box, which stays open.
- VERIFIED (code): the pace comes from the server (5 s while live, 60 s otherwise, both admin settings).
- **"Poll only when a show is live" is not what happens.** VERIFIED (code): a listener who is playing also asks once every 60 s when no show is live. That is how they notice a show starting. The Home page's live badge asks at the same pace.
  - Suggested wording, for the box and for ADR 0001 decision 8 ("The listener side polls only while it has a reason to think a show is live"): "listeners who are playing ask at the server's pace: often while a show is live, rarely otherwise."
  - This changes words only. If "only when live" was meant strictly, that is a code change and needs another way to learn that a show started.
- Also in ADR 0001 decision 8: "co-hosts wait for invitations" is out of date. There are no invitations and co-hosting is built.
