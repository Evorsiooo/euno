# Review of PR 19: auth roles and `users.email` removal

Spec: ADR 0004 (decisions 4 and 6), AGENTS.md, `docs/roadmap.md` Phase 2 step 6.
Reviewer: one fresh, read-only reviewer with no writer history. It ran typecheck, lint and the unit tests, read the diff, and ran migrations 0000 to 0003 on SQLite with real rows. Browser tests ran in CI only.

## Round 1: PASS (0 BLOCK, 5 WARN)
- WARN, fixed (VERIFIED): the roadmap linked this report before it existed. Added.
- WARN, fixed (VERIFIED, nit): a stray blank line at the top of `cryptoHelpers.ts`.
- WARN, fixed (VERIFIED): cookies and SSO tokens with the old `allowedChannelIds` field stop verifying. Now stated in ADR 0004. No sign-in route exists yet and nothing is deployed.
- WARN, partly covered: `SqlUserStore.create` reads `rowsWritten === 0` as "username taken". Tested on SQLite only. The D1 adapter reads `meta.changes` first (VERIFIED in the code), which is 0 on a conflict. No real D1 run: UNKNOWN until one is recorded.
- WARN, accepted (design): an old list containing `"*"` becomes `"all"`, matching the old meaning. A channel literally named `*` can no longer be addressed. Stated in ADR 0004.

## Checked and clean
Migration on real data (email gone, `"*"` to `"all"`, unknown role to `listener`, `CHECK` and unique username index intact after the rebuild); snapshot and journal agree with `schema.ts`; no route checks a role name, `"*"` or `allowedChannelIds`; 401 and 403 behaviour, force release and lease-holder visibility unchanged; permissions cannot come from a cookie or token; unparseable stored rows count as no account; docs consistent; no new user-facing text.

## Mutation score (VERIFIED, run on the new files only)
`permissions.ts` 97.6, `SqlUserStore.ts` 100. `tokenParsers.ts` scored 66 and is not in the mutation scope (it was not before; a few lines changed). Raising it is part of the Phase 2 warnings task.

## Not covered
D1 and libSQL runs of the migration and `ON CONFLICT DO NOTHING`; the quality of the new tests beyond mutation scores; nothing calls `UserStore` yet.
