# PR 131: ask for live voice only while a DJ is live

Head d82780431e5d96218a0c55208928c812cb5036a5. Independent read-only review, 2026-12-22. No visual change.

**Verdict: PASS with warnings.** The roadmap box "Voice runs only while the station is live" can be ticked. Merge once both E2E runs are green; they were still running when this was written.

## Checked
- In Chromium (VERIFIED): no voice request while no DJ is live; one when a show starts; no more after it ends.
- The player learns about a show within the server's off-air pace (60 s by default, admin setting), about as fast as before.
- Typecheck, lint, database bundle check clean. Unit tests 1339 passed, 1 skipped. Player, embed, Home and live browser tests (Chromium): 103 passed. Merges cleanly. No session links or reference-site name.

## Warnings
1. A page where Play was pressed still asks about the show once a minute off air, for as long as it stays open, even hidden. This is no more than before (the voice request did the same), but it means the "Off-air re-checks" item counts only the timeline requests: my #128 review missed this. About 70 such tabs would use 100,000 requests a day. A longer wait after repeated empty answers, as the timeline does, would fix it.
2. `showLive` on the listener voice is no longer used anywhere.
3. Not tried with a real voice account (UNKNOWN).
