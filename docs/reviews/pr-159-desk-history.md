# PR 159 review: desk tracks in now-playing and History

Head `dc1c83b`. Verdict: **PASS with warnings**. Nothing is unsafe, but History is often wrong in ordinary desk use (warnings 1 and 2). Both are worth fixing before merge.

## Warnings

1. VERIFIED. **Auto-DJ songs nobody heard stay in History.** If the DJ presses Headphones, fires a pad or changes the queue between two desk moves, only the time since that press is cleared. Probe: deck playing, headphone cue (or pad) at 20 s, pause at 22 s. The Auto-DJ song scheduled under the desk at 12 s stayed listed. The range to clear has to start at the last desk change, not the last command of any kind.
2. VERIFIED. **A song that was heard can be removed from History.** An Auto-DJ song that starts under the desk and plays on after the desk stops is deleted. This is PR 158 warning 2, fixed for replays but new in History.
3. VERIFIED. **The same desk track is listed again and again.** Moving the crossfader back and forth, then pause and play, gave 6 History rows for 2 tracks in 8 seconds.
4. VERIFIED. **No further desk move, nothing cleared.** While a long desk track plays (or if the DJ's tab closes), the covered Auto-DJ songs stay listed.
5. VERIFIED. **Replay track list:** a scheduled song covered by the desk until the end of the show is listed after the show's end (at 65 s in a 60 s show).
6. INFERRED. In the short silence between two desk tracks, now-playing names the Auto-DJ song, which listeners do not hear.
7. VERIFIED. Roadmap History lines still say live DJ plays are not recorded and the source is Auto-DJ. Update them in this PR.

## PR 158 warnings 1 to 5

- Database reads per move: fixed (one insert, no count).
- Scheduled song that played on after the desk: fixed in replays (see 5 above, and 2 for History).
- Removed track: fixed, keeps its name and stays silent.
- Headphone-only track listed: fixed.
- Past the cap: fixed, the decks are stopped. The cap now counts every command in the show, and the setting's text says so.

## Roadmap "DJ Desk Mode" box

**Yes, it can be ticked.** VERIFIED in the code and browser tests: two decks, crossfader (slider plus Deck A / Middle / Deck B buttons), three-band EQ per deck, headphone cue (only the cued deck in the DJ's own browser), pads beside the desk, phone note, "Load a track". Add "not tried on real devices" to the line. UNKNOWN: behaviour on real phones, Safari and a real voice provider. No screen changed in this PR; the desk was looked at in the PR 157 review.

Keep the replay recording box open (not tried on real devices or storage).

## Other checks

- VERIFIED: typecheck, lint, styles, database bundle clean; 1422 tests pass (1 skipped); 118 local Chromium browser tests pass (desk, live, replays, history, home, embed).
- VERIFIED: merges cleanly with main; no new public fields or account ids; no banned names or links; author Evorsiooo; `docs/reviews/pr-158-desk-replays.md` matches the review.
- CI at time of writing: unit, typecheck/lint and build passed; browser tests (Chromium and WebKit) still running. Do not merge until they pass.
