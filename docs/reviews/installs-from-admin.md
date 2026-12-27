# Review: updates and module installs from Admin

Independent read-only review of the change that added installing from Admin (through GitHub, and on a self-hosted server). The reviewer did not write it. They reproduced findings 1, 2, 3, 5 and 6 in a scratch copy, then re-checked the fixes and ran the unit tests, typecheck and lint.

**Verdict: PASS after fixes.** No way was found to install without an admin session plus the password, to read the GitHub key, or to merge without a passing Station check.

Found and fixed:
1. (Blocker) A switch that failed half way left the server half updated, and the next install overwrote the way back.
2. A merge whose answer was lost was reported as "nothing was changed".
3. A failed opening of the change could never be retried.
4. Stop raced with the running step.
5. A change that failed its check stayed open.
6. A server install built a stylesheet four times larger.
7. A replaced module read "Done" before the new one had started.
8. A server stopped at the wrong moment stayed on "Restarting".
9. A cut-off record of an install stopped the server from starting.

Also fixed: modules could write connections; several copies of the server could not share an install (now off above one copy); a non-admin's large upload was read before being refused; relative links were rewritten when copied; a release source other than the usual one is now pointed out; two smaller findings from the re-check (the wording after an interrupted install, a branch left behind by Stop).

Left, on purpose or not tried:
- Changing where releases come from needs no password; installing from there does.
- Links (symlinks) inside a server's folder are not supported, and other files kept inside it are copied on each install (said in [sync your repo](../sync-your-repo.md)).
- Nothing was run against real GitHub, a real station copy, or a real release.
