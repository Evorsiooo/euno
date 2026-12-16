# Review: PR 62, cross-origin sign-in checks (Phase 4 step 1, part F3)

Independent read-only review of the diff against main. Verdict: **PASS** after fixes.

- Tests go through the real app (`createApp`, config parsing, services) with tokens signed by the test. VERIFIED: 7 tests pass.
- Docs match the tests. No server code changed. No outside names, session links or user names in the diff.

Found and fixed:
1. The review file linked from the roadmap was missing (this file).
2. The "not yet valid" token also had a future issue time, so the 401 might not come from the not-before check. Now only the not-before time is in the future.
3. "Passes by its role" was shown for admin only. A new test shows DJ and listener tokens accepted on the session read with their own role.
4. The "cannot change an account" claim rested on a 404 for a missing user that any admin would get. The claim and that assertion were removed; the docs now say only that there is no local password to change.

Left as is: the 401 loop checks one route; the same route returns 200 for a good token, so the 401s are not vacuous.
