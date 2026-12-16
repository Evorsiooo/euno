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
