# Review: DJs and users screen (PR 57, Phase 4 step 1 part C)

Independent read-only review by a fresh reviewer with no earlier context. Verdict: **PASS WITH WARNINGS, no BLOCK.**

Run by the reviewer (VERIFIED): `tsc --noEmit`, `eslint .`, `vitest run` (747 passed; `tests/core/tempo.test.ts`, which this change does not touch, failed once in the full run and passed alone, the known flaky property test), and Stryker on a copy: AccountService 83.2, SqlUserStore 95.8, total 86.9 (pass mark 70). Not run by the reviewer: Playwright (the author ran 22 new specs and the earlier ones in Chromium; WebKit runs in CI).

Confirmed (VERIFIED by reading and tests): all four routes need a site-wide admin (401 anonymous, 403 DJ, listener and channel-limited admin) and re-read the account on every request; inputs are a strict enum and bound parameters; the last-admin guard is one conditional statement, so two admins demoting each other at once cannot leave none (INFERRED from SQLite semantics, now also tested); no hash or id leaves the API; answers are `no-store`; texts are generic; the reset code lives only inside the dialog.

| # | Level | Finding | Result |
|---|---|---|---|
| 1 | WARN | After changing a role under a filter the row left the list and the dialog vanished at once; it could reopen by itself when the filter changed back | Fixed: the dialog keeps the row as opened and the button knows the saved role; new e2e test |
| 2 | WARN | A failed reload after "Show more" left the button stuck on "Loading" | Fixed |
| 3 | WARN | `navigator.clipboard` can be missing and then throws at once, so "Could not copy" never showed; copying gave no feedback | Fixed: both cases handled, "Code copied." shown; new e2e test |
| 4 | WARN | The screen was picked by an inline string compare in `App.tsx` | Fixed: a small table of built screens by address |
| 5 | WARN | Tests did not show the service passing the store's last-admin and not-found answers through, role and paging together in one query, a race of two demotions, and the exact length limits | Fixed: new service and store tests |
| 6 | WARN | The roadmap linked this file before it existed | Fixed (this file) |
| 7 | WARN | `list` drops a row that does not parse after counting it, which could end paging early | Accepted: the table has a CHECK on role, and a row that cannot parse can never sign in either; recorded here |
| 8 | WARN | An expired session (401 or 403 on the list) shows "Could not load users" with no sign-in prompt | Accepted for now: the account menu in the same screen shows "Sign in"; a shared "session ended" prompt for every admin screen is decided when the next admin screen is built |
| 9 | UNKNOWN | Whether foreign keys are on in libSQL and Turso, so a deleted account's reset code row may remain as an orphan | Harmless: redeeming it fails because no account is left to update. To be checked in the real Turso run listed after Phase 5 |
| 10 | WARN | After a delete the row is gone, so focus returns to the page body | Accepted: the dialog closes and the list reloads; a focus target for removed rows is decided with the other list screens |
