# PR 272: the first screen's reads start with the page

Independent review, 2026-12-30.

**Two BLOCK verdicts, both fixed; PASS on `a937afd2`.**

- The 5 s age limit counted from page start, so on a slow load every early answer was thrown away and fetched again, station settings included. It now counts from when the answer arrived, an answer still on the way is always taken, and station settings have no limit.
- The clock correction for an early timeline answer also applied to every later read, growing with the time since load. The wait now comes back with the answer it belongs to.

After the review, `fc4f9a71` fixed the player's own settings read (its off-air times), which the change had broken; a unit test caught it.
