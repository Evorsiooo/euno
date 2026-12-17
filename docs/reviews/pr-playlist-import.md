# Review: playlist file import (Phase 4 step 2, part F)

Independent read-only review of the diff against main. First verdict: FAIL (one blocker). After the fixes below: **PASS**, checked by the tests listed.

VERIFIED: web addresses are never fetched; folders, `../` and backslashes reduce to the last name; the entry and byte limits are admin settings; matching ignores case, counts repeats and gives a shared name to the first file; a refused save, a partial add and an unreachable server report "failed" with the number already added; nothing matched makes no playlist; user text is generic; the docs say the Add tracks panel does not call the import yet.

Found and fixed:
1. BLOCK: the `#EXTINF` pattern took quadratic time on a very long line (measured: 20,000 spaces took about half a second, so a file near the 1 MB limit could hang the tab). Now read by hand; a test feeds 200,000-character lines to every reader and must finish in under 2 seconds.
2. `file://` entries were skipped as web addresses although the name reader handles them. They are now kept (and `%20`-style escapes decoded); other web addresses are still skipped. Tests for both.
3. A long file name made the playlist name too long for the server and the import failed. The name is now cut to the admin's limit (`playlists.maxNameLength`, passed in).
4. A request that throws now counts as "failed" instead of escaping.

Left open (recorded in the roadmap): odd playlist dialects; names with different Unicode forms do not match; the report lists at most five missing names (display choice).
