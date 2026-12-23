# PR 201: webhooks module (head d7d6027)

**BLOCK**, one fix.

VERIFIED = run or rendered. "By reading" = from the code only.

## Must fix

- **"Now playing" arrives late after an upload.** VERIFIED (probe). "Song added" messages go into the same queue, oldest first. With 2 addresses and the starting settings (3 songs announced, 4 messages sent, every 30 s), 6 are queued and 4 sent per look. After a 100-song upload the next "Now playing" went out 17 looks (about 8 minutes) late. By the same arithmetic a 500-song upload, or 5 addresses, means 40 minutes or more. "A DJ is live" waits the same way. Send live events (song, show) before "song added", and drop a "Now playing" that is too old to be true (an admin setting), or announce a big upload as one message.

## Should fix

- The webhook address (for Discord it holds the token) and the signing secret are stored as plain text. VERIFIED (probe). Storage keys are sealed with `seal()` in this code base; do the same here.
- "Send test" looks like a real event to a receiving service, and posts "Now playing on X: Test song" in Discord. Mark it as a test.

## Notes

- With nobody using the station, news and retries go out late. Documented.
- The first song, show and upload after the first address is added are not announced. By design.
- Addresses are checked as written only; a public name pointing at a private address is not caught (admin only, documented in code).

## Fine

- Admin only; public `https` only (private, loopback and link-local forms refused, probe); no redirects; address shown shortened; secret shown once.
- Discord mentions off and titles escaped; jingles left out; bounded retries that honour `Retry-After`; all numbers are admin settings.
- The look runs after the answer (`waitUntil`), so listeners do not wait for it.
- Typecheck, lint, styles, bundle check, 1656 unit tests (1 skipped), 29 related browser specs pass. CI: unit, lint and build green; Chromium and WebKit still running when checked. Commit author Evorsiooo, merges cleanly.

Looked at: the webhooks part of the Modules page at 375 (light and dark) and 1280. Matches the other module settings, nothing overflows.

## Re-check at 049741e (the fix only)

**PASS**, once CI is green (Chromium and WebKit still running when checked).

VERIFIED (probe): after a 100-song upload with 5 addresses, the new "Now playing" reached all 5 within two looks; the address and secret are stored sealed. By reading: newer "Now playing" replaces a waiting one, stale ones are dropped (admin setting), test messages are marked. Typecheck, lint, 1658 unit tests (1 skipped) pass; merges cleanly.
