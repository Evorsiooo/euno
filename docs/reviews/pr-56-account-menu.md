# Review: change password, account menu and sign-out (PR 56, Phase 4 step 1 part B)

Independent read-only review by a fresh reviewer with no earlier context. Verdict: **PASS WITH WARNINGS, no BLOCK.**

Run by the reviewer (VERIFIED): `tsc --noEmit`, `eslint`, `vitest run` (724 passed). Not run by the reviewer: Playwright and Stryker (the author ran the Chromium specs, 238 passed; WebKit and the mutation job run in CI).

Security checks the reviewer confirmed (VERIFIED by reading and tests): a wrong current password gives the same refusal even with a short new password; the rate limit is per account; people signed in from another site cannot change a password and get no name; the public rules route returns only the four length numbers, honours the admin's cache time and ignores query strings; no internals in any text.

| # | Level | Finding | Result |
|---|---|---|---|
| 1 | WARN | Every Public page view asked the server who is signed in (an extra call per listener, against the free-tier rule) | Fixed: Public footer asks only when this browser remembers a sign-in (hint in local storage, no secret); e2e test checks no call without the hint; cost rule written in ux-spec 3.6 |
| 2 | WARN | A read running during sign-out could sign the person back in on the page | Fixed: a generation counter; unit test |
| 3 | WARN | A stale "signed out" or old name could show after signing in or after another tab ended the session | Fixed for the first (state resets when a place mounts); the second is accepted: the server decides every request and the next page change reads again |
| 4 | WARN | Closing the dialog while the request runs hides "Password changed." | Accepted: the request is cancelled on the page only; the person can open the dialog again and sign in to check |
| 5 | WARN | No service-level tests for the new account functions (mutation score risk) | Fixed: six new tests in `tests/platform/accountService.test.ts` (wrong and empty and long current password, order of checks, outside accounts, account gone before save, describe, rules); Stryker runs in CI |
| 6 | WARN | Missing review file link; ux-spec section 1 and line 5 out of date | Fixed in place |
| 7 | WARN | Tests did not check the rules cache header, the 429 pattern or the deleted-account session | Fixed |
| 8 | UNKNOWN | A dialog opened from inside the open phone drawer (nested modals, focus return) | Not run on a real phone; the e2e test opens it on desktop only. Listed for the real-device pass after Phase 5 |
