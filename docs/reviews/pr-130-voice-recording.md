# PR 130: record the DJ's voice for replays

Heads cfdf3a2 and ecdb1f9 (the second changes only a browser test). Independent read-only review, 2026-12-22.

**Verdict: PASS with warnings.** Merge only when both E2E runs are green; they were still running when this was written, WebKit included.

## First round (head 48959c1): BLOCK, now fixed (VERIFIED)
1. Deleting a replay did about 85 database queries per request; the free plan allows 50. With the real storage adapter and the default of 25 files, the voice part now does 4 queries and 25 deletes.
2. Speech was recorded while live voice was off. In Chromium with a test tone, with the browser mix and without it: sound while live, silence while muted, sound again after Unmute, silence once live voice was paused.
3. The file cap is checked again at finish, and a file's length is bounded.

## Warnings
1. The pause takes effect at the browser's next voice check, so a few seconds of speech can still be recorded after listeners lose the voice (from reading the code).
2. Without live voice (not set up, or reconnecting) a replay holds only the pads. This follows "record what listeners hear"; the screen does not say so.
3. Not tried with a real storage service (including its CORS rule for `if-none-match`), a real microphone or Safari (UNKNOWN).

## Checked
- A muted microphone is not recorded. Only the show's host can send files. Clean-up jobs do not touch them.
- Typecheck, lint, database bundle check clean. Unit tests 1348 passed, 1 skipped. Voice, live and replay browser tests (Chromium) 52 passed. Merges cleanly. No session links or reference-site name.
