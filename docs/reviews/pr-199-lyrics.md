# PR 199 review: lyrics module

Head `2725ef6`. Verdict: **BLOCK** (two small fixes).

## Checks (VERIFIED, my run)
- Typecheck, lint, styles, migration bundle pass. 1635 unit tests pass, 1 skipped. 87 related chromium specs pass.
- CI at this head: unit, build and lint green; both E2E runs still running when read.
- No banned names; merges cleanly.

## Must fix
1. **The commit is authored by "Claude".** The project's rule is that commits are authored as Evorsiooo. Re-author before merge (PR 197 did the same).
2. **Listeners can be shown no words for a song that has them** (VERIFIED with a temporary test). While the first request is asking lrclib.net, any other request gets an empty list marked `public, max-age=300`. At a track change many listeners ask together, so their browsers, and possibly the shared cache, keep "no words" for five minutes. Answer `no-store` while a lookup is still running.

## Should fix
- The plan said lyrics are shown in the full tier (roadmap line, ux-spec "full quality only"). The PR shows the words on every level, marks the line only on full, and rewrites ux-spec to match. That changes what was planned: either limit the words to full quality, or ask the owner.

## Notes
- Access: the two track routes that change things and the read of them need library access (admin). The public read asks lrclib.net once per library track at most, then waits the admin's retry time.
- Title, artist, album and length go to lrclib.net. It is on by default once the module is on; the module's description does not say so (the setting does, by its comment in code).
- Removed words can stay visible for up to five minutes from caches.
- The size limit applies to uploads, not to what lrclib.net returns.

## Screens
Looked at the builder's screenshots (phone 375 and desktop 1280): words under Now playing with the current line marked, and the lyrics block on a Library track. Long words wrap, nothing overflows, same layout as the other module blocks. I did not render my own, and there is no screenshot of the Modules page settings.

## Re-check at e5023a8
**PASS**, with two things before merging: merge main (PR 196 landed; `modules/client.ts` and `modules/server.ts` conflict) and get CI green, which had not run on this head.
- Author is Evorsiooo. Empty answers are no-store (tested by the new unit test). Words are shown and asked for at full quality only, and the module description names lrclib.net.
- Typecheck, lint, 1636 unit tests and 61 related chromium specs pass.
