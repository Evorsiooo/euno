# PR 150: co-host voices in replays

Head: 1eaf441555c76a0fa37e1a0f480ed86b95e70a47
Verdict: PASS with warnings (merge once the two E2E checks are green)

## Checked
- VERIFIED: real browser audio test in Chromium with a test tone as the co-host. The tone is in the replay copy and never in what the host sends to the room. It stays while the host is muted. It drops out when listeners cannot hear the host, and when the co-host leaves.
- VERIFIED: only the DJ publishers report voices. The public listener drivers do not, so listening to a show never feeds a recording.
- VERIFIED: typecheck and lint clean, unit tests 1389 passed and 1 skipped, 65 local Chromium tests (co-host, live, voice recording, replays) passed.
- VERIFIED: merges cleanly with main, no forbidden names or links in the diff, author Evorsiooo, the copy of the PR 148 review matches.
- VERIFIED: CI unit, build and typecheck checks passed. E2E Chromium and WebKit were still running.
- No screen changes, so no visual check.

## Warnings
1. INFERRED: during a voice provider switch, if the old and new room both carry the co-host for a moment, the replay has that voice twice (an echo). Same cause as the doubled audio warning on PR 148.
2. UNKNOWN: not tried on a real voice provider or with two real microphones.
3. Note: co-hosts are mixed into the host's recording, not kept as a separate track.

## Roadmap boxes
Tick none.
- "Co-host room management" stays open: not tried on a real voice provider.
- "Separated replay recording" stays open: not tried on real devices or a real storage service.

The new roadmap wording is accurate.
