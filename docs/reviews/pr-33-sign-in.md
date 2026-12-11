# Review: sign-in, first-admin setup and recovery codes (PR 33)

Independent read-only review, run on the first commit of the branch. Reviewer had no earlier context.

Checks run by the reviewer: `vitest` on `tests/worker` and the account service tests (128 pass), `tsc --noEmit`, `eslint .`. Not run: mutation tests, real D1 (SQL was exercised on local SQLite only; D1 support for `DELETE ... RETURNING` is INFERRED).

| # | Level | Finding | Result |
|---|---|---|---|
| 1 | BLOCK | ADR 0004 still said plain listener reads stay cookie-only and only some routes are re-checked, while the code re-checks every route that requires sign-in | Fixed in the ADR |
| 2 | WARN | First unknown-user sign-in in a fresh instance hashes twice (dummy hash made lazily) | Accepted; recorded in the roadmap CPU note |
| 3 | WARN | A recovery attempt with a bad code still hashes the new password once | Accepted; recorded in the roadmap CPU note |
| 4 | WARN | A database failure between using a code and saving the password burns the code | Accepted; recorded in the ADR (admin issues another) |
| 5 | WARN | A principal on a public route is the cookie's unverified claim | Documented on `RouteAuthContext` and in the ADR |
| 6-10 | NOTE | `sso:` callers are not re-read (documented); enumeration, cookie, SQL parsing and brute-force checks found no problem | None needed |
| 11 | NOTE | Not checked: how the visitor key behaves when the host gives no address (all such visitors may share one bucket). Existed before this change | Open, UNKNOWN |

Verdict on the first commit: FAIL (one documentation BLOCK). The BLOCK was a wording fix in the ADR and is closed; no code changed because of it, so no second code review was run (the fix was read by the author only).

Mutation run (`npm run test:mutation`, whole configured set including `AccountService.ts` and `SqlResetCodeStore.ts`): final score 89.07%, above the 70 break threshold (VERIFIED, run on the branch before the main merge). CI on the merged head (unit, typecheck, lint, build, dry-run, e2e Chromium and WebKit) passed.
