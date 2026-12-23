# PR 207: AI control (MCP), head 54a665c

**BLOCK**, three fixes.

VERIFIED = run or rendered. "By reading" = from the code only.

## Must fix

1. **Connecting an app is not in the audit log.** VERIFIED (probe): after Allow and the code exchange the log is empty, even with "Manage people and station settings" ticked. Disconnect is recorded. Record Allow with the app's name and the rights.
2. **A DJ can connect an app but has no screen to see or disconnect it** (by reading). The only list is on the Modules page, which is for admins, although the server already lets people see and drop their own. Give DJs the list somewhere they can reach.
3. **The Allow screen can mislead about where you go back to.** VERIFIED (probe): an app registered as "Claude" with `evil://claude.ai/cb` is shown as returning to **claude.ai**. For anything that is not https (or this computer), show the whole scheme, for example `evil://claude.ai`.

## Should fix or decide

- A connected app keeps working after its owner's password is changed or reset (probe: a changed password hash leaves the token working; nothing drops connections). It renews for as long as it is used. After a taken-over account that matters: dropping connections on password reset is my recommendation.
- An app with the admin right can set audit retention to 1 day and so shorten the trail of what it did. Consider making the audit group screen-only, like `http`.
- Node host only, by reading: the app-description fetch checks the host name, not the address it resolves to.

## Checked and fine

- Rights are the ticked ones cut to the current role; unticked tools are unknown; demoted and deleted accounts lose them; DJ sees 5 tools.
- Codes work once; PKCE S256, client and return address checked; reusing a renewal token drops the connection; only hashes stored.
- Module off: `/mcp`, discovery and token all 404. Other web origins refused on `/mcp`. Allow page cannot be framed.
- Every tool run against the real routes (probe); changes show as made by AI.

## Checks

Typecheck, lint, bundle check, 1671 unit tests (1 skipped), Phase 5 MCP browser specs: pass. CI green except browser runs, still going. Commit author Evorsiooo, no private words, merges cleanly. Not tried with a real AI app (the PR says so).

Looked at: the Allow screen at 320, 375 (dark), 768, 1280 and the connected apps list at the same widths. Nothing overflows or looks broken.

## Re-check (head 053beef)

**PASS once CI is green.**

- All three blockers fixed. VERIFIED (probe): Allow is in the audit log with the rights; `evil://claude.ai` is shown whole. A DJ sees and disconnects their own apps in the Studio (browser spec; looked at 375 and 1280).
- Also fixed: a new password ends connections (probe), and the audit group is screen-only. The Node host DNS point stays a known limit.
- Typecheck, lint, 1675 unit tests (1 skipped) and the 11 MCP browser specs pass. No private words, merges cleanly. The replays error box in the Studio pictures comes from the test's stand-ins, not the app.
