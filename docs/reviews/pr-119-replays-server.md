# PR 119 review: replays, server side

Head `d6b4d48`. Independent, read-only.

## Verdict: PASS with warnings

Merge once CI is green (it was still running).

### Warnings
1. **VERIFIED (code). Replay edit, publish and delete are not written to the audit log**, also when an admin changes or deletes another DJ's show. Other admin deletes (playlists, for example) are. Add `audit` to the two POST routes.

### Small points
- **VERIFIED (probe).** `seen` is not tied to the DJ or lease: a renewal by someone else before any start stretched a dead show to the time of that call. The app only renews after starting, so only a direct API call does this (INFERRED from `session.ts`).
- **VERIFIED (probe).** Tracks are copied when a show is closed. A show that died and is closed after the play history has expired keeps no tracks. Default history is 365 days; an admin can set 1.
- **VERIFIED (code).** A DJ can delete the record of a show that is still on. The spec does not say.

### Checked (VERIFIED)
- A DJ sees and changes only their own, an admin all; signed out 401, listener and other-channel DJ 403; a running show cannot be published.
- Limits and the on/off switch are admin settings. A failed record never stops the show.
- Migration 0017 and `db:bundle` in step. Merges cleanly with `main`. Commit author is the owner's login, no session link, no reference name.
- `tsc`, `eslint`, `stylelint` clean. Unit tests 1315 passed, 1 skipped. Live and settings-pages browser tests in Chromium pass.
- The one ticked roadmap box is the sync limit from PR 118, which is merged. No replay box is ticked.

### What I looked at
The only visible change is a new "Replays" group on Admin, Advanced. Rendered at 375 and 1280 with the group open: it uses the same form as the other groups, nothing broken. I did not render the reference's settings page, as no layout changed.

Not checked: WebKit, real deployment.

## Re-check at `472f4d7`: PASS

VERIFIED (read the commit): change and delete write an audit entry only when they succeed, only the show's own DJ keeps it marked as running, and a running show cannot be deleted (409); a lapsed one is closed first, so it still can. `tsc`, `eslint`, `db:bundle:check` clean, unit tests pass, merges cleanly with `main`. CI E2E still running. No layout change (two new audit log sentences, not rendered). Merge when CI is green.
