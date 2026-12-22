# PR 148: co-host screens, DJ and co-host hear each other

Head 043300652beb07a4175631af4cb1530ef581f520. Independent read-only review, 2026-12-22. Replaces the BLOCK given at 001a692.

**Verdict: PASS with warnings.** Merge once both E2E runs are green; they were still running when this was written.

## Fixed since the BLOCK
- Every other page, studio and public, now shows a CO-HOSTING bar with mute and a way back (VERIFIED at 320, 375 and 1280, looked at, no sideways scroll).
- Audio check is closed while co-hosting.
- Signing out ends it, and so does a 401 or 403 from the server (VERIFIED in browser and unit tests).

## Warnings (left open by choice, small)
- INFERRED: around a provider switch or pre-connection a DJ may hear the other DJ twice. Needs two real DJs.
- With co-hosting turned off, or for the host in a second tab, "Join as co-host" is offered and then refused.
- At 320 the voice state in the bar on public pages is cut to "Voic...".

## Roadmap
Keep the co-host box unticked: replay voices and a real provider are still open.

## Checked
Typecheck, lint clean. Unit tests 1386 passed, 1 skipped. Co-host, live, shortcuts, account, sign-in, player bar, layout and keyboard browser tests (Chromium) 339 passed. Merges cleanly. No session links or reference-site name. Not tried on a real voice provider, two real microphones, a real phone or Safari (UNKNOWN).
