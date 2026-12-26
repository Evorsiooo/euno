# Review: module folders and limited module access (PR 237)

Independent read-only review, 2026-12-26. Verdict: **PASS**.

Found and fixed during review:

- A module could get past the database guard with a crafted SQL parameter name.
- AI control could delete songs for good (closed by the song trash, PR 234).
- Saved webhook addresses would have stopped working after the update.
- A module acting as an admin could make itself an account or a password reset code.
- Smaller gaps in the build check, in what a module is handed and in the README's claims.

Left as they are:

- Module code runs inside the app, so this limits honest modules and mistakes. It is not a sandbox against hostile code.
- A module that may act as people can change their roles.
- A module that may add songs could fill storage and so empty the oldest trash, which is what a full storage does anyway.
- The build check can pass some migrations that are then refused when the station starts.
