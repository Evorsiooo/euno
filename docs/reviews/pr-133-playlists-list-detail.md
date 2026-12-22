# PR 133: admin Playlists list-with-detail, and Library cover art

Head 1e724b9. Independent read-only review, 2026-12-22.

**Verdict: PASS with warnings.** Merge once both E2E runs are green; they were still running when this was written.

## Fixed (VERIFIED in Chromium)
- Playlists shows the list and the open playlist side by side from 1024; one column at 768.
- Track rows stay on one line.
- Library titles have room below 1024, with the artist and jingle mark under them.

## Warnings
1. At 320 long titles are still cut after about 13 letters.
2. At 320 a length over an hour (1:02:05) sits almost against the right edge.

## Checked
- Typecheck, lint, stylelint clean. Unit tests 1340 passed, 1 skipped. Playlists, Library, layout and keyboard browser tests (Chromium) 235 passed. Merges cleanly. No session links or reference-site name.

## Looked at
Library at 320, 768, 1024; Playlists with a 14-track sequential playlist at 768, 1024, 1180. Not tried on a real phone or Safari (UNKNOWN).
