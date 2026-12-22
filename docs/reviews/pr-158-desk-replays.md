# PR 158: replays of DJ desk shows

Head: 927a5e6e188e95ad18503c5999942adb68ebeaca
Verdict: PASS with warnings (merge once the two E2E checks are green)

## Asked for
- **Migration 0021:** VERIFIED. It only creates the new `replay_desk` table, deleting a replay deletes its rows, and the db bundle check and tests pass with it.
- **Private data:** VERIFIED (code). The public answer adds desk moves (time, type, payload) and track title, artist, file address, length and gain. No account ids, headphone or mic commands, and only for published shows. See warning 4 for tracks that were only previewed.
- **Seeking:** VERIFIED (code). The decks are worked out from all moves up to the chosen moment, and reload after a seek or pause. Switching to another show closes the old decks.

## Warnings (not blocking, worth fixing)
1. INFERRED (from the query; limit VERIFIED on Cloudflare's D1 pricing page): each saved desk move counts all the show's earlier rows, so reads grow with the square of the number of moves. About 1,000 moves is 0.5 million rows read, about 3,200 moves is the whole free daily limit (5 million), and the default cap of 5,000 is 12.5 million. Fix: count without rereading every row each time.
2. VERIFIED (ran it): a song the schedule started while the desk was heard, and that played on after the desk ended, is missing from the Tracks list, though listeners heard it.
3. VERIFIED (ran it): a desk track that was removed from the Library does not go silent, as the description says. The replay plays the Auto-DJ track instead, which listeners never heard, and lists it. The saved title is not shown either.
4. VERIFIED (ran it): a track played only in headphones (crossfader fully away) is listed in Tracks as if it was heard. Its title and file address are public in any case, as is any track loaded and never played.
5. VERIFIED (code): past the cap, later moves are dropped silently. If a pause is lost, the replay keeps the deck playing and leaves the schedule out.
6. INFERRED: each public view of a desk show reads all its moves (up to 5,000 rows); the stored copy of the answer lowers this.

## Checked
- VERIFIED: typecheck, lint and db bundle clean, unit tests 1416 passed and 1 skipped, 57 local Chromium tests (public replays, player, desk) passed, merges cleanly, no forbidden names or links, author Evorsiooo, the PR 157 review copy matches.
- VERIFIED: a desk still playing now reopens after a reload or a move to another tab (earlier warning 4).
- VERIFIED: with 5,000 moves, working out the decks takes about 5 ms and the track list about 20 ms on this machine.
- VERIFIED: CI unit, build and typecheck passed. E2E Chromium and WebKit were still running.
- No layout or screen text changed, so I did not take screenshots. The browser test reads the new track names.
- UNKNOWN: real devices (a phone may refuse to start a deck that was not started by a tap), real storage.

## Roadmap
No box is ticked. Leave the replay and desk boxes open until warnings 2 and 3 are fixed.
