# Review: playlist file import in the Add tracks panel (PR 81)

Independent read-only review, 2026-12-17. First verdict: FAIL (3 blockers). Fixed here.

## What it does
A `.m3u`, `.m3u8` or `.pls` file chosen or dropped with audio files waits until every audio file of that batch is done or failed, runs once, matches entries to the added files by file name, makes one playlist and shows a short report. A playlist file alone reports that no tracks matched.

## Fixed
- Entries whose file was already in the Library (the server does not say which track) or failed were reported as "no matching file". They are now listed apart, in plain words. A unit test covers it.
- Clear during a running batch could lose matches, because file names were read from the current rows. Names are now taken when the files are added.
- The report area is one persistent status region, so screen readers announce new reports.
- This file was a stub.

## Open (recorded in the roadmap)
- A file retried after the import ran is not added to the playlist.
- Clear while an import runs can hide a report that arrives later.
- The playlist requests have no time limit of their own (effect UNKNOWN).
- Only one browser test covers the batch waiting logic (the playlist routes are mocked there); no unit test of waiting, cancel or exactly-once.
- The file-type list for the picker (case-sensitive on some systems) and the drop check (case-insensitive) are separate.

## Not measured
A real server run of the two playlist routes from the browser.
