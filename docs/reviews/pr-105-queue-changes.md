# Review: PR 105 (Studio skip and queue changes reach listeners)

Head `0382961` (main merged in). Independent, read-only.

**Verdict: PASS with warnings.** Merge once E2E CI is green.

## Warnings

1. **The 6 second delay can be too short.** A listener can hear of a change after about 7 s (2 s stored sync answer + 5 s poll), and the first timeline read can get a copy stored up to 5 s earlier, so the second read lands around 12 s. That listener then cuts to the new schedule with no fade. INFERRED from the settings; the cut itself is VERIFIED with a temporary core test. Suggest a `queueDelaySeconds` seed of about 12, or a timeline read that skips the stored copy after a change.
2. **A track the DJ queues ignores Jingle Mode playlists.** It is loaded without a playlist, so a track from a "do not show" playlist appears in Now playing and History. INFERRED from `worker/autoDj.ts` (`toTrack(row, undefined, ...)`).
3. **A skip can be reported as failed after it was applied** (the refill after the save throws). Pressing Skip again then skips a second track. INFERRED, narrow.

## Play hours (PR 104) with queue edits

- A DJ's "add" plays at any time: it is an explicit choice. Refills after it still follow play hours.
- Move and remove keep tracks already picked, so a limited track can start shortly after its window closes. Small; fine by me.

## Checked

- Random test: 400 runs of 25 skips and queue edits. No gaps, wrong order, triple overlaps, duplicate ids or change to the track on air. Only 3 added tracks started up to 164 ms sooner than the delay.
- Player that hears late (8, 12, 30, 62 s after play start in a skip at 10 s): reschedules the fade or cuts straight to the new track.
- Request cost: the sync poll runs only while the player plays and the voice answer says a show is live, at the server's pace. The listen route now reads the studio session once per "no voice" answer. The `show` flag is a boolean and leaks nothing else.
- At `0382961`: typecheck passes, 1254 unit tests pass (1 skipped), merges cleanly with main.
- At `9d98ba7` (before merging main): lint, DB bundle check and 39 player and voice browser tests in Chromium pass.
- CI at `0382961`: unit, lint, build pass. **E2E Chromium and WebKit still running.**
- UNKNOWN: how the delayed skip sounds on real devices.

## Roadmap

No box to tick. The new note line is accurate: no queue on the Live screen yet.

## Afterwards

Warnings 1 and 2 fixed before merging (seed 12; a queued Jingle Mode track stays unnamed). Warning 3 is left open.
