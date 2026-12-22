# PR 135: listener voice fixes

Head 805fced0ee68c77b3c775d592726c9957afcb8af. Independent read-only review, 2026-12-22. No visual change.

**Verdict: PASS with warnings.** Merge once both E2E runs are green; they were still running when this was written.

## Checked
- Typecheck, lint, database bundle check clean. Unit tests 1354 passed, 1 skipped. Player bar and embed browser tests (Chromium) 38 passed. Merges cleanly. No session links or reference-site name. Author is the owner.
- Tried with a throwaway test, all VERIFIED: a RealtimeKit room change leaves the old room first; a failed join there shows "reconnecting" and recovers; a heartbeat refused for 10 minutes asks once a minute without reconnecting; stop then start ends up live.

## Warnings
1. **A device with a fast clock can now ask every few seconds.** VERIFIED in code and by test. With the shipped 10 minute pass, a clock 8 to 10 minutes fast makes the pass look short, so it is renewed "half way" over and over (every few seconds near 10 minutes). Before, it never went below the 60 second wait. Each accepted ask counts a voice minute; only the rate limit (5 per 2 minutes) stops it. Narrow case. A fix: work from the pass's lifetime as the server states it, not from the device clock.
2. **The tab switching guard is only 3 seconds.** VERIFIED. Coming back to the tab every 4 seconds still asks each time, and each ask counts a voice minute, up to the rate limit. The wait between re-checks (60 seconds) would hold better.
3. **No test for two of the ticked fixes:** leaving a RealtimeKit room before the next join, and stop then start. Both work (above), but nothing stops them breaking.
4. **The heartbeat limit is exactly one listener's pace** (5 per 5 minutes, one per minute). INFERRED: listeners sharing one address get refusals, and each refusal now also asks for a new join. Voice keeps playing.
5. "A renewal uses the new token" is ticked, but a live connection keeps the old one. The note says so (UNKNOWN until a real account). Put that check in the list of real-account checks so it is not lost.
