# PR 159 review: desk tracks in now-playing and History

Head `d82b496`. Verdict: **PASS with warnings**. The block is fixed. Merge once browser CI is green.

## Block re-check

VERIFIED (probes on the real routes and history store). A desk track that runs out now counts as silent from its end. Songs heard afterwards stayed in History after each of: reading History, loading and playing the next track, headphone button, crossfader, replaying or pausing the finished deck, reloading the same deck. The song the desk really covered was still removed.

Warnings 1 to 3 from the first review were probed again and are still fixed. A move still waiting to take effect removes nothing early.

## Warning left

- INFERRED. If the DJ's tab closes mid-show and nobody opens History or Home before the lease lapses, the covered Auto-DJ songs stay listed. Small; not worth holding the PR.

## Checks

- VERIFIED: typecheck, lint, database bundle clean; 1430 tests pass (1 skipped); 99 local Chromium browser tests pass (desk, live, public replays, history, home); merges cleanly with main; no banned names or links.
- CI at time of writing: unit, typecheck/lint and build passed; browser tests (Chromium and WebKit) still running.

---

## Second review (head `82a3571`, BLOCK, now fixed)

### BLOCK

VERIFIED. **Songs heard after a desk track runs out are deleted.** A deck that reaches the end of its track still counts as playing, so the server thinks the desk never stopped.

- Probe 1: a 10 s desk track ends, Auto-DJ plays songs at 30 s and 40 s, the DJ loads the next track at 60 s, then History is read. Both heard songs were deleted.
- Probe 2: same, but the DJ loads and plays the next track. Both deleted.

This is ordinary use (play one track from the desk, let Auto-DJ carry on), the rows cannot be brought back, and opening Home or History is enough to trigger it. A run-out deck needs to count as silent from the moment its track ends: the "desk since" time must restart after it, and the end time must come from the track's length, never from the time of the last command.

### Re-check of warnings 1 to 7

1. Headphones or pad between desk moves: fixed (probe).
2. Song that runs on after the desk was deleted: fixed (probe), except for the run-out case above.
3. Duplicate rows: fixed (6 rows are now 2).
4. Nothing cleared without a desk move: fixed, History is put right when read.
5. Replay list past the show's end: fixed (probe).
6. Now-playing in the short silence: fixed, it names no track (unit test; VERIFIED in code that the embed shows "Live now").
7. Roadmap History lines: fixed.

The "DJ Desk Mode" box is ticked with "Not tried on real devices": agreed.

### Other checks

- VERIFIED: typecheck, lint, styles, database bundle clean; 1427 tests pass (1 skipped); 113 local Chromium browser tests pass (desk, live, public replays, history, home, embed); merges cleanly with main; no banned names or links; author Evorsiooo.
- CI at time of writing: unit, typecheck/lint and build passed; browser tests (Chromium and WebKit) still running.
- `docs/reviews/pr-159-desk-history.md` in the PR is the first review (head `dc1c83b`). Replace it with this file once the block is fixed.

---

## First review (head `dc1c83b`, PASS with warnings)

### Warnings

1. VERIFIED. **Auto-DJ songs nobody heard stay in History.** If the DJ presses Headphones, fires a pad or changes the queue between two desk moves, only the time since that press is cleared. Probe: deck playing, headphone cue (or pad) at 20 s, pause at 22 s. The Auto-DJ song scheduled under the desk at 12 s stayed listed. The range to clear has to start at the last desk change, not the last command of any kind.
2. VERIFIED. **A song that was heard can be removed from History.** An Auto-DJ song that starts under the desk and plays on after the desk stops is deleted. This is PR 158 warning 2, fixed for replays but new in History.
3. VERIFIED. **The same desk track is listed again and again.** Moving the crossfader back and forth, then pause and play, gave 6 History rows for 2 tracks in 8 seconds.
4. VERIFIED. **No further desk move, nothing cleared.** While a long desk track plays (or if the DJ's tab closes), the covered Auto-DJ songs stay listed.
5. VERIFIED. **Replay track list:** a scheduled song covered by the desk until the end of the show is listed after the show's end (at 65 s in a 60 s show).
6. INFERRED. In the short silence between two desk tracks, now-playing names the Auto-DJ song, which listeners do not hear.
7. VERIFIED. Roadmap History lines still say live DJ plays are not recorded and the source is Auto-DJ. Update them in this PR.

### PR 158 warnings 1 to 5

- Database reads per move: fixed (one insert, no count).
- Scheduled song that played on after the desk: fixed in replays (see 5 above, and 2 for History).
- Removed track: fixed, keeps its name and stays silent.
- Headphone-only track listed: fixed.
- Past the cap: fixed, the decks are stopped. The cap now counts every command in the show, and the setting's text says so.

### Roadmap "DJ Desk Mode" box

**Yes, it can be ticked.** VERIFIED in the code and browser tests: two decks, crossfader (slider plus Deck A / Middle / Deck B buttons), three-band EQ per deck, headphone cue (only the cued deck in the DJ's own browser), pads beside the desk, phone note, "Load a track". Add "not tried on real devices" to the line. UNKNOWN: behaviour on real phones, Safari and a real voice provider. No screen changed in this PR; the desk was looked at in the PR 157 review.

Keep the replay recording box open (not tried on real devices or storage).

### Other checks

- VERIFIED: typecheck, lint, styles, database bundle clean; 1422 tests pass (1 skipped); 118 local Chromium browser tests pass (desk, live, replays, history, home, embed).
- VERIFIED: merges cleanly with main; no new public fields or account ids; no banned names or links; author Evorsiooo; `docs/reviews/pr-158-desk-replays.md` matches the review.
- CI at time of writing: unit, typecheck/lint and build passed; browser tests (Chromium and WebKit) still running. Do not merge until they pass.

## Re-check at 242b66d (commits after d82b496)

**Verdict: BLOCK, only because it no longer merges with main.** The new work itself passes.

Blocker (VERIFIED by a trial merge, then thrown away):
- Conflicts in `worker/http/defineRoute.ts` and `docs/roadmap.md` (PR 163 is now on main). The resolved `defineRoute.ts` must keep both: the `ref` argument with `named()` and the reference header, and `noDatabase` with `readFor`. It will then hold two identical empty policies (`NO_STORED_POLICY`, `NOTHING_READ_POLICY`): keep one. In the roadmap, take this branch's ticks and main's newer notes.
- GitHub has no CI run on 242b66d (VERIFIED: 0 check runs).

Checked (VERIFIED):
- `tsc` clean; no lint errors reported; vitest 1441 passed, 2 failed under load and passed alone; 180 Chromium tests passed (live, layout, auth).
- Public reads answer `*` without reading the `http` setting; the body cap never applied to GET; other routes keep the allow-list.
- Digits: three ten-digit strings measure the same width.
- Looked at: Live with an empty queue and no jingles, phone 375 light and desktop 1280 dark. Nothing broken; flat columns as before.
- Roadmap ticks match the code read.

Notes (no change needed):
- The forbidden-words test covers public features, shared blocks, shells and entities, not `app/widgets`. The roadmap says "screens a visitor ... sees"; widgets such as home and the embed are such screens. Add `app/widgets` (minus admin ones) when convenient.

## Re-check at 17f9676 (main merged)

**Verdict: PASS with the notes above, once both E2E checks are green.** No new review needed for that.

VERIFIED: merges cleanly with main (e9a1d0d); `defineRoute.ts` keeps both the reference number and the no-database route, with one empty policy; `tsc` clean; vitest 1452 passed, 1 skipped. CI: unit, typecheck/lint/styles and build green; Chromium and WebKit E2E still running when this was written.
