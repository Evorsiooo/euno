# PR 133: admin Playlists list-with-detail, and Library cover art

Head 2f0ac24. Independent read-only review, 2026-12-22.

**Verdict: BLOCK.** One layout change. The track rows are fixed.

## Must fix (VERIFIED in Chromium at 1024)
Below 1280 the Playlists screen now shows only the list, with most of the page empty, and opening a playlist replaces it. The reference shows list and open playlist side by side from 761 px up (from its styles). So laptops, half-screen windows and landscape tablets lost the layout this PR is about. At 1024 there is room: side menu, a 320 list and about 480 for the playlist, with rows on one line. Split from about 1024 (or by the space the pane really has). One column at 768 is fine.

## Fixed (VERIFIED)
Track rows are one line at 320, 390, 768, 1024 and 1280, also with Up and Down.

## Library
Cover art in rows and the edit column, date added at 1280 with no track open, and the list takes the full width until a track is opened: works.

Warning: at 320 and 768 titles are still cut to about ten letters ("A really long m…"), now that the cover takes room. At 768 the Artist and Jingle columns could move under the title, as on phones.

## Checked
- Typecheck, lint, stylelint, database bundle check clean. Unit tests 1340 passed, 1 skipped. Playlists, Library, layout and keyboard browser tests (Chromium) 234 passed. Merges cleanly. E2E on CI still running. No session links or reference-site name. Pictures are looked up in batches.

## Looked at
320, 390 (dark), 768, 1024 and 1280: Library list and edit column with a long title; Playlists list and a 14-track sequential playlist. Not tried on a real phone or Safari (UNKNOWN).
