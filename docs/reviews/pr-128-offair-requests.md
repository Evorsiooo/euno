# PR 128: fewer requests while the station is off air

Head 65e23f1afe1029dacfa83c413458d796dec272d7. Independent read-only review, 2026-12-22. No visual change.

**Verdict: PASS.** The roadmap box "Off-air re-checks keep open pages inside the free plan" can be ticked. Merge once both E2E runs are green; they were still running when this was written.

## Checked
- A page where Play was pressed now asks on the same growing wait as one where it was not (VERIFIED): a visible page, asked every 10 s for an hour with the built-in waits, made 10 requests, at 0, 30, 90, 210, 450, 930 s and then every 600 s.
- Waits come from the admin settings, as before. A station paused by a live DJ is not slowed. Coming back to the page still checks at once.
- Typecheck, lint, database bundle check clean. Unit tests: 1338 passed, 1 skipped. Player and embed browser tests (Chromium): 40 passed.
- Merges cleanly with main. No session links or reference-site name. Author is the owner's login.

## Minor note
While one off-air request is still in flight, the player's own ask can send a second one. It needs both to fall within the same network delay, so it should be rare in real use (INFERRED).

After the station returns, a page can take up to the longest wait (10 minutes by default) to notice if it stays visible and untouched. This was already so for pages that never pressed Play.
