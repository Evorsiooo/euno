# Review: PR 66, playlists tables, routes and settings (Phase 4 step 2, part E1)

Independent read-only review of the diff against main. First verdict: FAIL (one blocker). After the fixes below: **PASS**, checked by the tests listed.

VERIFIED: all seven routes need `library:write` and answer `no-store`; error text is generic; every query is parameterised; the partial unique index allows one fallback and the store maps the race to a plain conflict; the audit holds a playlist name or nothing, never a value.

Found and fixed:
1. BLOCK: `namesForTracks` bound one value per track, over the 100-value limit of the smallest database. It now asks 90 at a time (test with 130 tracks).
2. A deleted track now also removes its playlist rows in the same unit, so it no longer depends on foreign keys being enforced (test). The move query only sees tracks that still exist.
3. Missing tests added: unknown playlist on add, remove and delete, and a bad continue marker.

Left open, recorded here:
- Two admins adding tracks at the same moment can overshoot the playlist's track limit by one change (the check and the insert are separate). Harmless: the limit is a safety cap, not a billing figure.
- When two tracks share a position (only after such a race), a move may need a second press. A third track at the next position can tie with the pair.
- The Library does not read `namesForTracks` yet; the Library screen (part C) wires its Playlists column.
- The outer size guards in the route schemas (5,000 characters for a name, 500 ids) are guards only; the admin's own limits decide in `worker/playlists.ts`. The smallest X (2 songs, 1 minute) is the meaning of the mode, not a tuning value.

## Screen review (part E2)

Second independent read-only review (screen, tests, merge with main). First verdict: FAIL (one blocker). Merge with main: clean, nothing dropped.

Found and fixed:
1. BLOCK: a browser test swallowed its own failure (`.catch`). Removed; the dialog now has its own live message, which the test checks.
2. "Leave without saving?" is now a real dialog (focus, announcement), not an inline notice.
3. After a new playlist is saved, the editor opens only once the list has read it back (the list no longer flashes in between).
4. Add, Move and Remove buttons name the artist too, so two tracks with one title can be told apart.
5. Unit tests for the screen's model (`tests/app/playlistsApi.test.ts`, 9).

Left open (not blocking):
- Leaving through the side menu or the browser Back button loses unsaved details without asking (only the screen's own Back button and closing the tab ask). Same gap as the other settings pages ("unsaved-change protection", ux-spec 6).
- After a track change the tracks list reloads its first page, so pages opened with "Show more" collapse.
- Browser tests do not cover a double press, a rate-limited save or a failed "Show more".
- The smallest X (2 songs, 1 minute) is in the screen as well as the server; it is the meaning of the mode, not a tuning value.
- UNKNOWN: whether SQLite enforces the cascade foreign keys on every host; no code depends on it (deletes are explicit).

Checked by hand: 22 browser tests pass in Chromium; screenshots (list and editor, light and dark, 375 and 1280 px) are in `euno/screenshots/phase4-playlists/`.
